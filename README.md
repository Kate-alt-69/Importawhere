# Importawhere (v0.3.0)

Self-hosted static universal selective 3D importer & exporter for **Blockbench** — featuring per-format **File -> Import** and **File -> Export** options, a **Smart Texture Downscaler**, **AutoImportRig & Animation Importer** (Mixamo/Rokoko ready), a three-tab **Settings** UI (**Options**, **Advanced**, **Expansion Card**), and the optional **`expansion.001.card`** Desktop mod archive.

## Quick Start

```bash
npm install
npm run typecheck
npm run build
```

This builds both:
- `dist/blockbench-importawhere.js` — Drag straight into Blockbench (press **Ctrl + J** to hot-reload).
- `dist/expansion.001.card` — Optional Desktop Expansion Card archive unlocking native `.blend` parsing (2.63–5.x), Append-style virtual folder browsing, installed-software headless hooks, Draco/Meshopt decoders, extended textures, and `.vrm` / `.ma` / `.pmx` / `.vmd` / `.rbxmx`.

### Installing the Expansion Card (Desktop)

Download `expansion.001.card` from [GitHub Releases](https://github.com/Kate-alt-69/Importawhere/releases) and run either bundled installer:

```bash
python3 setup.py
# or
node setup.js
```

Both scripts place `expansion.001.card` into `<BlockbenchUserData>/importawhere/cards/` outside Blockbench's plugin cache so updates never wipe it.

## Configuring Importawhere in Blockbench

Open **File -> Preferences -> Importawhere Settings...** (or **Tools -> Importawhere Settings...**):
- **Options tab:** Toggle format categories, Texture Downscaler threshold & resampling, AutoImportRig default behavior, submenu grouping, and scales.
- **Advanced tab:** Enable or disable every single Import and Export format individually.
- **Expansion Card tab:** Inspect card slot status (`Inserted` / `Not Installed`), loaded revision (`001`), active card modules, download link, and optional native software executable paths.

## Triggering a GitHub Release

Run from **Actions -> Release Importawhere** on GitHub, or via GitHub CLI:

```bash
gh workflow run release.yml -f version=0.3.0
```

## Documentation

- [`DOCUMENT.md`](DOCUMENT.md) — High-level technical architecture
- [`doc/FILE_MAP.md`](doc/FILE_MAP.md) — Repository & Expansion Card file map
- [`doc/FORMATS.md`](doc/FORMATS.md) — Complete built-in & Expansion Card format matrix
- [`doc/SETTINGS.md`](doc/SETTINGS.md) — Options, Advanced, Texture Downscaler & Expansion Card settings
- [`doc/RIGS_AND_ANIMATIONS.md`](doc/RIGS_AND_ANIMATIONS.md) — AutoImportRig & Mixamo/Rokoko animation mapping
- [`doc/EXPANSION_CARD.md`](doc/EXPANSION_CARD.md) — `.card` anatomy, `.blend` SDNA support matrix & headless security

## Third-Party Ports (`3.r.d/`)

Blockbench is the primary target; third-party ports live under `3.r.d/<platform>/`:

```bash
python3 3.r.d/blender/plugin-build.py
```

This builds `dist/blender-importawhere.001.zip` for **Blender 3.0 – 5.x**. Point Blender directly at the `.zip` (**Edit -> Preferences -> Add-ons -> Install from Disk**), or extract and run `importawhere/setup.py` / `importawhere/setup.js`.
