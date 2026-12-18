# Celeste + Spring Collab 2020: Low Spec Lobbies

A separate, low-resolution browser launcher for the five Spring Collab 2020 difficulty gyms. Each tier starts directly in its gym, with that tier’s lobby maps and tutorials installed.

Play it at: https://a-faus.github.io/celeste-spring-collab-2020-low-spec/

## Choose a lobby

The launcher has five direct options: Beginner, Intermediate, Advanced, Expert, and Grandmaster. Each option includes that tier's lobby map, every map in that tier, and its matching gym. The selected difficulty content is packaged as its own Everest mod. A small map-start module sends the selected launcher directly into the matching gym. Shared Spring Collab code and artwork are installed once; each launch exposes only its chosen tier mod and gym-start module.

The source art and map assets are unchanged. This copy sets Celeste's browser render scale to 540p to reduce graphics work on slower devices. That makes the picture less sharp than the standard-resolution site. Its low-spec video settings are kept separate from the other launchers.

## Saves and privacy

Gameplay saves use the same browser-local save folder as the other a-faus Celeste launchers on this device and browser. Saves are never included in this repository or uploaded by this site. They do not sync to another device or browser profile. The site also keeps its 540p video setting in a separate local settings file.

## First launch and requirements

The first install in a new browser needs around 2 GB of browser storage and downloads the existing Celeste and Spring Collab runtime packages. The base game and required Spring Collab helper archives are reused from the existing public repositories; this project adds one shared Spring Collab core and the five small tier-specific map mods. The browser must support OPFS, Web Locks, WebAssembly threads, and cross-origin isolation. Use a current desktop Chrome or Edge browser with site data enabled.

No Randomizer gameplay is included. Keep one Celeste launcher open at a time so all sites can safely use the shared save.

## Build inputs

`tools/build_lobbies.py` takes a local Spring Collab 2020 1.7.10 archive and the compatible SpringCollab2020 module DLL, then creates the core and five lobby mods plus SHA-256-verified download chunks. Use `--workdir tools/.lobby-build-cache` so generated ZIP working copies stay outside the published site. The original source archive and DLL are not copied into this repository.

## Credits

Celeste, Webleste, the Spring Collab 2020 contributors, required helper mods, and the cross-origin isolation service worker remain the work of their respective authors. See [credits and notices](https://a-faus.github.io/celeste-spring-collab-2020-low-spec/credits.html).
