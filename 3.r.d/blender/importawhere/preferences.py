"""
Importawhere Add-on Preferences for Blender 3.0+
(3.r.d/blender/importawhere/preferences.py)

Stores persistent user configuration under Edit -> Preferences -> Add-ons:
- Menu integration mode: Replace File -> Import / Export (default True, dynamically
	preserving third-party add-on entries at their native menu level) vs. disabled
	mode (leaves native menus untouched and appends a single `(iw)` submenu)
- Format category toggles and default import scale
- Smart Texture Downscaler threshold and target preset
- AutoImportRig behavior and Mixamo/Rokoko bone name cleanup
- Explicit executable path overrides for optional native software hooks (never assumes PATH)
"""

import bpy
from bpy.props import (
	BoolProperty,
	EnumProperty,
	FloatProperty,
	IntProperty,
	StringProperty,
)


def _on_menu_mode_update(self, context):
	"""Re-applies Importawhere menu hooks immediately when the user toggles the menu mode."""
	from . import menus
	menus.refresh_menu_hooks()


class IMPORTAWHERE_AddonPreferences(bpy.types.AddonPreferences):
	"""Tabbed add-on preferences panel shown in Blender's Add-ons window."""

	bl_idname = __package__

	active_tab: EnumProperty(
		name="Settings Tab",
		items=[
			("GENERAL", "General & Menus", "Menu integration and format categories"),
			("TEXTURES", "Textures & Rigs", "Smart Texture Downscaler and AutoImportRig"),
			("NATIVE", "Native Hooks", "Optional executable paths for installed 3D software"),
		],
		default="GENERAL",
	)

	# --- Menu Integration ---
	replace_native_menus: BoolProperty(
		name="Replace File -> Import / Export Menus",
		description=(
			"When enabled (default), replaces Blender's stock File -> Import / Export "
			"entries while keeping all third-party add-ons untouched at the same menu level. "
			"When disabled, leaves Blender's menus untouched and appends one 'Importawhere (iw)' submenu."
		),
		default=True,
		update=_on_menu_mode_update,
	)

	# --- Format Category Toggles ---
	enable_blockbench_voxel: BoolProperty(
		name="Blockbench, Minecraft & Voxel (.bbmodel, .json, .vox)",
		description="Enable pure-Python Blockbench, Minecraft JSON, and MagicaVoxel importers",
		default=True,
	)
	enable_extra_projects: BoolProperty(
		name="Extra Project Formats (.vrm, .pmx, .rbxmx, .ldr, .ma, .3mf, .amf, .md2)",
		description="Enable direct static parsers for VRM, PMX, Roblox XML, LDraw, Maya ASCII, 3MF, AMF, and MD2",
		default=True,
	)
	default_import_scale: FloatProperty(
		name="Default Import Scale",
		description="Scale multiplier applied to custom static parsers",
		default=1.0,
		min=0.001,
		max=1000.0,
	)

	# --- Smart Texture Downscaler ---
	texture_downscale_prompt: BoolProperty(
		name="Enable Smart Texture Downscaler",
		description="Inspect imported textures larger than the configured pixel threshold",
		default=True,
	)
	texture_max_dimension: IntProperty(
		name="Texture Threshold (px)",
		description="Textures exceeding this width or height are scaled down",
		default=1024,
		min=64,
		max=8192,
	)
	texture_downscale_preset: EnumProperty(
		name="Downscale Target",
		items=[
			("KEEP", "Keep Original", "Do not downscale imported textures"),
			("256", "256px", "Clamp longest edge to 256px"),
			("512", "512px", "Clamp longest edge to 512px"),
			("1024", "1024px", "Clamp longest edge to 1024px"),
			("2048", "2048px", "Clamp longest edge to 2048px"),
			("PCT_50", "50%", "Scale both dimensions by 50%"),
			("PCT_25", "25%", "Scale both dimensions by 25%"),
		],
		default="1024",
	)

	# --- AutoImportRig ---
	rig_import_behavior: EnumProperty(
		name="AutoImportRig Behavior",
		items=[
			("PROMPT", "Ask Before Importing Rig", "Prompt when skeletal data is detected"),
			("ALWAYS", "Always Import Rig", "Import detected rigs automatically"),
			("NEVER", "Meshes Only", "Skip importing skeletal armatures"),
		],
		default="PROMPT",
	)
	normalize_third_party_bones: BoolProperty(
		name="Normalize Mixamo / Rokoko Bone Names",
		description="Strip mixamorig: and namespace prefixes from imported armatures",
		default=True,
	)

	# --- Optional Native Software Hook Overrides (never assumes PATH) ---
	c4d_executable: StringProperty(
		name="Cinema 4D (c4dpy)",
		subtype="FILE_PATH",
		description="Optional path to c4dpy executable for static .c4d conversion",
		default="",
	)
	houdini_executable: StringProperty(
		name="Houdini (hython)",
		subtype="FILE_PATH",
		description="Optional path to hython/hbatch executable for static .hip/.hiplc/.hipnc conversion",
		default="",
	)
	maya_executable: StringProperty(
		name="Autodesk Maya (mayapy)",
		subtype="FILE_PATH",
		description="Optional path to mayapy/mayabatch executable for static .mb/.ma conversion",
		default="",
	)
	max_executable: StringProperty(
		name="3ds Max (3dsmaxbatch)",
		subtype="FILE_PATH",
		description="Optional path to 3dsmaxbatch.exe for static .max conversion",
		default="",
	)

	def draw(self, context):
		layout = self.layout

		row_tabs = layout.row()
		row_tabs.prop(self, "active_tab", expand=True)

		if self.active_tab == "GENERAL":
			box_menu = layout.box()
			box_menu.label(text="Menu Integration", icon="TOPBAR")
			box_menu.prop(self, "replace_native_menus")
			if self.replace_native_menus:
				box_menu.label(
					text="Active: Replacing stock File -> Import/Export (other add-ons stay intact at their native level).",
					icon="CHECKMARK",
				)
			else:
				box_menu.label(
					text="Active: Stock menus untouched; added one 'Importawhere (iw)' submenu to Import and Export.",
					icon="INFO",
				)

			box_cats = layout.box()
			box_cats.label(text="Format Categories", icon="FILE_3D")
			box_cats.prop(self, "enable_blockbench_voxel")
			box_cats.prop(self, "enable_extra_projects")
			box_cats.prop(self, "default_import_scale")

		elif self.active_tab == "TEXTURES":
			box_tex = layout.box()
			box_tex.label(text="Smart Texture Downscaler", icon="IMAGE_DATA")
			box_tex.prop(self, "texture_downscale_prompt")
			row = box_tex.row()
			row.enabled = self.texture_downscale_prompt
			row.prop(self, "texture_max_dimension")
			row.prop(self, "texture_downscale_preset")

			box_rig = layout.box()
			box_rig.label(text="AutoImportRig & Animations", icon="ARMATURE_DATA")
			box_rig.prop(self, "rig_import_behavior")
			box_rig.prop(self, "normalize_third_party_bones")

		elif self.active_tab == "NATIVE":
			box_hooks = layout.box()
			box_hooks.label(text="Installed 3D Software Hooks (Optional, Never Auto-Installed)", icon="TOOL_SETTINGS")
			box_hooks.label(text="Leave blank to auto-scan standard OS install folders (never relies on PATH).")
			box_hooks.prop(self, "c4d_executable")
			box_hooks.prop(self, "houdini_executable")
			box_hooks.prop(self, "maya_executable")
			box_hooks.prop(self, "max_executable")


def get_prefs(context=None):
	"""Safely resolves Importawhere add-on preferences from the active Blender context."""
	ctx = context or bpy.context
	if not ctx or not hasattr(ctx, "preferences"):
		return None
	addon = ctx.preferences.addons.get(__package__)
	return addon.preferences if addon else None


CLASSES = (IMPORTAWHERE_AddonPreferences,)
