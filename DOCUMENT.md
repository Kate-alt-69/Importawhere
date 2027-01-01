# Importawhere Technical Architecture (v0.3.0)

## Overview

Importawhere is a **self-hosted static universal selective 3D importer & exporter** for Blockbench, distributed directly via GitHub Releases / GitHub Pages (`dist/blockbench-importawhere.js`) alongside an optional Desktop Expansion Card archive (`dist/expansion.001.card`). It performs strictly static on-demand imports and exports—never running background file watchers or auto-sync daemons, and never auto-installing third-party 3D software.

## Module Architecture

- **Format Registry (`src/formats.ts`):**
	Single source of truth for all built-in and Expansion Card import options and export options, tagged with `group`, `isEnvironmental`, `isLegacy`, `requiresExpansionCard`, `rigCapable`, and `nativeSoftware`.
- **Settings Engine (`src/settings.ts`):**
	Persists configuration in `localStorage` (`importawhere_settings_v3` with automatic migration from `v2`), governing category toggles, per-format overrides, Smart Texture Downscaler thresholds, AutoImportRig behavior, and native software executable paths.
- **Settings UI (`src/ui/settings_dialog.ts`):**
	Multi-tab Blockbench `Dialog` featuring **Options**, **Advanced**, and **Expansion Card** tabs.
- **Expansion Card Slot (`src/expansion/card_loader.ts`):**
	Scans `<BlockbenchUserData>/importawhere/cards/` on Blockbench Desktop, validates `manifest.json` (`card_id`, `revision`, `version`, `min_importawhere_version`), and loads `card_bundle.js` via `ExpansionCardHostApi`. Gracefully disables local card execution on Web/Mobile.
- **Import, Downscaler & Rig Pipeline (`src/loaders/loader_dispatcher.ts`, `src/ui/import_dialog.ts`, `src/ui/texture_prompt.ts`, `src/converter/rig_and_animation.ts`, `src/converter/three_to_blockbench.ts`):**
	Parses files via Three.js addon loaders (enhanced with Expansion Card Draco/Meshopt decoders), prompts with the Selective Scene-Tree Picker, runs AutoImportRig confirmation (`"This Model contains a Rig do you want to import the Rig as well?"`), inspects oversized textures via the Smart Texture Downscaler (`Smooth` bilinear or `Crisp` nearest `<canvas>` resampling), and commits `Group`, `Mesh`, `MeshFace`, `Texture`, and `Animation` objects inside a single `Undo` edit.
- **Export Pipeline (`src/exporters/export_dispatcher.ts`):**
	Converts visible Blockbench Cubes/Meshes into a normalized `THREE.Group` and exports `.glb`, `.gltf`, `.usdz`, `.obj`, `.stl` (Binary/ASCII), `.ply` (Binary/ASCII), and Three.js `.json`.
- **Expansion Card (`expansion/` -> `dist/expansion.001.card`):**
	Ships `manifest.json`, `card_bundle.js`, `setup.py`, and `setup.js`, bundling the native static `.blend` parser (2.63–5.x, Gzip/Zstd, 12-byte/17-byte headers, dynamic SDNA, per-ID `DATA` scoping, Append-style virtual folder browser), installed-software headless fallback hooks (Blender `--disable-autoexec`, Cinema 4D, Houdini, Maya, 3ds Max), Draco/Meshopt decoders, extended texture unpacker + atlas packer, and extra static parsers (`.vrm`, `.ma`, `.pmx`/`.vmd`, `.rbxmx`).

## Bundling Strategy (`build.mjs`)

- Maps `three` to Blockbench's global `THREE` and `jszip` to global `JSZip` via an esbuild plugin.
- Produces `dist/blockbench-importawhere.js` without any 2 MB plugin-store restriction.
- Compiles `expansion/src/index.ts` and packages `dist/expansion.001.card` with a pure-Node cross-platform ZIP writer.

## Detailed Documentation (`doc/`)

- `doc/FILE_MAP.md` — File-by-file map of the repository and Expansion Card.
- `doc/FORMATS.md` — Built-in vs. Expansion Card format matrix.
- `doc/SETTINGS.md` — Settings tabs, Texture Downscaler, and Expansion Card paths.
- `doc/RIGS_AND_ANIMATIONS.md` — AutoImportRig, Mixamo/Rokoko mapping, and Blockbench group rigging.
- `doc/EXPANSION_CARD.md` — `.card` archive anatomy, `.blend` SDNA matrix, and headless hook security.
