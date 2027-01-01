#!/usr/bin/env python3
"""
Importawhere Unity UPM Package Build Script (3.r.d/unity/plugin-build.py)

Packages `3.r.d/unity/com.importawhere.unity/` into `dist/unity-importawhere.<rev>.zip`
so users can extract and add it via Unity Package Manager (Add package from disk -> package.json).
"""

import argparse
import os
import sys
import zipfile
from pathlib import Path

DEFAULT_REVISION = "001"


def build_unity_zip(repo_root: Path, pkg_dir: Path, revision: str) -> Path:
	"""Packages `com.importawhere.unity/` into `dist/unity-importawhere.<rev>.zip`."""
	dist_dir = repo_root / "dist"
	dist_dir.mkdir(parents=True, exist_ok=True)
	output_zip = dist_dir / f"unity-importawhere.{revision}.zip"

	with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
		for root, dirs, files in os.walk(pkg_dir):
			dirs[:] = [d for d in dirs if d != "__pycache__"]
			for filename in sorted(files):
				full_path = Path(root) / filename
				arcname = full_path.relative_to(pkg_dir.parent).as_posix()
				zf.write(full_path, arcname=arcname)

	return output_zip


def main() -> int:
	parser = argparse.ArgumentParser(description="Build unity-importawhere.<rev>.zip")
	parser.add_argument("--revision", default=DEFAULT_REVISION, help="3-digit revision tag (default: 001)")
	args = parser.parse_args()

	script_dir = Path(__file__).resolve().parent
	repo_root = script_dir.parent.parent
	pkg_dir = script_dir / "com.importawhere.unity"

	if not (pkg_dir / "package.json").is_file():
		print("[Error] Missing Unity package.json", file=sys.stderr)
		return 1

	output_zip = build_unity_zip(repo_root, pkg_dir, args.revision)
	size_kb = output_zip.stat().st_size / 1024.0
	print(f"[Importawhere] Built Unity package: {output_zip.relative_to(repo_root)} ({size_kb:.1f} KB)")
	return 0


if __name__ == "__main__":
	sys.exit(main())
