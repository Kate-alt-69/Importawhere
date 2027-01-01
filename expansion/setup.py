#!/usr/bin/env python3
"""
Importawhere Expansion Card Installer (Python 3 — Cross-Platform)

Installs `expansion.001.card` into Blockbench's user data directory under:
	<BlockbenchUserData>/importawhere/cards/expansion.001.card

Storing cards outside Blockbench's managed plugin cache ensures Blockbench
updates never wipe installed Expansion Cards.

Usage:
	python3 setup.py
	python3 setup.py --blockbench-dir "/path/to/portable/Blockbench"
	python3 setup.py --card "/path/to/expansion.001.card"
"""

import argparse
import os
import platform
import shutil
import sys
import zipfile
from pathlib import Path

CARD_FILENAME = "expansion.001.card"


def get_default_blockbench_user_data() -> Path:
	"""
	Resolves the standard OS-specific Blockbench user data directory:
	- Windows: %APPDATA%\\Blockbench
	- macOS:   ~/Library/Application Support/Blockbench
	- Linux:   ~/.config/Blockbench
	"""
	system = platform.system()
	home = Path.home()

	if system == "Windows":
		appdata = os.environ.get("APPDATA")
		if appdata:
			return Path(appdata) / "Blockbench"
		return home / "AppData" / "Roaming" / "Blockbench"

	if system == "Darwin":
		return home / "Library" / "Application Support" / "Blockbench"

	xdg_config = os.environ.get("XDG_CONFIG_HOME")
	if xdg_config:
		return Path(xdg_config) / "Blockbench"
	return home / ".config" / "Blockbench"


def check_importawhere_plugin_installed(bb_user_dir: Path) -> bool:
	"""
	Checks common Blockbench plugin locations and settings.json for the
	`importawhere` plugin so we can warn if the base plugin is not yet loaded.
	"""
	candidates = [
		bb_user_dir / "plugins" / "blockbench-importawhere.js",
		bb_user_dir / "plugins" / "importawhere" / "blockbench-importawhere.js",
		bb_user_dir / "plugins" / "importawhere.bbplugin",
	]
	if any(path.exists() for path in candidates):
		return True

	# Also inspect Blockbench's settings.json for externally loaded plugin paths
	settings_file = bb_user_dir / "settings.json"
	if settings_file.exists():
		try:
			content = settings_file.read_text(encoding="utf-8", errors="ignore").lower()
			if "importawhere" in content:
				return True
		except OSError:
			pass

	return False


def locate_source_card(explicit_card: str | None) -> Path:
	"""
	Locates `expansion.001.card` next to this script, in the current working
	directory, or packages the current directory if extracted directly from the archive.
	"""
	if explicit_card:
		explicit_path = Path(explicit_card).expanduser().resolve()
		if explicit_path.is_file():
			return explicit_path
		raise FileNotFoundError(f"Specified card archive not found: {explicit_path}")

	script_dir = Path(__file__).resolve().parent
	search_paths = [
		script_dir / CARD_FILENAME,
		script_dir.parent / "dist" / CARD_FILENAME,
		Path.cwd() / CARD_FILENAME,
	]
	for candidate in search_paths:
		if candidate.is_file():
			return candidate

	# If the user unzipped expansion.001.card and ran setup.py from inside it,
	# repackage manifest.json + card_bundle.js + setup scripts cleanly into a temporary card archive.
	manifest_path = script_dir / "manifest.json"
	bundle_path = script_dir / "card_bundle.js"
	if manifest_path.is_file() and bundle_path.is_file():
		repacked = script_dir / CARD_FILENAME
		with zipfile.ZipFile(repacked, "w", compression=zipfile.ZIP_DEFLATED) as zf:
			for name in ("manifest.json", "card_bundle.js", "setup.py", "setup.js"):
				file_path = script_dir / name
				if file_path.is_file():
					zf.write(file_path, arcname=name)
		return repacked

	raise FileNotFoundError(
		f"Could not locate {CARD_FILENAME}. Place setup.py alongside {CARD_FILENAME} or pass --card <path>."
	)


def resolve_blockbench_directory(cli_dir: str | None, non_interactive: bool) -> Path:
	"""
	Verifies Blockbench's user data directory exists, offering a manual path
	fallback prompt when Blockbench is installed in a custom or portable folder.
	"""
	if cli_dir:
		return Path(cli_dir).expanduser().resolve()

	default_dir = get_default_blockbench_user_data()
	if default_dir.is_dir():
		return default_dir

	print(f"[Importawhere] Default Blockbench user data directory not found at:\n\t{default_dir}")
	if non_interactive or not sys.stdin.isatty():
		print("[Importawhere] Proceeding with default path (will be created).")
		return default_dir

	custom = input(
		"Enter your custom/portable Blockbench user data folder (or press Enter to create default): "
	).strip()
	if custom:
		return Path(custom).expanduser().resolve()
	return default_dir


def main() -> int:
	parser = argparse.ArgumentParser(
		description="Install Importawhere Expansion Card (expansion.001.card) for Blockbench Desktop."
	)
	parser.add_argument(
		"--blockbench-dir",
		dest="blockbench_dir",
		help="Custom or portable Blockbench user data directory",
	)
	parser.add_argument(
		"--card",
		dest="card_path",
		help=f"Explicit path to {CARD_FILENAME}",
	)
	parser.add_argument(
		"--yes",
		action="store_true",
		help="Skip interactive prompts (useful for automated installs)",
	)
	args = parser.parse_args()

	print("=== Importawhere Expansion Card Installer (Rev 001 / v0.0.1) ===")

	try:
		source_card = locate_source_card(args.card_path)
	except FileNotFoundError as exc:
		print(f"[Error] {exc}", file=sys.stderr)
		return 1

	bb_dir = resolve_blockbench_directory(args.blockbench_dir, args.yes)
	if not check_importawhere_plugin_installed(bb_dir):
		print(
			"[Notice] The Importawhere base plugin (v0.3.0+) was not detected in Blockbench's cache.\n"
			"\tYou can still install the Expansion Card now, then drag dist/blockbench-importawhere.js into Blockbench."
		)

	cards_dir = bb_dir / "importawhere" / "cards"
	cards_dir.mkdir(parents=True, exist_ok=True)
	destination = cards_dir / CARD_FILENAME

	shutil.copy2(source_card, destination)
	print(f"[Success] Installed Expansion Card to:\n\t{destination}")
	print("Restart Blockbench or click 'Refresh Card Slot' in Importawhere Settings -> Expansion Card.")
	return 0


if __name__ == "__main__":
	sys.exit(main())
