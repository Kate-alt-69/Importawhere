"""
In-Blender Export Preview Popup & Static Export Operator for Blender 3.0+
(3.r.d/blender/importawhere/ui_export.py)

Provides a clean modal Export Preview Popup (`importawhere.export_preview`) that
inspects the user's active selection (or scene) before opening the file save dialog:
- Live preview of objects to export (names, mesh/vert/tri/bone/material/texture counts)
- Pre-flight warnings (unapplied scale, active modifiers, oversized textures)
- Target format picker (`.glb`, `.gltf`, `.fbx`, `.obj`, `.bbmodel`, `.json`, `.stl`, `.ply`, `.dae`, `.usdz`)
- Engine coordinate presets (Default, Unity, Unreal, Godot, Blockbench/Minecraft)
- Extra controls: Apply Modifiers, Apply Transforms, Triangulate, Center to Floor,
	and export-time Texture Downscale cap
"""

import os

import bpy
from bpy.props import BoolProperty, EnumProperty, IntProperty
from bpy_extras.io_utils import ExportHelper

from . import exporters
from .preferences import get_prefs

FORMAT_ITEMS = [
	("GLB", "glTF Binary (.glb)", "Single-file binary glTF 2.0"),
	("GLTF", "glTF JSON (.gltf)", "Separate glTF 2.0 JSON + textures"),
	("FBX", "Autodesk FBX (.fbx)", "Game engine & DCC interchange FBX"),
	("OBJ", "Wavefront OBJ (.obj)", "Static mesh Wavefront OBJ"),
	("BBMODEL", "Blockbench Model (.bbmodel)", "Native Blockbench project with embedded textures"),
	("MINECRAFT_JSON", "Minecraft Model (.json)", "Minecraft Java block/item JSON cubes"),
	("STL", "STL Mesh (.stl)", "3D printing STL mesh"),
	("PLY", "PLY Mesh (.ply)", "Polygon file format PLY"),
	("DAE", "Collada (.dae)", "Collada interchange DAE"),
	("USDZ", "USDZ Archive (.usdz)", "Universal Scene Description archive"),
]

ENGINE_PRESET_ITEMS = [
	("DEFAULT", "Blender Default", "Standard Blender coordinate axes"),
	("UNITY", "Unity (Y-Up)", "Y-Up forward -Z preset tuned for Unity"),
	("UNREAL", "Unreal Engine (Z-Up)", "Z-Up preset tuned for Unreal Engine"),
	("GODOT", "Godot 4 (Y-Up)", "Y-Up preset tuned for Godot 4"),
	("BLOCKBENCH", "Blockbench / Minecraft (16px/m)", "Y-Up 16-units-per-meter Minecraft/Blockbench scale"),
]

EXT_MAP = {
	"GLB": ".glb",
	"GLTF": ".gltf",
	"FBX": ".fbx",
	"OBJ": ".obj",
	"BBMODEL": ".bbmodel",
	"MINECRAFT_JSON": ".json",
	"STL": ".stl",
	"PLY": ".ply",
	"DAE": ".dae",
	"USDZ": ".usdz",
}


class IMPORTAWHERE_OT_export_save(bpy.types.Operator, ExportHelper):
	"""File save dialog invoked right after confirming the Export Preview Popup."""

	bl_idname = "importawhere.export_save"
	bl_label = "Export with Importawhere"
	bl_options = {"REGISTER"}

	filename_ext = ".glb"

	export_format: EnumProperty(name="Format", items=FORMAT_ITEMS, default="GLB")
	selected_only: BoolProperty(name="Selected Objects Only", default=True)
	engine_preset: EnumProperty(name="Engine Preset", items=ENGINE_PRESET_ITEMS, default="DEFAULT")
	apply_modifiers: BoolProperty(name="Apply Modifiers", default=True)
	apply_transforms: BoolProperty(name="Apply Transforms", default=False)
	triangulate: BoolProperty(name="Triangulate Meshes", default=False)
	center_to_floor: BoolProperty(name="Center to Floor (Y/Z=0)", default=False)
	texture_max_dim: IntProperty(name="Max Texture Size (0 = Keep)", default=0, min=0, max=8192)

	def invoke(self, context, event):
		self.filename_ext = EXT_MAP.get(self.export_format, ".glb")
		if context.active_object:
			base = context.active_object.name
		else:
			base = "importawhere_export"
		self.filepath = f"{base}{self.filename_ext}"
		return super().invoke(context, event)

	def execute(self, context):
		expected_ext = EXT_MAP.get(self.export_format, ".glb")
		target = self.filepath
		if not target.lower().endswith(expected_ext):
			target = os.path.splitext(target)[0] + expected_ext

		try:
			exporters.export_scene(
				context=context,
				filepath=target,
				export_format=self.export_format,
				selected_only=self.selected_only,
				engine_preset=self.engine_preset,
				apply_modifiers=self.apply_modifiers,
				apply_transforms=self.apply_transforms,
				triangulate=self.triangulate,
				center_to_floor=self.center_to_floor,
				texture_max_dim=self.texture_max_dim,
			)
		except Exception as exc:
			self.report({"ERROR"}, f"Importawhere export failed: {exc}")
			return {"CANCELLED"}

		self.report({"INFO"}, f"Importawhere: Exported {os.path.basename(target)}")
		return {"FINISHED"}


