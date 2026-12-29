# Importawhere Technical Architecture

## Overview

Importawhere separates **in-plugin parsing & exporting** (lightweight Three.js addon loaders and exporters bundled under 2 MB) from **native DCC project extraction** (an optional user-installed localhost companion bridge), governed by a persistent two-tier Settings engine.

## Module Architecture

1. **Format Registry (`src/formats.ts`):**
	Single source of truth for `IMPORT_FORMAT_OPTIONS` (19 logical import options across 25+ extensions) and `EXPORT_FORMAT_OPTIONS` (9 export options), each tagged with `group`, `isEnvironmental`, and `isLegacy` metadata.
2. **Settings Engine (`src/settings.ts`):**
	Persists user configuration in `localStorage` (`importawhere_settings_v2`).
	Evaluates effective visibility using both high-level category toggles (`haveEnvironmentalImports`, `haveLegacyImportSupport`, `havePrintingFormats`, `haveVoxelFormats`, `haveAnimation2DFormats`, `haveCompanionBridge`, `enableExportOptions`) and individual overrides (`enabledImports[id]`, `enabledExports[id]`).
3. **Settings UI (`src/ui/settings_dialog.ts`):**
	Multi-tab Blockbench `Dialog` featuring:
	- **Options Tab:** Category-level true/false switches, submenu grouping toggle, and default import/export scales.
	- **Advanced Tab:** Searchable individual checkboxes for every Import and Export option with live badges indicating when a parent Options toggle overrides an item.
	- **Bridge Tab:** Local companion health checker (`http://127.0.0.1:47291/health`) and GitHub Releases download button.
4. **Menu & Drag Sync (`src/index.ts`):**
	Dynamically mounts enabled format actions directly under `file.import` and `file.export` (or inside `Importawhere >` submenus when `groupInSubmenu` is enabled), updates the drag-and-drop extension whitelist live, and keeps native Blockbench `Setting` entries two-way synced.
5. **Import Pipeline (`src/loaders/loader_dispatcher.ts`, `src/ui/import_dialog.ts`, `src/converter/three_to_blockbench.ts`):**
	Parses files via Three.js addon loaders, presents the Selective Scene-Tree Picker, and writes Blockbench `Group`, `Mesh`, `MeshFace`, and `Texture` objects in a single `Undo` edit.
6. **Export Pipeline (`src/exporters/export_dispatcher.ts`):**
	Converts visible Blockbench Cubes/Meshes into a normalized `THREE.Group` with `MeshStandardMaterial` fallbacks and exports via `GLTFExporter`, `USDZExporter`, `OBJExporter`, `STLExporter`, `PLYExporter`, or `Object3D.toJSON()`.
7. **Companion Bridge (`src/bridge/companion_client.ts`):**
	For `.blend` files, exchanges JSON manifests and binary `.glb` buffers only over `http://127.0.0.1:47291`.

## Bundling Strategy (`build.mjs`)

- Dynamically reads every export from the installed `three` package at build time and maps them directly to Blockbench's global `THREE` object (`blockbench-global-three` esbuild plugin), with a CommonJS fallback.
- Maps `jszip` directly to Blockbench's global `JSZip`.
- Enforces the 2 MB Blockbench Plugin Store cap on every production build.
