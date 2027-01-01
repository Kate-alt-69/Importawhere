# Supported 3D Formats Matrix

Importawhere is strictly a **static importer and exporter**—files are read once on demand with no background file watching or auto-sync.

## Built-in Import Formats (`dist/importawhere.js`)

| Category | Extensions | Loader | Rig / Animation Capable |
| --- | --- | --- | --- |
| General 3D & Scenes | `.glb`, `.gltf` | `GLTFLoader` (+ Draco/Meshopt via Expansion Card) | Yes |
| General 3D & Scenes | `.fbx` | `FBXLoader` | Yes |
| General 3D & Scenes | `.obj` | `OBJLoader` (selective picker) | No |
| General 3D & Scenes | `.dae` | `ColladaLoader` | Yes |
| General 3D & Scenes | `.usdz`, `.usd`, `.usda`, `.usdc` | `USDZLoader` | No |
| Environmental | `.kmz` | `KMZLoader` | No |
| Environmental / Legacy | `.wrl` | `VRMLLoader` | No |
| Legacy | `.3ds` | `TDSLoader` | No |
| Legacy | `.lwo` | `LWOLoader` | No |
| Legacy | `.md2` | `MD2Loader` | No |
| Legacy | `.json` | `THREE.ObjectLoader` | No |
| 3D Printing & Scans | `.stl` | `STLLoader` (binary & ASCII) | No |
| 3D Printing & Scans | `.ply` | `PLYLoader` (binary & ASCII + vertex colors) | No |
| 3D Printing & Scans | `.3mf` | `ThreeMFLoader` | No |
| 3D Printing & Scans | `.amf` | `AMFLoader` | No |
| Voxel & Brick | `.vox` | `VOXLoader` | No |
| Voxel & Brick | `.ldr`, `.mpd` | `LDrawLoader` | No |
| Animation & 2D | `.bvh` | `BVHLoader` | Yes |
| Animation & 2D | `.svg` | `SVGLoader` + `ExtrudeGeometry` | No |

## Expansion Card Import Formats (`expansion.001.card`)

Available on **Blockbench Desktop** when `expansion.001.card` is installed in `<BlockbenchUserData>/importawhere/cards/`.

| Format | Extensions | Engine / Handler | Rig / Animation Capable |
| --- | --- | --- | --- |
| Blender Project | `.blend` | Native Static `.blend` Parser (2.63–5.x, dynamic SDNA + Append browser) with optional `blender --background --disable-autoexec` fallback | Yes |
| VRM Avatar | `.vrm` | Direct static VRM 0.x / 1.0 parser (`extra_formats.ts` -> GLB + humanoid rig) | Yes |
| MikuMikuDance Model | `.pmx` | Direct binary PMX 2.0/2.1 static mesh & bone parser | Yes |
| MikuMikuDance Motion | `.vmd` | Direct binary VMD skeletal animation keyframe parser | Yes |
| Roblox Studio XML | `.rbxmx` | Direct static XML parser (`Part`, `MeshPart`, `Model`, `Folder`, `Motor6D`) | Yes |
| Autodesk Maya ASCII | `.ma` | Direct static Maya ASCII parser (`transform`, `joint`, `mesh`) | Yes |
| Autodesk Maya Binary | `.mb` | Installed-software headless hook (`mayapy` / `mayabatch`) | Yes |
| Cinema 4D | `.c4d` | Installed-software headless hook (`c4dpy`) | Yes |
| SideFX Houdini | `.hip`, `.hiplc`, `.hipnc` | Installed-software headless hook (`hython` / `hbatch`) | Yes |
| Autodesk 3ds Max | `.max` | Installed-software headless hook (`3dsmaxbatch.exe`) | Yes |

## Expansion Card Texture & Compression Chips

| Capability | Formats | Implementation |
| --- | --- | --- |
| Compressed glTF Mesh Decoders | `KHR_draco_mesh_compression`, `EXT_meshopt_compression` | `DRACOLoader` + `MeshoptDecoder` attached to `GLTFLoader` |
| Extended Texture Unpacking | `.dds` (DXT1/3/5 & RGBA), `.tga` (Raw/RLE), `.ktx2`, `.psd` (Raw/PackBits), `.webp` | Unpacked to `.png` Data URLs via `expansion/src/heavy_decoders.ts` |
| Texture Atlas Packing | Multi-texture PNG sets | Shelf-packing power-of-two atlas generator returning normalized UV rectangles |

## Built-in Export Formats (`dist/importawhere.js`)

| Option | Extension | Exporter | Payload Type |
| --- | --- | --- | --- |
| glTF Binary | `.glb` | `GLTFExporter` (`binary: true`) | Binary |
| glTF JSON | `.gltf` | `GLTFExporter` (`binary: false`) | Text (tab-formatted JSON) |
| USDZ Archive | `.usdz` | `USDZExporter` | Binary |
| Wavefront OBJ | `.obj` | `OBJExporter` | Text |
| STL Binary | `.stl` | `STLExporter` (`binary: true`) | Binary |
| STL ASCII (Legacy) | `.stl` | `STLExporter` (`binary: false`) | Text |
| PLY Binary | `.ply` | `PLYExporter` (`binary: true`) | Binary |
| PLY ASCII (Legacy) | `.ply` | `PLYExporter` (`binary: false`) | Text |
| Three.js Object JSON (Legacy) | `.json` | `Object3D.toJSON()` | Text (tab-formatted JSON) |
