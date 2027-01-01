"""
AutoImportRig & Smart Texture Downscaler Helpers for Blender 3.0+
(3.r.d/blender/importawhere/rig_and_textures.py)

Provides:
- Mixamo (`mixamorig:` / `mixamorig_`) and Maya/FBX namespace bone name cleanup
- Safe armature removal when the user declines AutoImportRig ("Meshes Only")
- Smart Texture Downscaler clamping newly imported `bpy.data.images` that exceed
	the configured pixel threshold (default > 1024px)
"""

import re
import bpy


def _clean_bone_name(raw_name):
	"""Strips Mixamo and namespace prefixes from third-party rig bone names."""
	cleaned = re.sub(r"^mixamorig[:_]", "", raw_name.strip(), flags=re.IGNORECASE)
	if "|" in cleaned:
		cleaned = cleaned.rsplit("|", 1)[-1]
	if ":" in cleaned:
		cleaned = cleaned.rsplit(":", 1)[-1]
	return cleaned or raw_name


def normalize_armature_bones(armature_name):
	"""Normalizes bone names on an imported Blender Armature object."""
	arm_obj = bpy.data.objects.get(armature_name)
	if not arm_obj or arm_obj.type != "ARMATURE":
		return
	for bone in arm_obj.data.bones:
		bone.name = _clean_bone_name(bone.name)


def remove_armature_keep_meshes(armature_name):
	"""Unparents child meshes (keeping world transforms) and removes the armature."""
	arm_obj = bpy.data.objects.get(armature_name)
	if not arm_obj or arm_obj.type != "ARMATURE":
		return

	for child in list(arm_obj.children):
		world_mat = child.matrix_world.copy()
		child.parent = None
		child.matrix_world = world_mat
		for mod in list(child.modifiers):
			if mod.type == "ARMATURE" and mod.object == arm_obj:
				child.modifiers.remove(mod)

	arm_data = arm_obj.data
	bpy.data.objects.remove(arm_obj, do_unlink=True)
	if arm_data and arm_data.users == 0:
		bpy.data.armatures.remove(arm_data)


def downscale_oversized_images(images, threshold_px=1024, preset="1024"):
	"""Downscales newly imported Blender images exceeding `threshold_px`."""
	if preset == "KEEP":
		return 0

	count = 0
	for img in images:
		width, height = img.size[0], img.size[1]
		if width <= 0 or height <= 0:
			continue
		if width <= threshold_px and height <= threshold_px:
			continue

		if preset == "PCT_50":
			new_w, new_h = max(1, width // 2), max(1, height // 2)
		elif preset == "PCT_25":
			new_w, new_h = max(1, width // 4), max(1, height // 4)
		else:
			max_dim = int(preset)
			longest = max(width, height)
			if longest <= max_dim:
				continue
			ratio = max_dim / float(longest)
			new_w = max(1, int(round(width * ratio)))
			new_h = max(1, int(round(height * ratio)))

		img.scale(new_w, new_h)
		count += 1

	return count
