#!/usr/bin/env python3
"""
Importawhere Unreal Engine 5 Plugin Build Script (3.r.d/unreal/plugin-build.py)

Validates Python syntax under `3.r.d/unreal/Importawhere/Content/Python/` and
packages `dist/unreal-importawhere.<rev>.zip` so users can extract `Importawhere/`
into `<UEProject>/Plugins/Importawhere/`.
"""

import argparse
import os
import py_compile
import sys
import zipfile
from pathlib import Path

DEFAULT_REVISION = "001"


def validate_python_sources(plugin_dir: Path) -> None:
	"""Compiles every `.py` file inside the Unreal plugin to verify syntax."""
	for py_file in sorted(plugin_dir.rglob("*.py")):
		py_compile.compile(str(py_file), doraise=True)


def build_unreal_zip(repo_root: Path, plugin_dir: Path, revision: str) -> Path:
	"""Packages `Importawhere/` into `dist/unreal-importawhere.<rev>.zip`."""
	dist_dir = repo_root / "dist"
	dist_dir.mkdir(parents=True, exist_ok=True)
	output_zip = dist_dir / f"unreal-importawhere.{revision}.zip"

	with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
		for root, dirs, files in os.walk(plugin_dir):
			dirs[:] = [d for d in dirs if d != "__pycache__"]
			for filename in sorted(files):
				if filename.endswith((".pyc", ".pyo")):
					continue
				full_path = Path(root) / filename
				arcname = full_path.relative_to(plugin_dir.parent).as_posix()
				zf.write(full_path, arcname=arcname)

	return output_zip


def main() -> int:
	parser = argparse.ArgumentParser(description="Build unreal-importawhere.<rev>.zip")
	parser.add_argument("--revision", default=DEFAULT_REVISION, help="3-digit revision tag (default: 001)")
	args = parser.parse_args()

	script_dir = Path(__file__).resolve().parent
	repo_root = script_dir.parent.parent
	plugin_dir = script_dir / "Importawhere"

	if not (plugin_dir / "Importawhere.uplugin").is_file():
		print("[Error] Missing Importawhere.uplugin", file=sys.stderr)
		return 1

	validate_python_sources(plugin_dir)
	output_zip = build_unreal_zip(repo_root, plugin_dir, args.revision)
	size_kb = output_zip.stat().st_size / 1024.0
	print(f"[Importawhere] Built Unreal Engine 5 plugin: {output_zip.relative_to(repo_root)} ({size_kb:.1f} KB)")
	return 0


if __name__ == "__main__":
	sys.exit(main())
