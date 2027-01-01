#!/usr/bin/env python3
"""
Importawhere Blender 3.0+ Add-on Build Script (3.r.d/blender/plugin-build.py)

Validates Python syntax across `3.r.d/blender/importawhere/` and packages
`dist/blender-importawhere.<rev>.zip` (default `blender-importawhere.001.zip`)
with `importawhere/` at the archive root so users can either:
1. Point Blender directly at the `.zip` (Edit -> Preferences -> Add-ons -> Install from Disk)
2. Extract and run the bundled `importawhere/setup.py` or `importawhere/setup.js`
"""

import argparse
import os
import py_compile
import sys
import zipfile
from pathlib import Path

DEFAULT_REVISION = "001"


def validate_python_sources(addon_dir: Path) -> None:
	"""Compiles every `.py` file under the Blender add-on to catch syntax issues before packaging."""
	for py_file in sorted(addon_dir.rglob("*.py")):
		py_compile.compile(str(py_file), doraise=True)


def build_blender_addon_zip(repo_root: Path, addon_dir: Path, revision: str) -> Path:
	"""Packages `importawhere/` into `dist/blender-importawhere.<rev>.zip`."""
	dist_dir = repo_root / "dist"
	dist_dir.mkdir(parents=True, exist_ok=True)
	output_zip = dist_dir / f"blender-importawhere.{revision}.zip"

	with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
		for root, dirs, files in os.walk(addon_dir):
			dirs[:] = [d for d in dirs if d != "__pycache__"]
			for filename in sorted(files):
				if filename.endswith((".pyc", ".pyo")):
					continue
				full_path = Path(root) / filename
				rel_inside_addon = full_path.relative_to(addon_dir).as_posix()
				arcname = f"importawhere/{rel_inside_addon}"
				zf.write(full_path, arcname=arcname)

	return output_zip


def main() -> int:
	parser = argparse.ArgumentParser(description="Build blender-importawhere.<rev>.zip")
	parser.add_argument(
		"--revision",
		default=DEFAULT_REVISION,
		help="3-digit revision tag for output zip (default: 001)",
	)
	args = parser.parse_args()

	script_dir = Path(__file__).resolve().parent
	repo_root = script_dir.parent.parent
	addon_dir = script_dir / "importawhere"

	if not (addon_dir / "__init__.py").is_file():
		print(f"[Error] Missing Blender add-on entry point: {addon_dir / '__init__.py'}", file=sys.stderr)
		return 1

	validate_python_sources(addon_dir)
	output_zip = build_blender_addon_zip(repo_root, addon_dir, args.revision)
	size_kb = output_zip.stat().st_size / 1024.0
	print(f"[Importawhere] Built Blender 3.0+ add-on: {output_zip.relative_to(repo_root)} ({size_kb:.1f} KB)")
	return 0


if __name__ == "__main__":
	sys.exit(main())
