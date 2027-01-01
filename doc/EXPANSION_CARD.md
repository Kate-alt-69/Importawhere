# Importawhere Expansion Card (`expansion.001.card`)

Because Importawhere is self-hosted via GitHub Releases / GitHub Pages, heavy binary parsers, extra project format decoders, and installed-software headless hooks live in a modular optional `.card` archive (`dist/expansion.001.card`) loaded on **Blockbench Desktop**.

On **Blockbench Web / Mobile**, local card execution is gracefully disabled with an informational notice in **Settings -> Expansion Card**, while all built-in static importers and exporters continue working normally.

## `.card` Archive Anatomy

`dist/expansion.001.card` is a standard DEFLATE `.zip` archive containing four files:

| File Inside Archive | Purpose |
| --- | --- |
| `manifest.json` | Declares `card_id` (`"importawhere.expansion.001"`), internal revision (`"001"`), display SemVer (`"0.0.1"`), `min_importawhere_version` (`"0.3.0"`), entry script (`"card_bundle.js"`), and unlocked module names. |
| `card_bundle.js` | Compiled CommonJS bundle built from `expansion/src/index.ts`, exposing `registerExpansionCard(host)`. |
| `setup.py` | Cross-platform Python 3 installer script. |
| `setup.js` | Cross-platform Node.js installer script. |

### Installation Path

Cards are installed outside Blockbench's managed plugin cache so Blockbench or plugin updates never wipe them:

- **Windows:** `%APPDATA%\Blockbench\importawhere\cards\expansion.001.card`
- **macOS:** `~/Library/Application Support/Blockbench/importawhere/cards/expansion.001.card`
- **Linux:** `~/.config/Blockbench/importawhere/cards/expansion.001.card`

Run either `python3 setup.py` or `node setup.js` (pass `--blockbench-dir <path>` for portable/custom installs), then click **Refresh Card Slot** in **Settings -> Expansion Card**.

## Native `.blend` Static Parser & SDNA Version Support Matrix

`expansion/src/blend_parser.ts` reads `.blend` files statically without launching Blender:

| Blender Generation | Header Layout | Compression | Mesh Geometry Layout | Support Status |
| --- | --- | --- | --- | --- |
| **Ancient (< 2.63, pre-BMesh)** | 12-byte (`BLENDER...`) | Raw / Gzip | Legacy `MFace` | **Rejected immediately** with clear Legacy prompt + optional installed-Blender fallback button. |
| **Classic 2.x (2.63 – 2.93)** | 12-byte (`BLENDER_v...` / `BLENDER-v...`) | Raw / Gzip (`0x1F 0x8B`) | BMesh (`MVert`, `MPoly`, `MLoop`) | **Supported** via dynamic SDNA reader. |
| **Modern 3.x (3.0 – 3.6)** | 12-byte (`BLENDER-v30x`) | Raw / Zstandard (`0x28 0xB5 0x2F 0xFD`) | BMesh & CustomData (`vdata`/`ldata`) | **Supported** with per-ID `DATA` scoping. |
| **Modern 4.x (4.0 – 4.5)** | 12-byte (`BLENDER-v40x`) | Raw / Zstandard | CustomData (`.position`, `.corner_vert`, `face_offset_indices`) | **Supported** with per-ID `DATA` scoping. |
| **Blender 5.0+** | 17-byte (`BLENDER17-01v0500`, 64-bit BHead) | Raw / Zstandard | CustomData (`.position`, `.corner_vert`, `face_offset_indices`) | **Supported** with 64-bit block length & per-ID `DATA` scoping. |

### Per-ID `DATA` Scoping & Append-Style Virtual Folder Browser

- Each `DATA` block is scoped to its owning top-level ID block (`ME`, `OB`, `AR`, `GR`/`CL`, `MA`, `IM`), preventing reused pointer addresses in Blender 3.x/5.0+ from cross-contaminating meshes.
- The **Blender Append-Style Virtual Folder Browser** groups data-blocks into `Collection/`, `Object/`, `Mesh/`, `Armature/`, `Material/`, and `Image/` folders with a toggleable **Flat / Raw View** so you can selectively append meshes and armatures.

## Installed-Software Headless Hooks & Security

`expansion/src/native_hooks.ts` provides static headless conversion for closed proprietary formats or unapplied modifiers using software **already installed** on your machine:

| Software | Formats | Headless Invocation |
| --- | --- | --- |
| Blender | `.blend` | `blender --background --disable-autoexec` |
| Cinema 4D | `.c4d` | `c4dpy` |
| SideFX Houdini | `.hip`, `.hiplc`, `.hipnc` | `hython` / `hbatch` |
| Autodesk Maya | `.ma`, `.mb` | `mayapy` / `mayabatch` |
| Autodesk 3ds Max | `.max` | `3dsmaxbatch.exe` |

### Security & User-Control Guarantees

- **Never Auto-Installs:** Importawhere never downloads or installs third-party 3D applications. If an application is not found via Settings overrides, `PATH`, or standard OS directories, it prompts: `"The software for this file doesn't exist on this computer."` with a **Locate Executable...** button (plus **Use Raw .blend Reader** for `.blend` files).
- **`--disable-autoexec` Enforced:** Blender is always invoked with `--disable-autoexec` so untrusted `.blend` files cannot run embedded Python startup scripts or drivers.
- **Temporary Sandbox Cleanup:** Temporary export scripts and intermediate `.glb` files are written to an isolated OS temp directory and deleted automatically in a `finally` block after import.
