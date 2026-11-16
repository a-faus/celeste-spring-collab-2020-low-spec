"""Build one shared Spring Collab core mod and five tier-only map mods.

The source archive and compatibility DLL stay outside the published repository.
Only generated mod archives and hash-verified chunks are written to the site.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import zipfile
from pathlib import Path

TIERS = [
    {"key": "beginner", "folder": "1-Beginner", "gym_prefix": "beggym", "label": "Beginner"},
    {"key": "intermediate", "folder": "2-Intermediate", "gym_prefix": "intgym", "label": "Intermediate"},
    {"key": "advanced", "folder": "3-Advanced", "gym_prefix": "advgym", "label": "Advanced"},
    {"key": "expert", "folder": "4-Expert", "gym_prefix": "expertgym", "label": "Expert"},
    {"key": "grandmaster", "folder": "5-Grandmaster", "gym_prefix": "gmgym", "label": "Grandmaster"},
]
MAP_ROOT = "Maps/SpringCollab2020/"
RANDO_CONFIG_ROOT = "Config/SpringCollab2020/"
CHUNK_BYTES = 20 * 1024 * 1024


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def tier_paths(path: str, tier: dict) -> bool:
    lowered = path.casefold()
    folder = tier["folder"].casefold()
    if lowered.startswith(f"{MAP_ROOT}{folder}/".casefold()):
        return True
    for subfolder in ("0-Lobbies", "0-Gyms"):
        prefix = f"{MAP_ROOT}{subfolder}/".casefold()
        if lowered.startswith(prefix):
            basename = path[len(prefix):].split("/", 1)[-1]
            if "/" in path[len(prefix):]:
                continue
            if Path(basename).stem.casefold() == folder:
                return True
    if lowered.startswith(RANDO_CONFIG_ROOT.casefold()):
        return False
    if lowered.startswith("tutorials/"):
        basename = Path(path).name.casefold()
        return basename.startswith(tier["gym_prefix"].casefold() + "_")
    return False


def is_tier_content(path: str) -> bool:
    lower = path.casefold()
    return lower.startswith(MAP_ROOT.casefold()) or lower.startswith(RANDO_CONFIG_ROOT.casefold()) or (
        lower.startswith("tutorials/") and any(
            Path(path).name.casefold().startswith(tier["gym_prefix"].casefold() + "_")
            for tier in TIERS
        )
    )


def prune_optional_randomizer(yaml_text: str) -> str:
    output: list[str] = []
    removing = False
    for line in yaml_text.splitlines():
        if re.match(r"^\s{2}OptionalDependencies:\s*$", line):
            removing = True
            continue
        if removing:
            if not line.strip() or re.match(r"^\s{4,}", line):
                continue
            removing = False
        output.append(line)
    return "\n".join(output).rstrip() + "\n"


def tier_yaml(tier: dict) -> bytes:
    mod_name = f"SpringCollab2020{tier['label']}Lobby"
    return (
        f"- Name: {mod_name}\n"
        "  Version: 1.0.0\n"
        "  Dependencies:\n"
        "    - Name: Everest\n"
        "      Version: 1.4607.0\n"
        "    - Name: SpringCollab2020\n"
        "      Version: 1.7.10\n"
    ).encode("utf-8")


def is_private_or_generated(path: str) -> bool:
    lowered = path.casefold()
    parts = {part for part in lowered.split("/") if part}
    return bool(parts.intersection({"saves", "backups", "cache", "logs", ".git"})) or lowered.endswith((".celeste", ".pdb", ".log", ".sum", ".check"))


def write_zip(source: zipfile.ZipFile, items: list[zipfile.ZipInfo], target: Path,
              compat_dll: Path | None = None, tier: dict | None = None) -> int:
    count = 0
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as output:
        if tier:
            info = zipfile.ZipInfo("everest.yaml")
            info.compress_type = zipfile.ZIP_DEFLATED
            output.writestr(info, tier_yaml(tier))
            count += 1
        for item in items:
            name = item.filename
            if not name or name.endswith("/") or is_private_or_generated(name):
                continue
            if tier and name.casefold() == "everest.yaml":
                continue
            data = source.read(item.filename)
            if not tier and name.casefold() == "everest.yaml":
                data = prune_optional_randomizer(data.decode("utf-8-sig")).encode("utf-8")
            if not tier and name.casefold() == "code/springcollab2020.dll":
                if not compat_dll or not compat_dll.is_file():
                    raise FileNotFoundError("The compatible Spring Collab module DLL is required.")
                data = compat_dll.read_bytes()
            info = zipfile.ZipInfo(name, date_time=item.date_time)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = item.external_attr
            info.create_system = item.create_system
            output.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
            count += 1
    with zipfile.ZipFile(target) as check:
        bad = check.testzip()
        if bad:
            raise ValueError(f"Generated mod archive failed CRC validation: {target.name}: {bad}")
    return count


def split_package(path: Path, relative_prefix: str, output_dir: Path, package_id: str,
                  file_name: str, label: str, file_count: int) -> dict:
    chunks = []
    all_bytes = path.read_bytes()
    for index, offset in enumerate(range(0, len(all_bytes), CHUNK_BYTES)):
        data = all_bytes[offset:offset + CHUNK_BYTES]
        name = f"{package_id}-{index:03}.bin"
        (output_dir / name).write_bytes(data)
        chunks.append({
            "url": f"lobby-mods/chunks/{name}",
            "size": len(data),
            "sha256": sha256(data),
        })
    return {
        "id": package_id,
        "file": file_name,
        "label": label,
        "bytes": len(all_bytes),
        "sha256": sha256(all_bytes),
        "files": file_count,
        "chunks": chunks,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-zip", required=True, type=Path)
    parser.add_argument("--compat-dll", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path,
                        help="Published public-site/lobby-mods directory")
    parser.add_argument("--workdir", required=True, type=Path,
                        help="Private build directory outside the published site")
    parser.add_argument("--manifest", required=True, type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    args.workdir.mkdir(parents=True, exist_ok=True)
    chunks_dir = args.output / "chunks"
    chunks_dir.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(args.source_zip) as source:
        items = [item for item in source.infolist() if not item.is_dir()]
        names = {item.filename.casefold() for item in items}
        required = {
            "everest.yaml",
            "code/springcollab2020.dll",
            "maps/springcollab2020/0-lobbies/1-beginner.bin",
            "maps/springcollab2020/0-gyms/1-beginner.bin",
        }
        if not required.issubset(names):
            raise ValueError(f"The source archive is missing required Spring Collab files: {sorted(required - names)}")
        core_items = [item for item in items if not is_tier_content(item.filename)]
        core_path = args.workdir / "SpringCollab2020.zip"
        core_files = write_zip(source, core_items, core_path, compat_dll=args.compat_dll)
        core = split_package(core_path, "", chunks_dir, "spring-collab-lobby-core-v1",
                             "SpringCollab2020.zip", "Spring Collab shared code and assets", core_files)

        lobbies = {}
        for tier in TIERS:
            chosen = [item for item in items if tier_paths(item.filename, tier)]
            tier_map_bins = [item.filename for item in chosen
                             if item.filename.casefold().startswith((MAP_ROOT + tier["folder"] + "/").casefold())
                             and item.filename.casefold().endswith(".bin")]
            lobby_file = f"{MAP_ROOT}0-Lobbies/{tier['folder']}.bin"
            gym_file = f"{MAP_ROOT}0-Gyms/{tier['folder']}.bin"
            if not tier_map_bins or lobby_file.casefold() not in {item.filename.casefold() for item in chosen} or gym_file.casefold() not in {item.filename.casefold() for item in chosen}:
                raise ValueError(f"Tier package is incomplete: {tier['label']}")
            package_id = f"spring-collab-lobby-{tier['key']}-v1"
            zip_name = f"SpringCollab2020-{tier['label']}-Lobby.zip"
            tier_path = args.workdir / zip_name
            tier_count = write_zip(source, chosen, tier_path, tier=tier)
            lobbies[tier["key"]] = split_package(
                tier_path, "", chunks_dir, package_id, zip_name,
                f"{tier['label']} lobby and gym", tier_count)
            lobbies[tier["key"]]["mapCount"] = len(tier_map_bins)

    manifest = {
        "version": "spring-collab-2020-low-spec-lobbies-v1",
        "chunkSize": CHUNK_BYTES,
        "core": core,
        "lobbies": lobbies,
    }
    args.manifest.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Core: {core['bytes']:,} bytes ({core['files']} entries)")
    for key, package in lobbies.items():
        print(f"{key}: {package['bytes']:,} bytes ({package['mapCount']} levels + 1 lobby + 1 gym, {package['files']} entries)")
    print(f"Manifest: {args.manifest}")


if __name__ == "__main__":
    main()
