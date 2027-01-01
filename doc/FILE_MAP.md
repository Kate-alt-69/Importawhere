# Importawhere Repository & Expansion Card File Map

Complete file-by-file guide to the **Importawhere v0.3.0** repository and the **`expansion.001.card`** archive layout.

## Root Files

| Path | Purpose |
| --- | --- |
| `package.json` | Package metadata (`v0.3.0`), dev dependencies (`three`, `esbuild`, `typescript`, `blockbench-types`), and npm scripts (`build`, `build:card`, `dev`, `typecheck`). |
| `tsconfig.json` | Strict TypeScript configuration covering both `src/` and `expansion/src/`. |
| `build.mjs` | Self-hosted esbuild + pure-Node ZIP build pipeline producing `dist/blockbench-importawhere.js` and `dist/expansion.001.card`. |
| `DOCUMENT.md` | High-level technical architecture summary for contributors. |
| `README.md` | Quick-start build, installation, Expansion Card setup, and release instructions. |
| `about.md` | User-facing feature overview displayed alongside the plugin. |
| `LICENSE.md` | MIT license. |
| `plugins.json.snippet` | Reference metadata snippet for plugin catalogs. |
| `.github/workflows/release.yml` | GitHub Actions manual release workflow running `npm run typecheck`, `npm run build`, and attaching `dist/blockbench-importawhere.js`, `dist/expansion.001.card`, `setup.py`, and `setup.js`. |

## Base Plugin (`src/`)

| Path | Purpose |
| --- | --- |
| `src/index.ts` | Plugin entry point (`v0.3.0`). Registers File -> Import/Export actions, drag-and-drop handlers, native Blockbench Settings sync, and loads installed Expansion Cards on Desktop. |
| `src/formats.ts` | Single source of truth for all built-in and Expansion Card import/export options, extensions, category flags, rig capability flags, and native software keys. |
| `src/settings.ts` | Persistent `localStorage` settings engine (`importawhere_settings_v3` with automatic `v2` migration), category/per-format filtering, Texture Downscaler thresholds, AutoImportRig behavior, and native software executable paths. |
| `src/expansion/card_loader.ts` | Desktop card-loader slot checking `<BlockbenchUserData>/importawhere/cards/`, validating `manifest.json`, initializing card bundles via `ExpansionCardHostApi`, and gracefully disabling local card execution on Web/Mobile. |
| `src/loaders/loader_dispatcher.ts` | Normalizes 18+ Three.js addon loaders into `ParsedSceneResult` and applies Expansion Card `GLTFLoader` enhancers (Draco / Meshopt). |
| `src/exporters/export_dispatcher.ts` | Converts visible Blockbench Cubes/Meshes into a clean `THREE.Group` and exports `.glb`, `.gltf`, `.usdz`, `.obj`, `.stl`, `.ply`, and Three.js `.json`. |
| `src/converter/three_to_blockbench.ts` | Converts selected Three.js meshes, downscaled textures, rigs, and animations into Blockbench `Group`, `Mesh`, `MeshFace`, `Texture`, and `Animation` objects inside a single Undo transaction. |
| `src/converter/rig_and_animation.ts` | AutoImportRig detector, exact confirmation prompt, bone-to-Group converter, Mixamo/Rokoko bone name normalizer, and `THREE.AnimationClip` keyframe translator. |
| `src/ui/import_dialog.ts` | Selective Scene-Tree Picker dialog with triangle counts, rig badge, scale/texture/animation controls, and AutoImportRig handoff. |
| `src/ui/texture_prompt.ts` | Smart Texture Downscaler prompt dialog and HTML5 `<canvas>` Smooth (Bilinear) / Crisp (Nearest) resampler. |
| `src/ui/settings_dialog.ts` | Three-tab Settings UI: **Options**, **Advanced**, and **Expansion Card**. |
| `src/types/blockbench_shim.d.ts` | Ambient TypeScript shims for Blockbench 4.x/5.x runtime globals (`THREE`, `JSZip`, `isApp`, `Plugin.register`, `Dialog.object`). |

