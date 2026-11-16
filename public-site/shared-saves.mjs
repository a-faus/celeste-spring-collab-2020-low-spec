// Shared save routing plus a read-only view of Spring Collab's required mods.
// Each launcher points at one lobby archive while the old installation stays intact.
export const SHARED_NAMESPACE = 'public-celeste-shared-v1';
export const SAVE_LOCK = 'public-celeste-shared-save-session-v1';
export const LOBBY_STORAGE_NAMESPACE = 'public-celeste-spring-collab-2020-low-spec-mods-v1';

const LEGACY_MODES = ['vanilla', 'randomizer', 'spring-collab'];
const LOCK_MODES = ['vanilla', 'randomizer', 'spring-collab'];
const LOBBIES = {
  beginner: {title:'Beginner', file:'SpringCollab2020-Beginner-Lobby.zip'},
  intermediate: {title:'Intermediate', file:'SpringCollab2020-Intermediate-Lobby.zip'},
  advanced: {title:'Advanced', file:'SpringCollab2020-Advanced-Lobby.zip'},
  expert: {title:'Expert', file:'SpringCollab2020-Expert-Lobby.zip'},
  grandmaster: {title:'Grandmaster', file:'SpringCollab2020-Grandmaster-Lobby.zip'}
};
const REQUIRED_MODS = new Set([
  'adventurehelper.zip', 'djmaphelper.zip', 'frosthelper.zip', 'outbackhelper.zip',
  'pandorasbox.zip', 'cavernhelper.zip', 'factoryhelper.zip', 'extendedvariantmode.zip',
  'isagrabbag.zip', 'moredasheline.zip', 'luacutscenes.zip', 'clutterhelper.zip',
  'canyonhelper.zip', 'lunatichelper.zip', 'memorialhelper.zip',
  'springcollab2020audio.zip', 'collabutils2.zip', 'maxhelpinghand.zip'
]);
const ROUTED = Symbol.for('a-faus.spring-collab-low-spec.routed.v1');
const ROUTED_LOBBY = Symbol.for('a-faus.spring-collab-low-spec.lobby.v1');
const ROUTED_MODS = Symbol.for('a-faus.spring-collab-low-spec.mods.v1');
const ROUTED_STORAGE = Symbol.for('a-faus.spring-collab-low-spec.storage.v1');
const ORIGINAL_GET_DIRECTORY = Symbol.for('a-faus.spring-collab-low-spec.get-directory.v1');
const ORIGINAL_GET_FILE = Symbol.for('a-faus.spring-collab-low-spec.get-file.v1');
const ORIGINAL_ENTRIES = Symbol.for('a-faus.spring-collab-low-spec.entries.v1');
let activeLobby;

function lobbyFromUrl() {
  const key = new URLSearchParams(location.search).get('lobby') || 'beginner';
  if (!Object.hasOwn(LOBBIES, key)) throw new Error(`Unknown Spring Collab lobby: ${key}`);
  return key;
}

async function writeFile(folder, name, bytes) {
  const file = await folder.getFileHandle(name, {create:true});
  const writer = await file.createWritable();
  try { await writer.write(bytes); await writer.close(); }
  catch (error) { await writer.abort().catch(() => {}); throw error; }
}

async function collect(folder, prefix = '') {
  const result = [];
  for await (const [name, handle] of folder.entries()) {
    if (handle.kind === 'directory') result.push(...await collect(handle, `${prefix}${name}/`));
    else result.push({path:`${prefix}${name}`, file:await handle.getFile()});
  }
  return result;
}

async function destination(root, path) {
  const parts = path.split('/');
  let folder = root;
  for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, {create:true});
  return {folder, name:parts.at(-1)};
}

