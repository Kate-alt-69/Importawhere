"""
Dynamic Menu Integration & 3D Viewport Sidebar for Blender 3.0+
(3.r.d/blender/importawhere/menus.py)

Implements two user-selectable menu modes controlled by `prefs.replace_native_menus`:
1. Enabled (default True):
	Replaces Blender's stock `File -> Import` and `File -> Export` entries with
	Importawhere's unified Universal Import, Export Preview Popup, and quick-format
	shortcuts, while dynamically detecting every third-party add-on callback in
	`_draw_funcs` and invoking it directly at the EXACT same menu level so other
	add-ons (e.g. BetterCharacter, Minesport, Kastrick's Utility) behave identically
	to how their authors registered them.
2. Disabled (False):
	Leaves Blender's native `File -> Import` and `File -> Export` menus completely
	untouched and appends a single `Importawhere (iw)` submenu to each, with every
	Importawhere action suffixed with `(iw)`.
"""

import bpy

from .preferences import get_prefs

# Modules belonging to Blender's built-in stock importers/exporters that Importawhere wraps
_STOCK_BLENDER_MODULE_PREFIXES = (
	"bl_ui.",
	"io_scene_",
	"io_mesh_",
	"io_anim_",
	"io_curve_",
	"io_vector_",
	"bpy_extras.",
)

# Saved references to Blender's original draw callables so unregister() restores cleanly
_ORIGINAL_IMPORT_DRAW = None
_ORIGINAL_EXPORT_DRAW = None
_HOOKS_INSTALLED = False


def _is_stock_blender_callback(fn):
	"""Returns True if a menu draw callback belongs to Blender's built-in stock I/O."""
	mod = getattr(fn, "__module__", "") or ""
	if mod.startswith(_STOCK_BLENDER_MODULE_PREFIXES):
		return True
	# Bound method or raw TOPBAR_MT_file_import.draw / TOPBAR_MT_file_export.draw
	qual = getattr(fn, "__qualname__", "") or ""
	if qual.startswith("TOPBAR_MT_file_import.") or qual.startswith("TOPBAR_MT_file_export."):
		return True
	return False


def _is_importawhere_callback(fn):
	"""Returns True if a callback belongs to Importawhere itself (prevents recursion)."""
	mod = getattr(fn, "__module__", "") or ""
	return mod.startswith(__package__)


def _draw_importawhere_import_items(layout, suffix=""):
	"""Draws Importawhere's import actions with an optional `(iw)` suffix."""
	layout.operator(
		"importawhere.import_any",
		text=f"Universal Static Import...{suffix}",
		icon="IMPORT",
	)
	layout.separator()

	op_bb = layout.operator(
		"importawhere.import_any",
		text=f"Blockbench / Minecraft (.bbmodel, .json){suffix}",
		icon="MESH_CUBE",
	)
	op_bb.filter_glob = "*.bbmodel;*.json"

	op_vox = layout.operator(
		"importawhere.import_any",
		text=f"MagicaVoxel / Roblox / LDraw (.vox, .rbxmx, .ldr){suffix}",
		icon="MESH_GRID",
	)
	op_vox.filter_glob = "*.vox;*.rbxmx;*.ldr;*.mpd"

	op_std = layout.operator(
		"importawhere.import_any",
		text=f"glTF / VRM / FBX / OBJ / USD / PMX{suffix}",
		icon="FILE_3D",
	)
	op_std.filter_glob = "*.glb;*.gltf;*.vrm;*.fbx;*.obj;*.usd;*.usdz;*.pmx;*.dae;*.stl;*.ply;*.bvh;*.md2;*.3mf;*.amf;*.ma"

	op_prop = layout.operator(
		"importawhere.import_any",
		text=f"Installed Software Formats (.c4d, .hip, .mb, .max){suffix}",
		icon="TOOL_SETTINGS",
	)
	op_prop.filter_glob = "*.c4d;*.hip;*.hiplc;*.hipnc;*.mb;*.max"


