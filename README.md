# Importawhere

Universal selective 3D model and scene importer plugin for **Blockbench** — import meshes, voxels, extruded SVGs, and mocap skeletons from 18+ formats, plus cherry-pick objects from native `.blend` projects using the optional companion bridge.

## Quick Start

```bash
npm install
npm run typecheck
npm run build
```

Then drag `dist/importawhere.js` straight into Blockbench (press **Ctrl + J** to hot-reload after rebuilding).

## Push to GitHub

```bash
git init
git add .
git commit -m "feat: initial Importawhere Blockbench plugin scaffold"
gh repo create Kate-alt-69/Importawhere --public --source=. --remote=origin --push
```

## Submitting to the Official Blockbench Plugin Store

1. Fork `JannisX11/blockbench-plugins`.
2. Copy `dist/importawhere.js`, `about.md`, `LICENSE.md`, and `src/` into `plugins/importawhere/`.
3. Add the entry from `plugins.json.snippet` into `plugins.json` (ensure metadata matches `src/index.ts` exactly).
4. Run `npm install && npm run validate` in the forked store repo and open a Pull Request.

See `DOCUMENT.md` for full architecture notes and `companion/README.md` for the `.blend` companion server API contract.
