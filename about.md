# Importawhere (v0.3.0)

**Importawhere** is a self-hosted static universal selective 3D importer & exporter for Blockbench, combining per-format **File -> Import** and **File -> Export** menus with a selective scene-tree object picker, **Smart Texture Downscaler**, **AutoImportRig & Animation Importer**, and an optional Desktop **Expansion Card** (`expansion.001.card`).

## Built-in Import Formats

- **General 3D & Scenes:** `.glb` / `.gltf`, `.fbx`, `.obj` (selective), `.dae` (Collada), `.usdz` / `.usd` / `.usda` / `.usdc`
- **Environmental Imports:** `.kmz` (Google Earth), `.wrl` (VRML World)
- **Legacy Formats:** `.3ds` (Autodesk 3DS), `.lwo` (LightWave), `.wrl` (VRML), `.md2` (Quake 2), `.json` (Three.js Object)
- **3D Printing & Scans:** `.stl`, `.ply`, `.3mf`, `.amf`
- **Voxel & Brick:** `.vox` (MagicaVoxel), `.ldr` / `.mpd` (LDraw)
- **Animation & 2D:** `.bvh` (Biovision Mocap skeletons & clips), `.svg` (extruded 3D shapes)

## Expansion Card Formats (`expansion.001.card` — Desktop)

- **Native `.blend` Static Parser (2.63 – 5.x):** Reads Gzip/Zstd compressed `.blend` files and Blender 5.0+ 17-byte headers directly via dynamic SDNA with an Append-Style Virtual Folder Browser (`Collection/`, `Object/`, `Mesh/`, `Armature/`, `Material/`, `Image/`).
- **Extra Static Project Parsers:** `.vrm`, `.ma` (Maya ASCII), `.pmx` / `.vmd` (MikuMikuDance), and `.rbxmx` (Roblox Studio XML).
- **Installed-Software Headless Hooks:** `.blend` (`blender --background --disable-autoexec`), `.c4d` (`c4dpy`), `.hip`/`.hiplc`/`.hipnc` (`hython`/`hbatch`), `.ma`/`.mb` (`mayapy`/`mayabatch`), and `.max` (`3dsmaxbatch.exe`) — only invoking software already installed on your machine.
- **Heavy Decoders & Textures:** Draco & Meshopt `.glb` decompression, `.dds`/`.tga`/`.ktx2`/`.psd`/`.webp` unpacking to `.png`, and optional Texture Atlas packing.

## Built-in Export Formats

- `.glb` (glTF Binary), `.gltf` (glTF JSON), `.usdz` (USDZ Archive), `.obj` (Wavefront OBJ), `.stl` (Binary & Legacy ASCII), `.ply` (Binary & Legacy ASCII), `.json` (Legacy Three.js Object JSON)

## Smart Texture Downscaler & AutoImportRig

- **Smart Texture Downscaler:** Detects textures larger than your configured threshold (default `> 1024px`) and lets you keep original or scale down (`256px`, `512px`, `1024px`, `2048px`, `50%`, `25%`, or Custom) with **Smooth (Bilinear)** or **Crisp (Nearest)** canvas resampling.
- **AutoImportRig:** Detects rigs across `.glb`/`.gltf`, `.fbx`, `.dae`, `.bvh`, and Expansion Card formats (including Mixamo and Rokoko), converts bones into nested Blockbench `Group` hierarchies, and translates `THREE.AnimationClip` tracks into Blockbench `Animation` keyframes.
