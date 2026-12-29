# Importawhere

**Importawhere** is a universal, selective 3D model and scene importer for Blockbench. Instead of dumping an entire bloated scene into your workspace, Importawhere inspects the file first and lets you check only the meshes, voxels, extruded SVGs, or skeletons you want.

## Supported Built-in Formats

- **General 3D & Scenes:** `.glb`, `.gltf`, `.fbx`, `.obj`, `.dae` (Collada), `.usd` / `.usda` / `.usdc` / `.usdz`, `.3ds`, `.lwo` (LightWave), `.wrl` (VRML), `.json` (Three.js Object)
- **3D Printing & Scans:** `.stl`, `.ply`, `.3mf`, `.amf`
- **Voxel, Brick & Retro:** `.vox` (MagicaVoxel), `.ldr` / `.mpd` (LDraw), `.md2` (Quake 2), `.kmz` (Google Earth)
- **Animation & 2D:** `.bvh` (Biovision Mocap skeletons), `.svg` (extruded 3D shapes)

## Usage

1. Go to **File -> Import -> Importawhere (Universal 3D)...** (or drag and drop a supported file directly into Blockbench).
2. Use the **Selective Scene-Tree Picker** to check or uncheck individual objects.
3. Adjust the **Import Scale** (default `16` = 1 meter in Blender/Three.js) and click **Confirm**.

## Optional Native Project Bridge (`.blend`)

To stay lightweight and compliant with Blockbench's plugin security guidelines, `.blend` files are handled via an optional standalone companion app installed separately by the user. Importawhere only receives JSON object lists and `.glb` geometry over `localhost`.