## Expansion Card Source (`expansion/`)

| Path | Purpose |
| --- | --- |
| `expansion/manifest.json` | Card metadata (`card_id: "importawhere.expansion.001"`, `revision: "001"`, `version: "0.0.1"`, `min_importawhere_version: "0.3.0"`, `entry: "card_bundle.js"`, active module list). |
| `expansion/setup.py` | Cross-platform Python 3 installer locating Blockbench user data, checking plugin presence, and installing `expansion.001.card` into `<BlockbenchUserData>/importawhere/cards/`. |
| `expansion/setup.js` | Cross-platform Node.js installer providing the same automated and manual/portable installation flow as `setup.py`. |
| `expansion/src/index.ts` | Expansion Card entry point exporting `registerExpansionCard(host)`. |
| `expansion/src/blend_parser.ts` | Native static `.blend` parser (Gzip/Zstd decompression, 12-byte & 17-byte 5.0+ headers, `< 2.63` legacy cutoff guard, dynamic SDNA struct reader, per-ID `DATA` scoping, and Append-Style Virtual Folder Browser UI). |
| `expansion/src/native_hooks.ts` | Installed-software headless fallback engine for Blender, Cinema 4D, Houdini, Maya, and 3ds Max with PATH/OS auto-detection and custom executable locator. |
| `expansion/src/heavy_decoders.ts` | Draco/Meshopt `GLTFLoader` enhancers, extended texture unpacker (`.dds`, `.tga`, `.ktx2`, `.psd`, `.webp` -> `.png`), and optional shelf-based Texture Atlas packer. |
| `expansion/src/extra_formats.ts` | Direct static parsers for `.vrm`, `.ma` (Maya ASCII), `.pmx`/`.vmd` (MikuMikuDance), and `.rbxmx` (Roblox XML). |

## Documentation (`doc/`) & Build Outputs (`dist/`)

| Path | Purpose |
| --- | --- |
| `doc/FILE_MAP.md` | This repository and Expansion Card layout map. |
| `doc/FORMATS.md` | Full import/export format matrix across Base Plugin and Expansion Card. |
| `doc/SETTINGS.md` | Settings architecture, Options toggles, Advanced overrides, Texture Downscaler, and Expansion Card paths. |
| `doc/RIGS_AND_ANIMATIONS.md` | AutoImportRig detection, Mixamo/Rokoko clip mapping, and Blockbench rigid-group behavior. |
| `doc/EXPANSION_CARD.md` | `.card` zip anatomy, installers, `.blend` SDNA support matrix, and headless hook security. |
| `dist/blockbench-importawhere.js` | Self-hosted production plugin bundle ready to drag into Blockbench. |
| `dist/expansion.001.card` | Packaged `.zip` Expansion Card archive containing `manifest.json`, `card_bundle.js`, `setup.py`, and `setup.js`. |

## Third-Party Platform Ports (`3.r.d/`)

Blockbench remains the primary target at repo root (`dist/blockbench-importawhere.js` + `dist/expansion.001.card`). Isolated third-party ports live under `3.r.d/<platform>/`, each with its own pure-Python `plugin-build.py`:

