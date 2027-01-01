"""
Universal Import Operator & AutoImportRig Dialog for Blender 3.0+
(3.r.d/blender/importawhere/ui_import.py)

Handles:
- Universal Static Import file browser across all pure-Python, built-in, and native-hook formats
- Exact AutoImportRig confirmation dialog:
	"This Model contains a Rig do you want to import the Rig as well?"
- Smart Texture Downscaler pass on newly imported images
"""

import os

import bpy
from bpy.props import BoolProperty, FloatProperty, StringProperty
from bpy_extras.io_utils import ImportHelper

from . import native_hooks
from . import parsers
from . import rig_and_textures
from .preferences import get_prefs


class IMPORTAWHERE_OT_rig_confirm(bpy.types.Operator):
	"""Confirmation dialog displaying the exact AutoImportRig prompt wording."""

	bl_idname = "importawhere.rig_confirm"
	bl_label = "Importawhere — AutoImportRig"
	bl_options = {"INTERNAL"}

	armature_name: StringProperty(default="")

	def invoke(self, context, event):
		return context.window_manager.invoke_props_dialog(self, width=440)

	def draw(self, context):
		layout = self.layout
		layout.label(
			text="This Model contains a Rig do you want to import the Rig as well?",
			icon="ARMATURE_DATA",
		)
		layout.label(text="Click OK to keep the imported rig, or Cancel to keep meshes only.")

	def execute(self, context):
		prefs = get_prefs(context)
		if prefs and prefs.normalize_third_party_bones:
			rig_and_textures.normalize_armature_bones(self.armature_name)
		self.report({"INFO"}, f"Importawhere: Kept rig '{self.armature_name}'.")
		return {"FINISHED"}

	def cancel(self, context):
		rig_and_textures.remove_armature_keep_meshes(self.armature_name)
		self.report({"INFO"}, "Importawhere: Removed rig (meshes only).")


class IMPORTAWHERE_OT_import(bpy.types.Operator, ImportHelper):
	"""Universal static importer dispatching built-in, pure-Python, and native-hook parsers."""

	bl_idname = "importawhere.import_any"
	bl_label = "Importawhere (Universal Static Import)"
	bl_options = {"REGISTER", "UNDO"}

	filter_glob: StringProperty(
		default=(
			"*.bbmodel;*.json;*.vox;*.rbxmx;*.pmx;*.md2;*.ldr;*.mpd;*.ma;*.3mf;*.amf;"
			"*.glb;*.gltf;*.vrm;*.fbx;*.obj;*.dae;*.usd;*.usdz;*.stl;*.ply;*.bvh;*.svg;"
			"*.c4d;*.hip;*.hiplc;*.hipnc;*.mb;*.max"
		),
		options={"HIDDEN"},
	)
	scale: FloatProperty(
		name="Import Scale",
		default=1.0,
		min=0.001,
		max=1000.0,
	)
	import_textures: BoolProperty(
		name="Import Embedded Textures",
		default=True,
	)

	def invoke(self, context, event):
		prefs = get_prefs(context)
		if prefs:
			self.scale = prefs.default_import_scale
		return super().invoke(context, event)

	def execute(self, context):
		prefs = get_prefs(context)
		filepath = self.filepath
		if not os.path.isfile(filepath):
			self.report({"ERROR"}, f"File not found: {filepath}")
			return {"CANCELLED"}

		before_objects = set(bpy.data.objects)
		before_images = set(bpy.data.images)
		ext = os.path.splitext(filepath)[1].lower().lstrip(".")

		try:
			if ext in native_hooks.PROPRIETARY_EXTENSIONS:
				result = native_hooks.convert_and_import_proprietary(
					context=context,
					filepath=filepath,
					scale=self.scale,
				)
			else:
				result = parsers.import_file(
					context=context,
					filepath=filepath,
					scale=self.scale,
					import_textures=self.import_textures,
				)
		except FileNotFoundError as exc:
			self.report({"ERROR"}, str(exc))
			return {"CANCELLED"}
		except Exception as exc:
			self.report({"ERROR"}, f"Importawhere import failed: {exc}")
			return {"CANCELLED"}

		new_objects = [obj for obj in bpy.data.objects if obj not in before_objects]
		new_images = [img for img in bpy.data.images if img not in before_images]

		# Smart Texture Downscaler pass on newly imported images
		if prefs and prefs.texture_downscale_prompt and new_images:
			downscaled = rig_and_textures.downscale_oversized_images(
				images=new_images,
				threshold_px=prefs.texture_max_dimension,
				preset=prefs.texture_downscale_preset,
			)
			if downscaled > 0:
				self.report({"INFO"}, f"Importawhere: Downscaled {downscaled} oversized texture(s).")

		# AutoImportRig pass on newly imported armatures
		new_armatures = [obj for obj in new_objects if obj.type == "ARMATURE"]
		if new_armatures and prefs:
			arm = new_armatures[0]
			if prefs.rig_import_behavior == "NEVER":
				rig_and_textures.remove_armature_keep_meshes(arm.name)
			elif prefs.rig_import_behavior == "ALWAYS":
				if prefs.normalize_third_party_bones:
					rig_and_textures.normalize_armature_bones(arm.name)
			else:
				bpy.ops.importawhere.rig_confirm("INVOKE_DEFAULT", armature_name=arm.name)

		self.report({"INFO"}, f"Importawhere: Imported {result}")
		return {"FINISHED"}


CLASSES = (
	IMPORTAWHERE_OT_rig_confirm,
	IMPORTAWHERE_OT_import,
)
