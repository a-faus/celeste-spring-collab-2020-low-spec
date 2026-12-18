import {getLobbyPackageStorage} from './shared-saves.mjs';

const MANIFEST_URL = new URL('./lobby-package-manifest.json?spring-collab-lobbies-low-spec-v1', import.meta.url);

async function writeText(folder, name, value) {
  const file = await folder.getFileHandle(name, {create:true});
  const writer = await file.createWritable();
  try { await writer.write(value); await writer.close(); }
  catch (error) { await writer.abort().catch(() => {}); throw error; }
}

async function alreadyInstalled(storage, mods, pkg) {
  try {
    await storage.getFileHandle(`.PublicModPackage-${pkg.id}`);
    const file = await mods.getFileHandle(pkg.file);
    return (await file.getFile()).size === pkg.bytes;
  } catch (error) {
    if (error.name === 'NotFoundError') return false;
    throw error;
  }
}

async function installPackage(storage, mods, pkg, update, progressBefore, progressWeight) {
  if (!pkg || !pkg.file || !pkg.chunks?.length || !Number.isSafeInteger(pkg.bytes)) {
    throw new Error('A Spring Collab lobby mod package is missing from its manifest.');
  }
  if (await alreadyInstalled(storage, mods, pkg)) {
    update(`${pkg.label}: already installed`, progressBefore + progressWeight);
    return;
  }

  update(`${pkg.label}: downloading the selected mod…`, progressBefore);
  const file = await mods.getFileHandle(pkg.file, {create:true});
  const writer = await file.createWritable();
  let downloaded = 0;
  try {
    for (let index = 0; index < pkg.chunks.length; index++) {
      const chunk = pkg.chunks[index];
      const response = await fetch(new URL(chunk.url, import.meta.url), {cache:'no-cache'});
      if (!response.ok) throw new Error(`${pkg.label} download failed (${response.status}).`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength !== chunk.size) throw new Error(`${pkg.label} download was incomplete. Please retry.`);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join('');
      if (hash !== chunk.sha256) throw new Error(`${pkg.label} failed its SHA-256 integrity check.`);
      await writer.write(bytes);
      downloaded += bytes.byteLength;
      update(`${pkg.label}: verified part ${index + 1} of ${pkg.chunks.length}`, progressBefore + progressWeight * downloaded / pkg.bytes);
    }
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
  if (downloaded !== pkg.bytes || (await file.getFile()).size !== pkg.bytes) {
    throw new Error(`${pkg.label} was not written completely. Please retry.`);
  }
  await writeText(storage, `.PublicModPackage-${pkg.id}`, pkg.id);
}

async function installGymLauncher(storage, mods, pkg, update) {
  if (!pkg?.id || !pkg.url || !pkg.file || !Number.isSafeInteger(pkg.bytes) || !/^[a-f0-9]{64}$/i.test(pkg.sha256 || '')) {
    throw new Error('The selected Spring Collab gym start module is missing from its manifest.');
  }
  try {
    const marker = await storage.getFileHandle('.PublicSpringGymAutoStart').then(handle => handle.getFile()).then(file => file.text());
    const current = await mods.getFileHandle(pkg.file).then(handle => handle.getFile());
    if (marker === pkg.id && current.size === pkg.bytes) {
      update(`${pkg.label}: already installed`, 100);
      return;
    }
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error;
  }

  update(`${pkg.label}: downloading…`, 96);
  const response = await fetch(new URL(pkg.url, import.meta.url), {cache:'no-cache'});
  if (!response.ok) throw new Error(`${pkg.label} download failed (${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join('');
  if (bytes.byteLength !== pkg.bytes || hash !== pkg.sha256.toLowerCase()) {
    throw new Error(`${pkg.label} failed its size or SHA-256 integrity check.`);
  }
  const file = await mods.getFileHandle(pkg.file, {create:true});
  const writer = await file.createWritable();
  try { await writer.write(bytes); await writer.close(); }
  catch (error) { await writer.abort().catch(() => {}); throw error; }
  await writeText(storage, '.PublicSpringGymAutoStart', pkg.id);
  update(`${pkg.label}: ready`, 100);
}

export async function installLobbyPackages(lobby, mods, status, progress) {
  const response = await fetch(MANIFEST_URL, {cache:'no-cache'});
  if (!response.ok) throw new Error('Could not load the Spring Collab lobby mod manifest.');
  const manifest = await response.json();
  const selected = manifest.lobbies?.[lobby];
  if (!selected) throw new Error(`The ${lobby} Spring Collab lobby mod is not published.`);
  const storage = await getLobbyPackageStorage();
  const total = manifest.core.bytes + selected.bytes;
  const update = (message, completedBytes) => {
    status.textContent = message;
    progress.value = Math.min(99, 94 + (completedBytes / total) * 5);
  };
  await installPackage(storage, mods, manifest.core, update, 0, manifest.core.bytes);
  await installPackage(storage, mods, selected, update, manifest.core.bytes, selected.bytes);
  if (new URLSearchParams(location.search).get('gym') === '1') {
    await installGymLauncher(storage, mods, selected.gymLauncher, update);
  }
  return selected;
}