class IMPORTAWHERE_OT_export_preview(bpy.types.Operator):
	"""Clean in-Blender Export Preview Popup inspecting selected objects before saving."""

	bl_idname = "importawhere.export_preview"
	bl_label = "Importawhere — Export Preview"
	bl_options = {"REGISTER"}

	export_format: EnumProperty(name="Format", items=FORMAT_ITEMS, default="GLB")
	selected_only: BoolProperty(
		name="Selected Objects Only",
		description="Export only selected objects (falls back to scene if nothing is selected)",
		default=True,
	)
	engine_preset: EnumProperty(name="Target Engine", items=ENGINE_PRESET_ITEMS, default="DEFAULT")
	apply_modifiers: BoolProperty(name="Apply Modifiers", default=True)
	apply_transforms: BoolProperty(name="Apply Transforms", default=False)
	triangulate: BoolProperty(name="Triangulate Meshes", default=False)
	center_to_floor: BoolProperty(name="Snap Bottom to Floor", default=False)
	downscale_textures: BoolProperty(name="Cap Export Textures", default=False)
	texture_max_dim: IntProperty(name="Max Texture (px)", default=1024, min=64, max=8192)

	def invoke(self, context, event):
		prefs = get_prefs(context)
		if prefs:
			self.texture_max_dim = prefs.texture_max_dimension
		return context.window_manager.invoke_props_dialog(self, width=480)

	def draw(self, context):
		layout = self.layout
		prefs = get_prefs(context)
		threshold = prefs.texture_max_dimension if prefs else 1024
		stats = exporters.gather_export_stats(
			context,
			selected_only=self.selected_only,
			texture_threshold=threshold,
		)

		# --- Selection & Object Preview ---
		box_prev = layout.box()
		box_prev.label(text=f"Export Preview ({stats['object_count']} object(s))", icon="VIEW3D")
		box_prev.prop(self, "selected_only")

		row_stats = box_prev.row(align=True)
		row_stats.label(text=f"Meshes: {stats['mesh_count']}")
		row_stats.label(text=f"Verts: {stats['vert_count']:,}")
		row_stats.label(text=f"Tris: {stats['tri_count']:,}")

		row_rig = box_prev.row(align=True)
		row_rig.label(text=f"Armatures: {stats['armature_count']} ({stats['bone_count']} bones)")
		row_rig.label(text=f"Mats: {stats['material_count']} | Tex: {stats['texture_count']}")

		# Preview first 6 object names cleanly
		preview_objs = stats["objects"][:6]
		if preview_objs:
			col_list = box_prev.column(align=True)
			for obj in preview_objs:
				icon_name = "ARMATURE_DATA" if obj.type == "ARMATURE" else "MESH_DATA"
				col_list.label(text=f"  {obj.name} ({obj.type.title()})", icon=icon_name)
			if len(stats["objects"]) > 6:
				col_list.label(text=f"  ... and {len(stats['objects']) - 6} more")

		# Pre-flight warnings
		if stats["warnings"]:
			box_warn = layout.box()
			box_warn.label(text="Pre-Flight Checks", icon="ERROR")
			for msg in stats["warnings"]:
				box_warn.label(text=f"• {msg}")

		# --- Format & Settings ---
		box_fmt = layout.box()
		box_fmt.label(text="Export Settings", icon="EXPORT")
		box_fmt.prop(self, "export_format")
		box_fmt.prop(self, "engine_preset")

		col_opts = box_fmt.column(align=True)
		row1 = col_opts.row(align=True)
		row1.prop(self, "apply_modifiers")
		row1.prop(self, "apply_transforms")
		row2 = col_opts.row(align=True)
		row2.prop(self, "triangulate")
		row2.prop(self, "center_to_floor")

		row_tex = box_fmt.row(align=True)
		row_tex.prop(self, "downscale_textures")
		sub = row_tex.row()
		sub.enabled = self.downscale_textures
		sub.prop(self, "texture_max_dim")

	def execute(self, context):
		bpy.ops.importawhere.export_save(
			"INVOKE_DEFAULT",
			export_format=self.export_format,
			selected_only=self.selected_only,
			engine_preset=self.engine_preset,
			apply_modifiers=self.apply_modifiers,
			apply_transforms=self.apply_transforms,
			triangulate=self.triangulate,
			center_to_floor=self.center_to_floor,
			texture_max_dim=self.texture_max_dim if self.downscale_textures else 0,
		)
		return {"FINISHED"}


CLASSES = (
	IMPORTAWHERE_OT_export_save,
	IMPORTAWHERE_OT_export_preview,
)