def _draw_importawhere_export_items(layout, suffix=""):
	"""Draws Importawhere's export actions with an optional `(iw)` suffix."""
	layout.operator(
		"importawhere.export_preview",
		text=f"Export Preview...{suffix}",
		icon="EXPORT",
	)
	layout.separator()

	op_glb = layout.operator(
		"importawhere.export_preview",
		text=f"glTF 2.0 (.glb / .gltf){suffix}",
		icon="FILE_3D",
	)
	op_glb.export_format = "GLB"

	op_fbx = layout.operator(
		"importawhere.export_preview",
		text=f"Autodesk FBX (.fbx){suffix}",
		icon="FILE_3D",
	)
	op_fbx.export_format = "FBX"

	op_obj = layout.operator(
		"importawhere.export_preview",
		text=f"Wavefront OBJ (.obj){suffix}",
		icon="FILE_3D",
	)
	op_obj.export_format = "OBJ"

	op_bb = layout.operator(
		"importawhere.export_preview",
		text=f"Blockbench Model (.bbmodel){suffix}",
		icon="MESH_CUBE",
	)
	op_bb.export_format = "BBMODEL"

	op_mc = layout.operator(
		"importawhere.export_preview",
		text=f"Minecraft Model (.json){suffix}",
		icon="MESH_CUBE",
	)
	op_mc.export_format = "MINECRAFT_JSON"


class IMPORTAWHERE_MT_import_submenu(bpy.types.Menu):
	"""Single submenu appended under File -> Import when native menu replacement is disabled."""

	bl_idname = "IMPORTAWHERE_MT_import_submenu"
	bl_label = "Importawhere (iw)"

	def draw(self, context):
		_draw_importawhere_import_items(self.layout, suffix=" (iw)")


class IMPORTAWHERE_MT_export_submenu(bpy.types.Menu):
	"""Single submenu appended under File -> Export when native menu replacement is disabled."""

	bl_idname = "IMPORTAWHERE_MT_export_submenu"
	bl_label = "Importawhere (iw)"

	def draw(self, context):
		_draw_importawhere_export_items(self.layout, suffix=" (iw)")


def _make_takeover_draw(original_draw, is_export):
	"""
	Wraps Blender's TOPBAR_MT_file_import/export draw callable.

	When `replace_native_menus` is True:
	- Draws Importawhere's top-level entries.
	- Dynamically inspects any third-party add-on callbacks registered on the menu
		(before OR after Importawhere loaded) and invokes each one directly on the
		same `self.layout` level so other add-ons behave untouched as their authors intended.

	When `replace_native_menus` is False:
	- Calls Blender's original draw untouched, then appends 1 `Importawhere (iw)` submenu.
	"""

	def _wrapped_draw(self, context):
		prefs = get_prefs(context)
		replace_mode = prefs.replace_native_menus if prefs else True

		if not replace_mode:
			# Native menus untouched + 1 submenu with (iw) items
			original_draw(self, context)
			self.layout.separator()
			menu_id = (
				IMPORTAWHERE_MT_export_submenu.bl_idname
				if is_export
				else IMPORTAWHERE_MT_import_submenu.bl_idname
			)
			self.layout.menu(menu_id, icon="EXPORT" if is_export else "IMPORT")
			return

		# Replace stock Blender entries with Importawhere's unified entries
		if is_export:
			_draw_importawhere_export_items(self.layout, suffix="")
		else:
			_draw_importawhere_import_items(self.layout, suffix="")

		# Dynamically detect and execute third-party add-on callbacks at the EXACT same level
		dyn_funcs = getattr(original_draw, "_draw_funcs", None)
		third_party_funcs = []
		if dyn_funcs:
			for fn in dyn_funcs:
				if _is_importawhere_callback(fn) or _is_stock_blender_callback(fn):
					continue
				third_party_funcs.append(fn)

		# Also check if any add-on appended to the wrapped draw function after we installed
		current_draw = getattr(type(self), "draw", None)
		current_dyn = getattr(current_draw, "_draw_funcs", None)
		if current_dyn:
			for fn in current_dyn:
				if fn is _wrapped_draw or _is_importawhere_callback(fn) or _is_stock_blender_callback(fn):
					continue
				if fn not in third_party_funcs:
					third_party_funcs.append(fn)

		if third_party_funcs:
			self.layout.separator()
			for fn in third_party_funcs:
				try:
					fn(self, context)
				except Exception:
					# Never let a third-party menu callback crash Importawhere's menu
					pass

	return _wrapped_draw