export async function migrateSharedSaves(origin) {
  const shared = await origin.getDirectoryHandle(SHARED_NAMESPACE, {create:true});
  const saves = await shared.getDirectoryHandle('Saves', {create:true});
  let firstMigration = false;
  try { await shared.getFileHandle('.MigrationComplete-v1'); }
  catch (error) { if (error.name !== 'NotFoundError') throw error; firstMigration = true; }
  const backups = firstMigration ? await shared.getDirectoryHandle('MigrationBackups', {create:true}) : null;
  const candidates = new Map();
  for (const mode of LEGACY_MODES) {
    let previous;
    try {
      const root = await origin.getDirectoryHandle(`public-celeste-${mode}-v1`);
      previous = await (await root.getDirectoryHandle('Celeste')).getDirectoryHandle('Saves');
    } catch (error) { if (error.name === 'NotFoundError') continue; throw error; }
    const backup = backups ? await backups.getDirectoryHandle(mode, {create:true}) : null;
    for (const entry of await collect(previous)) {
      if (backup) {
        const bytes = await entry.file.arrayBuffer();
        const target = await destination(backup, entry.path);
        await writeFile(target.folder, target.name, bytes);
        const copy = new Uint8Array(await (await target.folder.getFileHandle(target.name)).getFile().then(file => file.arrayBuffer()));
        const original = new Uint8Array(bytes);
        if (copy.length !== original.length || copy.some((value,index) => value !== original[index])) {
          throw new Error('Save backup verification failed. The original save files were left unchanged.');
        }
      }
      const prior = candidates.get(entry.path);
      if (!prior || entry.file.lastModified > prior.file.lastModified) candidates.set(entry.path, entry);
    }
  }
  for (const entry of candidates.values()) {
    const target = await destination(saves, entry.path);
    let current;
    try { current = await (await target.folder.getFileHandle(target.name)).getFile(); }
    catch (error) { if (error.name !== 'NotFoundError') throw error; }
    if (!current || entry.file.lastModified > current.lastModified) {
      await writeFile(target.folder, target.name, await entry.file.arrayBuffer());
    }
  }
  if (firstMigration) await writeFile(shared, '.MigrationComplete-v1', 'Legacy Celeste saves preserved; newest conflicting file selected.');
  return saves;
}

function sameEntry(a, b) { return a && b ? a.isSameEntry(b) : Promise.resolve(false); }

async function sourceModDirectories(getDirectory, origin, root, celeste) {
  const sources = [
    await getDirectory.call(root, 'Mods', {create:true}),
    await getDirectory.call(celeste, 'Mods', {create:true})
  ];
  try { sources.push(await getDirectory.call(origin, 'public-celeste-spring-collab-mods-v1')); }
  catch (error) { if (error.name !== 'NotFoundError') throw error; }
  return sources;
}

