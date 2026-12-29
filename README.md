# Importawhere

Universal selective 3D importer & exporter plugin for **Blockbench** — adds individual per-format options directly to **File -> Import** and **File -> Export**, plus a multi-tab **Settings** menu (**Options**, **Advanced**, and **Bridge**) to toggle format groups (Environmental, Legacy, 3D Printing, Voxel, Animation/2D) or individual formats on and off.

## Quick Start

```bash
npm install
npm run typecheck
npm run build
```

Drag `dist/importawhere.js` straight into Blockbench (press **Ctrl + J** to hot-reload after rebuilding).

## Configuring Formats in Blockbench

Open **File -> Preferences -> Importawhere Settings...** (or **Tools -> Importawhere Settings...**):
- **Options tab:** Toggle *Have Environmental Imports*, *Have Legacy Import Support*, *Enable Export Options*, *Group Formats in Submenu*, and more.
- **Advanced tab:** Enable or disable every single Import and Export format individually.

## Triggering a GitHub Release

Run from **Actions -> Release Importawhere** on GitHub, or via GitHub CLI:

```bash
gh workflow run release.yml -f version=0.2.0
```

See `DOCUMENT.md` for full architecture notes and `companion/README.md` for the `.blend` companion server API contract.
