#!/usr/bin/env python3
"""
Importawhere Godot 4 Plugin Build Script (3.r.d/godot/plugin-build.py)

Packages `3.r.d/godot/addons/importawhere/` into `dist/godot-importawhere.<rev>.zip`
so users can extract directly into their Godot 4 project root and enable
`Importawhere (iw)` under Project -> Project Settings -> Plugins.
"""

import argparse
import os
import sys
import zipfile
from pathlib import Path

DEFAULT_REVISION = "001"


def build_godot_zip(repo_root: Path, addons_root: Path, revision: str) -> Path:
	"""Packages `addons/importawhere/` into `dist/godot-importawhere.<rev>.zip`."""
	dist_dir = repo_root / "dist"
	dist_dir.mkdir(parents=True, exist_ok=True)
	output_zip = dist_dir / f"godot-importawhere.{revision}.zip"

	with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
		for root, dirs, files in os.walk(addons_root):
			dirs[:] = [d for d in dirs if d != "__pycache__"]
			for filename in sorted(files):
				full_path = Path(root) / filename
				arcname = full_path.relative_to(addons_root.parent).as_posix()
				zf.write(full_path, arcname=arcname)

	return output_zip


def main() -> int:
	parser = argparse.ArgumentParser(description="Build godot-importawhere.<rev>.zip")
	parser.add_argument("--revision", default=DEFAULT_REVISION, help="3-digit revision tag (default: 001)")
	args = parser.parse_args()

	script_dir = Path(__file__).resolve().parent
	repo_root = script_dir.parent.parent
	addons_root = script_dir / "addons"

	if not (addons_root / "importawhere" / "plugin.cfg").is_file():
		print("[Error] Missing Godot plugin.cfg", file=sys.stderr)
		return 1

	output_zip = build_godot_zip(repo_root, addons_root, args.revision)
	size_kb = output_zip.stat().st_size / 1024.0
	print(f"[Importawhere] Built Godot 4 plugin: {output_zip.relative_to(repo_root)} ({size_kb:.1f} KB)")
	return 0


if __name__ == "__main__":
	sys.exit(main())