export async function installSaveRouting(mode) {
  if (mode !== 'spring-collab') throw new Error('This low-spec launcher supports Spring Collab 2020 only.');
  const lobby = lobbyFromUrl();
  const proto = FileSystemDirectoryHandle.prototype;
  if (proto[ROUTED]) {
    if (proto[ROUTED_LOBBY] !== lobby) throw new Error('Only one Spring Collab lobby can run in this tab.');
    return proto[ROUTED_MODS];
  }

  const getDirectory = proto[ORIGINAL_GET_DIRECTORY] || proto.getDirectoryHandle;
  const getFile = proto[ORIGINAL_GET_FILE] || proto.getFileHandle;
  const entries = proto[ORIGINAL_ENTRIES] || proto.entries;
  if (!proto[ORIGINAL_GET_DIRECTORY]) Object.defineProperty(proto, ORIGINAL_GET_DIRECTORY, {value:getDirectory});
  if (!proto[ORIGINAL_GET_FILE]) Object.defineProperty(proto, ORIGINAL_GET_FILE, {value:getFile});
  if (!proto[ORIGINAL_ENTRIES]) Object.defineProperty(proto, ORIGINAL_ENTRIES, {value:entries});

  const origin = await navigator.storage.getDirectory();
  const root = await getDirectory.call(origin, 'public-celeste-spring-collab-v1', {create:true});
  const celeste = await getDirectory.call(root, 'Celeste', {create:true});
  await getDirectory.call(celeste, 'Saves', {create:true});
  await getDirectory.call(root, 'Mods', {create:true});
  await getDirectory.call(celeste, 'Mods', {create:true});

  const storage = await getDirectory.call(origin, LOBBY_STORAGE_NAMESPACE, {create:true});
  const mods = await getDirectory.call(storage, 'Mods', {create:true});
  const sources = await sourceModDirectories(getDirectory, origin, root, celeste);
  const selectedModName = LOBBIES[lobby].file.toLowerCase();
  const visibleArchives = new Set(['springcollab2020.zip', selectedModName]);
  const shared = await getDirectory.call(origin, SHARED_NAMESPACE, {create:true});
  const saves = await getDirectory.call(shared, 'Saves', {create:true});

  proto.getDirectoryHandle = async function(name, options) {
    if (name === 'Saves' && await sameEntry(this, celeste)) return saves;
    if (name === 'Mods' && (await sameEntry(this, root) || await sameEntry(this, celeste))) return mods;
    return getDirectory.call(this, name, options);
  };

  proto.getFileHandle = async function(name, options) {
    if (await sameEntry(this, mods) && REQUIRED_MODS.has(String(name).toLowerCase())) {
      try { return await getFile.call(mods, name); }
      catch (error) { if (error.name !== 'NotFoundError') throw error; }
      for (const source of sources) {
        try { return await getFile.call(source, name); }
        catch (error) { if (error.name !== 'NotFoundError') throw error; }
      }
      throw new DOMException(`Required helper mod not found: ${name}`, 'NotFoundError');
    }
    return getFile.call(this, name, options);
  };

  proto.entries = async function*() {
    if (await sameEntry(this, mods)) {
      const merged = new Map();
      for (const source of sources) {
        for await (const [name, handle] of entries.call(source)) {
          if (handle.kind === 'file' && REQUIRED_MODS.has(name.toLowerCase())) merged.set(name.toLowerCase(), [name, handle]);
        }
      }
      for await (const [name, handle] of entries.call(mods)) {
        if (handle.kind === 'directory' && name.toLowerCase() === 'cache') merged.set(name.toLowerCase(), [name, handle]);
        else if (handle.kind === 'file' && visibleArchives.has(name.toLowerCase())) merged.set(name.toLowerCase(), [name, handle]);
      }
      for (const [name, handle] of merged.values()) yield [name, handle];
      return;
    }
    const inCeleste = await sameEntry(this, celeste);
    const inRoot = await sameEntry(this, root);
    for await (const [name, handle] of entries.call(this)) {
      yield [name, inCeleste && name === 'Saves' ? saves : (inCeleste || inRoot) && name === 'Mods' ? mods : handle];
    }
  };
  proto[Symbol.asyncIterator] = proto.entries;
  proto.values = async function*() { for await (const [, handle] of this.entries()) yield handle; };
  proto.keys = async function*() { for await (const [name] of this.entries()) yield name; };

  activeLobby = lobby;
  Object.defineProperties(proto, {
    [ROUTED]: {value:true},
    [ROUTED_LOBBY]: {value:lobby},
    [ROUTED_MODS]: {value:mods},
    [ROUTED_STORAGE]: {value:storage}
  });
  return mods;
}

export async function getLobbyPackageStorage() {
  if (!activeLobby) throw new Error('Install Spring Collab save routing before installing a lobby mod.');
  return (await navigator.storage.getDirectory()).getDirectoryHandle(LOBBY_STORAGE_NAMESPACE, {create:true});
}

export async function withSaveSession(locks, action) {
  if (!locks) throw new Error('Shared saves require a current Chrome or Edge browser with Web Locks support.');
  const names = [SAVE_LOCK, ...LOCK_MODES.map(key => `public-celeste-${key}-v1`)];
  const acquire = index => index === names.length ? action() : locks.request(names[index], {ifAvailable:true}, lock => {
    if (!lock) throw new Error('A Celeste game is already open in another tab. Close it before switching modes so its latest save is kept safe.');
    return acquire(index + 1);
  });
  return acquire(0);
}
