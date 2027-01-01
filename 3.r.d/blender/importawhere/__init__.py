"""
Importawhere for Blender 3.0+ (3.r.d/blender/importawhere/__init__.py)

Self-contained static universal 3D importer & exporter add-on for Blender 3.0
through 5.x (no Expansion Card required). Supports direct zip installation via
Edit -> Preferences -> Add-ons -> Install from Disk (`blender-importawhere.001.zip`)
or automated installation via the bundled `setup.py` / `setup.js` scripts.

Core rules:
- Strictly a static importer/exporter (no live file watching or auto-sync).
- Never auto-installs third-party 3D software.
- By default (`replace_native_menus = True`), replaces stock File -> Import / Export
	menus while preserving every third-party add-on's entries at their exact native level.
	When disabled, leaves Blender's native menus untouched and appends 1 `(iw)` submenu.
"""

bl_info = {
	"name": "Importawhere — Universal Static 3D Importer & Exporter",
	"author": "Kate-alt-69",
	"version": (0, 3, 0),
	"blender": (3, 0, 0),
	"location": "File > Import / Export & 3D Viewport > N-Panel > Importawhere",
	"description": (
		"Universal static 3D importer & exporter with Export Preview Popup, "
		"dynamic File menu takeover respecting other add-ons, Blockbench (.bbmodel), "
		"Minecraft (.json), MagicaVoxel (.vox), Roblox (.rbxmx), LDraw (.ldr), PMX, "
		"Maya ASCII (.ma), Smart Texture Downscaler, and AutoImportRig."
	),
	"category": "Import-Export",
}

import bpy

from . import menus
from . import preferences
from . import ui_export
from . import ui_import

CLASSES = (
	*preferences.CLASSES,
	*ui_import.CLASSES,
	*ui_export.CLASSES,
	*menus.CLASSES,
)


def register():
	"""Registers all Importawhere classes and installs dynamic File menu hooks."""
	for cls in CLASSES:
		bpy.utils.register_class(cls)
	menus.install_menu_hooks()


def unregister():
	"""Restores Blender's original File menus and unregisters all Importawhere classes."""
	menus.uninstall_menu_hooks()
	for cls in reversed(CLASSES):
		bpy.utils.unregister_class(cls)
