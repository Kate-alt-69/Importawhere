#!/usr/bin/env python3
"""
Importawhere Blender 3.0+ Installer (Python 3 — Cross-Platform)

Installs the `importawhere` add-on folder into every detected Blender 3.x / 4.x / 5.x
user add-ons directory without requiring `blender` to be on PATH:
- Windows: %APPDATA%\\Blender Foundation\\Blender\\<ver>\\scripts\\addons\\importawhere
- macOS:   ~/Library/Application Support/Blender/<ver>/scripts/addons/importawhere
- Linux:   ~/.config/blender/<ver>/scripts/addons/importawhere

Note: Users can also skip running this script entirely and point Blender directly
at `blender-importawhere.001.zip` via Edit -> Preferences -> Add-ons -> Install from Disk.
"""

import argparse
import os
import platform
import re
import shutil
import sys
import zipfile
from pathlib import Path

ADDON_FOLDER_NAME = "importawhere"
ZIP_ARCHIVE_NAME = "blender-importawhere.001.zip"
VERSION_DIR_RE = re.compile(r"^([3-9]|[1-9]\d+)\.\d+$")


def get_blender_config_root() -> Path:
	"""Resolves the OS-specific parent directory containing Blender version config folders."""
	system = platform.system()
	home = Path.home()
	if system == "Windows":
		appdata = os.environ.get("APPDATA")
		base = Path(appdata) if appdata else (home / "AppData" / "Roaming")
		return base / "Blender Foundation" / "Blender"
	if system == "Darwin":
		return home / "Library" / "Application Support" / "Blender"
	xdg = os.environ.get("XDG_CONFIG_HOME")
	base = Path(xdg) if xdg else (home / ".config")
	return base / "blender"


def discover_blender_addon_dirs(config_root: Path) -> list[Path]:
	"""Finds all Blender 3.0+ version directories under `config_root`."""
	if not config_root.is_dir():
		return []
	targets = []
	for entry in sorted(config_root.iterdir()):
		if entry.is_dir() and VERSION_DIR_RE.match(entry.name):
			targets.append(entry / "scripts" / "addons")
	return targets


def install_from_folder(src_addon_dir: Path, addons_dir: Path) -> Path:
	"""Copies the `importawhere` add-on package into a target Blender `scripts/addons` folder."""
	addons_dir.mkdir(parents=True, exist_ok=True)
	dst = addons_dir / ADDON_FOLDER_NAME
	if dst.exists():
		shutil.rmtree(dst)
	shutil.copytree(
		src_addon_dir,
		dst,
		ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"),
	)
	return dst


def install_from_zip(zip_path: Path, addons_dir: Path) -> Path:
	"""Extracts `importawhere/` from `blender-importawhere.001.zip` into `scripts/addons`."""
	addons_dir.mkdir(parents=True, exist_ok=True)
	dst = addons_dir / ADDON_FOLDER_NAME
	if dst.exists():
		shutil.rmtree(dst)
	with zipfile.ZipFile(zip_path, "r") as zf:
		zf.extractall(addons_dir)
	return dst


def main() -> int:
	parser = argparse.ArgumentParser(
		description="Install Importawhere into Blender 3.0+ (no PATH required)."
	)
	parser.add_argument(
		"--blender-addons-dir",
		dest="addons_dir",
		help="Explicit Blender scripts/addons directory (for custom/portable installs)",
	)
	parser.add_argument(
		"--zip",
		dest="zip_path",
		help=f"Explicit path to {ZIP_ARCHIVE_NAME}",
	)
	parser.add_argument("--yes", action="store_true", help="Skip interactive prompts")
	args = parser.parse_args()

	print("=== Importawhere Blender 3.0+ Add-on Installer (Rev 001) ===")

	script_dir = Path(__file__).resolve().parent
	src_zip = Path(args.zip_path).expanduser().resolve() if args.zip_path else None
	src_folder = script_dir if (script_dir / "__init__.py").is_file() else None

	if src_zip is None and src_folder is None:
		for candidate in (
			script_dir / ZIP_ARCHIVE_NAME,
			script_dir.parent.parent / "dist" / ZIP_ARCHIVE_NAME,
			Path.cwd() / ZIP_ARCHIVE_NAME,
		):
			if candidate.is_file():
				src_zip = candidate
				break

	if src_zip is None and src_folder is None:
		print(f"[Error] Could not locate {ADDON_FOLDER_NAME}/__init__.py or {ZIP_ARCHIVE_NAME}.", file=sys.stderr)
		return 1

	if args.addons_dir:
		target_dirs = [Path(args.addons_dir).expanduser().resolve()]
	else:
		config_root = get_blender_config_root()
		target_dirs = discover_blender_addon_dirs(config_root)
		if not target_dirs:
			print(f"[Importawhere] No Blender 3.0+ config folders detected under:\n\t{config_root}")
			if args.yes or not sys.stdin.isatty():
				print("[Error] Pass --blender-addons-dir <path> to specify a custom/portable Blender folder.", file=sys.stderr)
				return 1
			custom = input("Enter your Blender scripts/addons folder path: ").strip()
			if not custom:
				return 1
			target_dirs = [Path(custom).expanduser().resolve()]

	for addons_dir in target_dirs:
		if src_zip is not None and src_zip.is_file():
			installed = install_from_zip(src_zip, addons_dir)
		else:
			installed = install_from_folder(src_folder, addons_dir)
		print(f"[Success] Installed Importawhere to:\n\t{installed}")

	print("Open Blender -> Edit -> Preferences -> Add-ons and enable 'Importawhere'.")
	return 0


if __name__ == "__main__":
	sys.exit(main())
