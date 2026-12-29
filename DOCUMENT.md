# Importawhere Technical Architecture

## Overview

Importawhere separates **in-plugin parsing** (lightweight Three.js addon loaders bundled under 2 MB) from **native DCC project extraction** (an optional user-installed localhost companion bridge).

## Pipeline Flow

1. **Input Layer (`src/index.ts`, `src/formats.ts`):**
	Captures files via `Blockbench.import` or `Blockbench.addDragHandler` and looks up the `FormatDescriptor` in `SUPPORTED_FORMATS`.
2. **Parser Layer (`src/loaders/loader_dispatcher.ts`):**
	Routes raw `ArrayBuffer` or UTF-8 text into the matching Three.js addon loader (`ColladaLoader`, `USDZLoader`, `TDSLoader`, `LWOLoader`, `VRMLLoader`, `ObjectLoader`, `STLLoader`, `PLYLoader`, `ThreeMFLoader`, `AMFLoader`, `VOXLoader`, `LDrawLoader`, `MD2Loader`, `KMZLoader`, `BVHLoader`, `SVGLoader`, plus `GLTFLoader`, `FBXLoader`, `OBJLoader`).
	Normalizes every loader's distinct output into a unified `ParsedSceneResult` (`THREE.Group` + `InspectableNode[]`).
3. **Selection UI (`src/ui/import_dialog.ts`):**
	Renders an interactive checklist with triangle counts and scale controls so users import only the objects they want.
4. **Blockbench Writer (`src/converter/three_to_blockbench.ts`):**
	Applies world transforms, deduplicates vertices, builds Blockbench `Group`, `Mesh`, `MeshFace`, and `Texture` objects, and wraps the entire operation inside `Undo.initEdit` / `Undo.finishEdit`.
5. **Companion Bridge (`src/bridge/companion_client.ts`):**
	For `.blend` files, queries `http://127.0.0.1:47291/inspect` (JSON) and `/extract` (binary `.glb`). Zero external scripts or executables are ever downloaded or run by the plugin.

## Bundling Strategy (`build.mjs`)

- Dynamically reads every export from the installed `three` package at build time and maps them directly to Blockbench's global `THREE` object (`blockbench-global-three` esbuild plugin), with a CommonJS fallback.
- Maps `jszip` directly to Blockbench's global `JSZip`.
- Bundles only the lightweight loader files from `three/addons/loaders/*`, keeping `dist/importawhere.js` well under Blockbench's 2 MB store cap.
