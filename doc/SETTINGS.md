# Importawhere Settings Guide

Open **File -> Preferences -> Importawhere Settings...** (or **Tools -> Importawhere Settings...**) to configure Importawhere across three tabs: **Options**, **Advanced**, and **Expansion Card**.

Settings are persisted to Blockbench's `localStorage` under `importawhere_settings_v3` (automatically migrating existing `v0.2.0` settings from `importawhere_settings_v2`). Every Save & Apply rebuilds Blockbench's `File -> Import`, `File -> Export`, and drag-and-drop handlers immediately without restarting.

## 1. Options Tab

### Format Category Toggles

| Toggle | Default | Effect |
| --- | --- | --- |
| **Have Environmental Imports** | On | Controls `.kmz` and `.wrl`. |
| **Have Legacy Import Support** | On | Controls `.3ds`, `.lwo`, `.wrl`, `.md2`, Three.js `.json`, and ASCII `.stl`/`.ply` exports. |
| **Have 3D Printing & Scan Formats** | On | Controls `.stl`, `.ply`, `.3mf`, `.amf`, and STL/PLY exporters. |
| **Have Voxel & Brick Formats** | On | Controls `.vox`, `.ldr`, and `.mpd`. |
| **Have Animation & 2D Formats** | On | Controls `.bvh` and `.svg`. |
| **Have Expansion Card Formats** | On | Controls `.blend`, `.vrm`, `.pmx`/`.vmd`, `.rbxmx`, `.ma`/`.mb`, `.c4d`, `.hip`/`.hiplc`/`.hipnc`, and `.max`. |
| **Enable Export Options** | On | Master toggle for all Importawhere options in `File -> Export`. |
| **Group Formats in Submenu** | Off | Collapses Importawhere actions into a single `Importawhere >` submenu under `File -> Import` and `File -> Export`. |
| **Show "Any Enabled Format..." Shortcut** | On | Keeps the unified multi-format file picker in `File -> Import`. |

### Scale, Smart Texture Downscaler & AutoImportRig Controls

| Setting | Default | Behavior |
| --- | --- | --- |
| **Default Import Scale** | `16` | Multiplier converting 1 Three.js/Blender meter to 16 Blockbench units. |
| **Default Export Scale Divisor** | `16` | Divisor converting 16 Blockbench units back to 1 meter on export. |
| **Smart Texture Downscaler Prompt** | On | Inspects every imported texture before committing it to Blockbench. |
| **Texture Downscale Threshold (px)** | `1024` | Any texture with `width > threshold` or `height > threshold` triggers the Smart Texture Downscaler dialog offering **Keep Original**, presets (`256px`, `512px`, `1024px`, `2048px`, `50%`, `25%`), or a **Custom Max Dimension**. |
| **Default Texture Resampling** | `Smooth (Bilinear)` | Default HTML5 `<canvas>` resampling mode (`Smooth (Bilinear)` or `Crisp (Nearest)` for pixel art). |
| **AutoImportRig Behavior** | `Ask before importing rig` | Choose between `prompt` (asks `"This Model contains a Rig do you want to import the Rig as well?"`), `always` (auto-import rigs), or `never` (meshes only). |
| **Import Animations with Rig** | On | Translates `THREE.AnimationClip` position, rotation, and scale tracks into Blockbench `Animation` keyframes whenever a rig is imported. |

## 2. Advanced Tab

The **Advanced** tab provides a searchable list of every individual Import and Export option with **Enable All** / **Disable All** buttons.

- Category switches in the **Options** tab take precedence over individual checkboxes; if an item is blocked by its parent category toggle, an amber override notice explains which Options toggle is blocking it.
- Drag-and-drop automatically excludes `.json` so native Blockbench/Minecraft JSON models continue opening through Blockbench's built-in handler.

## 3. Expansion Card Tab

Replaces the legacy v0.2.0 localhost Bridge tab:

- **Card Slot Status:** Displays `Inserted`, `Not Installed`, `Disabled on Web / Mobile`, or `Load Error`.
- **Revision & Manifest:** Displays the loaded card revision (e.g., `001`), display SemVer (`0.0.1`), and `card_id`.
- **Slot Directory:** Shows the resolved `<BlockbenchUserData>/importawhere/cards` path on Desktop.
- **Active Card Modules:** Lists every unlocked parser, decoder, and hook registered by the active `.card` archive.
- **Refresh Card Slot / Download Expansion Card:** Re-scans the cards directory on demand or opens `https://github.com/Kate-alt-69/Importawhere/releases`.
- **Installed 3D Software Paths:** Optional manual executable path overrides for Blender, Cinema 4D, Houdini, Maya, and 3ds Max. Leave blank to use automatic PATH and standard OS install directory detection.