- `3.r.d/blender/` → `dist/blender-importawhere.001.zip`
  - `importawhere/__init__.py` — Blender 3.0–5.x add-on entry point (`bl_info`).
  - `importawhere/preferences.py` — Tabbed preferences with `replace_native_menus` (default `True`; respects other add-ons at their native level; `(iw)` submenu fallback when disabled), Texture Downscaler, AutoImportRig, and optional native software paths.
  - `importawhere/menus.py` — Dynamic `TOPBAR_MT_file_import` / `TOPBAR_MT_file_export` takeover preserving third-party add-ons natively + 3D Viewport `N`-Panel.
  - `importawhere/ui_import.py` — Universal Static Import operator + AutoImportRig confirmation dialog.
  - `importawhere/ui_export.py` — In-Blender Export Preview Popup with live mesh/vert/tri/rig/texture counts, pre-flight warnings, engine presets, and export controls.
  - `importawhere/exporters.py` — Pure-Python `.bbmodel` and Minecraft `.json` exporters + Blender 3.0–5.x native export dispatchers.
  - `importawhere/parsers.py` — Pure-Python static parsers (`.bbmodel`, `.json`, `.vox`, `.md2`, `.rbxmx`, `.3mf`, `.amf`, `.ldr`/`.mpd`, `.pmx`, `.ma`) + native Blender dispatchers.
  - `importawhere/native_hooks.py` — Optional headless static fallback for `.c4d`, `.hip`/`.hiplc`/`.hipnc`, `.mb`, `.max` scanning standard OS install directories (never assumes `PATH`, never auto-installs).
  - `importawhere/rig_and_textures.py` — Mixamo/Rokoko bone normalization and Smart Texture Downscaler helpers.
  - `importawhere/setup.py` & `importawhere/setup.js` — Cross-platform installers bundled inside the zip.
  - `plugin-build.py` — Pure-Python syntax validator and `.zip` builder.
- `3.r.d/godot/` → `dist/godot-importawhere.001.zip`
  - `addons/importawhere/{plugin.cfg, plugin.gd, import_plugin.gd, export_preview_dialog.gd}` — Godot 4 `EditorPlugin`, `EditorImportPlugin` (`.bbmodel`, `.vox`, `.rbxmx`, `.ldr`), and Export Preview Popup.
  - `plugin-build.py` — Pure-Python `.zip` builder.
- `3.r.d/unity/` → `dist/unity-importawhere.001.zip`
  - `com.importawhere.unity/{package.json, Editor/com.importawhere.unity.Editor.asmdef, Editor/ImportawhereScriptedImporter.cs, Editor/ImportawhereExportPreviewWindow.cs}` — Unity UPM package with `ScriptedImporter` and `EditorWindow` Export Preview (`Ctrl+Shift+E`).
  - `plugin-build.py` — Pure-Python `.zip` builder.
- `3.r.d/unreal/` → `dist/unreal-importawhere.001.zip`
  - `Importawhere/{Importawhere.uplugin, Content/Python/init_unreal.py, Content/Python/parsers.py}` — Unreal Engine 5 `ToolMenus` integration respecting other plugins at their native level + Export Preview dialog.
  - `plugin-build.py` — Pure-Python `.zip` builder.
- `3.r.d/roblox/` → `dist/roblox-importawhere.001.zip`
  - `Importawhere/Importawhere.lua` — Roblox Studio Luau plugin with `Importawhere (iw)` toolbar button, DockWidget Export Preview, and `.bbmodel`/`.json` importer/exporter.
  - `plugin-build.py` — Pure-Python `.zip` builder.

## PackageX Cross-OS Installer (`installer/`)

Uses PackageX v3 (`packx`) to assemble native Windows `.exe`, macOS `.dmg`, and Linux `.appimage` installers with WinLook dark UI and sandboxed WASM post-install hooks:

- `installer/importawhere.px` — PackageX v3 manifest (`scope = "user"`, `elevate = false`, `zstd` compression, `[updater]` feed).
- `installer/wizard.pxs` — WinLook native GUI schema (`winlook.dark` + TUI fallback) with checkboxes for Blockbench, Blender, and Roblox Studio.
- `installer/setup.s.px` — WASM-first hook script (`wasmi`) using rollback-tracked `packx.*` SDK calls (`packx.fs.ensure_dir`, `packx.fs.copy`, `packx.ui.set_progress`, `packx.log.info`).
- `installer/update-feed.json` — GitHub Pages / Releases update manifest matching `[updater]` JSONPath keys.
