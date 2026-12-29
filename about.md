# Importawhere

**Importawhere** adds dedicated per-format **File -> Import** and **File -> Export** options to Blockbench, paired with a selective scene-tree object picker and full plugin settings to keep your menus clean.

## Built-in Import Formats

- **General 3D & Scenes:** `.glb` / `.gltf`, `.fbx`, `.obj` (selective), `.dae` (Collada), `.usdz` / `.usd` / `.usda` / `.usdc`
- **Environmental Imports:** `.kmz` (Google Earth), `.wrl` (VRML World)
- **Legacy Formats:** `.3ds` (Autodesk 3DS), `.lwo` (LightWave), `.wrl` (VRML), `.md2` (Quake 2), `.json` (Three.js Object)
- **3D Printing & Scans:** `.stl`, `.ply`, `.3mf`, `.amf`
- **Voxel & Brick:** `.vox` (MagicaVoxel), `.ldr` / `.mpd` (LDraw)
- **Animation & 2D:** `.bvh` (Biovision Mocap skeletons), `.svg` (extruded 3D shapes)
- **Native Project Bridge:** `.blend` (via optional local companion server)

## Built-in Export Formats

- `.glb` (glTF Binary), `.gltf` (glTF JSON), `.usdz` (USDZ Archive), `.obj` (Wavefront OBJ), `.stl` (Binary & Legacy ASCII), `.ply` (Binary & Legacy ASCII), `.json` (Legacy Three.js Object JSON)

## Plugin Settings

Open **File -> Preferences -> Importawhere Settings...** (or **Tools -> Importawhere Settings...**):

- **Options Tab:** Toggle high-level groups such as **Have Environmental Imports**, **Have Legacy Import Support**, **3D Printing & Scans**, **Voxel & Brick**, **Animation & 2D**, **Enable Export Options**, and **Group Formats in Submenu**.
- **Advanced Tab:** Search and disable or enable every single Import and Export option individually.
- **Bridge Tab:** Check the optional `.blend` companion server on `localhost:47291`.