class IMPORTAWHERE_PT_sidebar(bpy.types.Panel):
	"""3D Viewport N-Panel providing one-click Universal Import, Export Preview, and selection stats."""

	bl_label = "Importawhere"
	bl_idname = "IMPORTAWHERE_PT_sidebar"
	bl_space_type = "VIEW_3D"
	bl_region_type = "UI"
	bl_category = "Importawhere"

	def draw(self, context):
		layout = self.layout
		selected = list(context.selected_objects)
		mesh_count = sum(1 for obj in selected if obj.type == "MESH")
		arm_count = sum(1 for obj in selected if obj.type == "ARMATURE")

		box_actions = layout.box()
		box_actions.label(text="Quick Actions", icon="FILE_3D")
		box_actions.operator("importawhere.import_any", text="Universal Import...", icon="IMPORT")
		box_actions.operator("importawhere.export_preview", text="Export Preview...", icon="EXPORT")

		box_sel = layout.box()
		box_sel.label(text="Active Selection", icon="RESTRICT_SELECT_OFF")
		if selected:
			box_sel.label(text=f"Selected: {len(selected)} object(s)")
			box_sel.label(text=f"Meshes: {mesh_count} | Armatures: {arm_count}")
		else:
			box_sel.label(text="Nothing selected (Export Preview uses scene)")


def install_menu_hooks():
	"""Installs the dynamic File -> Import / Export menu wrappers cleanly."""
	global _ORIGINAL_IMPORT_DRAW, _ORIGINAL_EXPORT_DRAW, _HOOKS_INSTALLED
	if _HOOKS_INSTALLED:
		return

	_ORIGINAL_IMPORT_DRAW = bpy.types.TOPBAR_MT_file_import.draw
	_ORIGINAL_EXPORT_DRAW = bpy.types.TOPBAR_MT_file_export.draw

	bpy.types.TOPBAR_MT_file_import.draw = _make_takeover_draw(_ORIGINAL_IMPORT_DRAW, is_export=False)
	bpy.types.TOPBAR_MT_file_export.draw = _make_takeover_draw(_ORIGINAL_EXPORT_DRAW, is_export=True)
	_HOOKS_INSTALLED = True


def uninstall_menu_hooks():
	"""Restores Blender's original File -> Import / Export draw callbacks on unregister."""
	global _ORIGINAL_IMPORT_DRAW, _ORIGINAL_EXPORT_DRAW, _HOOKS_INSTALLED
	if not _HOOKS_INSTALLED:
		return

	if _ORIGINAL_IMPORT_DRAW is not None:
		bpy.types.TOPBAR_MT_file_import.draw = _ORIGINAL_IMPORT_DRAW
	if _ORIGINAL_EXPORT_DRAW is not None:
		bpy.types.TOPBAR_MT_file_export.draw = _ORIGINAL_EXPORT_DRAW

	_ORIGINAL_IMPORT_DRAW = None
	_ORIGINAL_EXPORT_DRAW = None
	_HOOKS_INSTALLED = False


def refresh_menu_hooks():
	"""Ensures hooks are installed when preferences change (mode is read dynamically at draw time)."""
	if not _HOOKS_INSTALLED:
		install_menu_hooks()


CLASSES = (
	IMPORTAWHERE_MT_import_submenu,
	IMPORTAWHERE_MT_export_submenu,
	IMPORTAWHERE_PT_sidebar,
)
