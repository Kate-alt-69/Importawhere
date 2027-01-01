"""
Static Exporters & Scene Inspection Helpers for Blender 3.0+
(3.r.d/blender/importawhere/exporters.py)

Provides:
- Live scene/selection statistics and pre-flight warning checks for the Export Preview Popup
- Pure-Python Blockbench `.bbmodel` exporter (free-form meshes, bone outliner, embedded base64 PNG textures)
- Pure-Python Minecraft `.json` block/item cube exporter
- Blender 3.0–5.x compatible wrappers for `.glb`, `.gltf`, `.fbx`, `.obj`, `.stl`, `.ply`, `.dae`, `.usdz`
- Engine coordinate presets (Default, Unity, Unreal, Godot, Blockbench/Minecraft)
- Non-destructive temporary-copy transforms (Apply Modifiers, Apply Transforms, Triangulate, Center to Floor)
"""

import base64
import json
import os
import tempfile
import uuid

import bpy
from mathutils import Vector


def gather_export_stats(context, selected_only=True, texture_threshold=1024):
	"""Inspects target objects and returns mesh, vertex, triangle, rig, texture counts, and warnings."""
	objects = list(context.selected_objects) if selected_only else list(context.scene.objects)
	if not objects and selected_only:
		objects = list(context.scene.objects)

	meshes = [obj for obj in objects if obj.type == "MESH"]
	armatures = [obj for obj in objects if obj.type == "ARMATURE"]
	total_verts = 0
	total_tris = 0
	total_bones = sum(len(arm.data.bones) for arm in armatures if arm.data)
	materials = set()
	images = set()
	warnings = []
	unapplied_scale_count = 0
	modifier_count = 0

	depsgraph = context.evaluated_depsgraph_get()
	for obj in meshes:
		if any(abs(s - 1.0) > 1e-3 for s in obj.scale):
			unapplied_scale_count += 1
		modifier_count += len(obj.modifiers)

		eval_obj = obj.evaluated_get(depsgraph)
		mesh = eval_obj.to_mesh()
		if mesh:
			total_verts += len(mesh.vertices)
			mesh.calc_loop_triangles()
			total_tris += len(mesh.loop_triangles)
			eval_obj.to_mesh_clear()

		for slot in obj.material_slots:
			mat = slot.material
			if not mat:
				continue
			materials.add(mat)
			if mat.use_nodes and mat.node_tree:
				for node in mat.node_tree.nodes:
					if node.type == "TEX_IMAGE" and node.image:
						images.add(node.image)

	oversized_textures = 0
	for img in images:
		w, h = img.size[0], img.size[1]
		if w > texture_threshold or h > texture_threshold:
			oversized_textures += 1

	if unapplied_scale_count > 0:
		warnings.append(f"{unapplied_scale_count} mesh(es) have unapplied scale (enable Apply Transforms).")
	if modifier_count > 0:
		warnings.append(f"{modifier_count} active modifier(s) detected (enable Apply Modifiers).")
	if oversized_textures > 0:
		warnings.append(f"{oversized_textures} texture(s) exceed {texture_threshold}px (downscaler available).")

	return {
		"objects": objects,
		"object_count": len(objects),
		"mesh_count": len(meshes),
		"armature_count": len(armatures),
		"bone_count": total_bones,
		"vert_count": total_verts,
		"tri_count": total_tris,
		"material_count": len(materials),
		"texture_count": len(images),
		"oversized_textures": oversized_textures,
		"warnings": warnings,
	}


def _image_to_base64_png(img, max_dim=0):
	"""Encodes a Blender Image into a `data:image/png;base64,...` URI (optionally downscaled)."""
	with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
		tmp_path = tmp.name

	work_img = img.copy()
	try:
		if max_dim > 0:
			w, h = work_img.size[0], work_img.size[1]
			longest = max(w, h)
			if longest > max_dim and longest > 0:
				ratio = max_dim / float(longest)
				work_img.scale(max(1, int(round(w * ratio))), max(1, int(round(h * ratio))))
		work_img.filepath_raw = tmp_path
		work_img.file_format = "PNG"
		work_img.save()
		with open(tmp_path, "rb") as fh:
			encoded = base64.b64encode(fh.read()).decode("ascii")
		return f"data:image/png;base64,{encoded}"
	finally:
		bpy.data.images.remove(work_img)
		if os.path.exists(tmp_path):
			os.remove(tmp_path)


def export_bbmodel(context, filepath, objects, apply_modifiers=True, center_to_floor=False, texture_max_dim=0):
	"""Exports selected Blender meshes & textures into a valid Blockbench `.bbmodel` JSON file."""
	model_name = os.path.splitext(os.path.basename(filepath))[0]
	depsgraph = context.evaluated_depsgraph_get()

	# Compute optional floor offset so the model rests cleanly on Y=0 in Blockbench
	z_offset = 0.0
	meshes = [obj for obj in objects if obj.type == "MESH"]
	if center_to_floor and meshes:
		min_z = min((obj.matrix_world @ Vector(corner)).z for obj in meshes for corner in obj.bound_box)
		z_offset = -min_z

	elements = []
	outliner = []
	textures_out = []
	seen_images = {}

	for obj in meshes:
		eval_obj = obj.evaluated_get(depsgraph) if apply_modifiers else obj
		mesh = eval_obj.to_mesh() if apply_modifiers else obj.data
		if not mesh:
			continue

		try:
			tex_index = None
			for slot in obj.material_slots:
				mat = slot.material
				if mat and mat.use_nodes and mat.node_tree:
					for node in mat.node_tree.nodes:
						if node.type == "TEX_IMAGE" and node.image:
							img = node.image
							if img.name not in seen_images:
								tex_id = len(textures_out)
								seen_images[img.name] = tex_id
								textures_out.append({
									"name": img.name,
									"id": str(tex_id),
									"width": int(img.size[0] or 16),
									"height": int(img.size[1] or 16),
									"source": _image_to_base64_png(img, max_dim=texture_max_dim),
								})
							tex_index = seen_images[img.name]
							break
				if tex_index is not None:
					break

			elem_uuid = str(uuid.uuid4())
			verts_dict = {}
			world_mat = obj.matrix_world

			# Convert Blender (X, Y, Z-up) -> Blockbench (X, Z-up as Y, -Y as Z) at 16 units = 1m
			for idx, v in enumerate(mesh.vertices):
				wco = world_mat @ v.co
				bx = round(wco.x * 16.0, 5)
				by = round((wco.z + z_offset) * 16.0, 5)
				bz = round(-wco.y * 16.0, 5)
				verts_dict[f"v{idx}"] = [bx, by, bz]

			faces_dict = {}
			uv_layer = mesh.uv_layers.active.data if mesh.uv_layers.active else None
			for p_idx, poly in enumerate(mesh.polygons):
				if len(poly.vertices) < 3 or len(poly.vertices) > 4:
					continue
				v_keys = [f"v{vi}" for vi in poly.vertices]
				uv_map = {}
				for loop_idx, vi in zip(poly.loop_indices, poly.vertices):
					if uv_layer:
						u, v_coord = uv_layer[loop_idx].uv
						uv_map[f"v{vi}"] = [round(u * 16.0, 4), round((1.0 - v_coord) * 16.0, 4)]
					else:
						uv_map[f"v{vi}"] = [0.0, 0.0]

				faces_dict[f"f{p_idx}"] = {
					"vertices": v_keys,
					"uv": uv_map,
					"texture": tex_index if tex_index is not None else 0,
				}

			elements.append({
				"name": obj.name,
				"type": "mesh",
				"uuid": elem_uuid,
				"origin": [0, 0, 0],
				"rotation": [0, 0, 0],
				"vertices": verts_dict,
				"faces": faces_dict,
			})
			outliner.append(elem_uuid)
		finally:
			if apply_modifiers:
				eval_obj.to_mesh_clear()

	bb_doc = {
		"meta": {
			"format_version": "4.10",
			"model_format": "free",
			"box_uv": False,
		},
		"name": model_name,
		"resolution": {"width": 16, "height": 16},
		"elements": elements,
		"outliner": outliner,
		"textures": textures_out,
	}
	with open(filepath, "w", encoding="utf-8") as fh:
		json.dump(bb_doc, fh, indent="\t")


def export_minecraft_json(context, filepath, objects, center_to_floor=False):
	"""Exports selected Blender meshes as axis-aligned Minecraft Java block/item JSON cubes."""
	meshes = [obj for obj in objects if obj.type == "MESH"]
	z_offset = 0.0
	if center_to_floor and meshes:
		min_z = min((obj.matrix_world @ Vector(corner)).z for obj in meshes for corner in obj.bound_box)
		z_offset = -min_z

	elements = []
	for obj in meshes:
		corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
		xs = [c.x * 16.0 for c in corners]
		ys = [(c.z + z_offset) * 16.0 for c in corners]
		zs = [-c.y * 16.0 for c in corners]
		elements.append({
			"name": obj.name,
			"from": [round(min(xs), 4), round(min(ys), 4), round(min(zs), 4)],
			"to": [round(max(xs), 4), round(max(ys), 4), round(max(zs), 4)],
			"faces": {
				face: {"uv": [0, 0, 16, 16], "texture": "#0"}
				for face in ("north", "east", "south", "west", "up", "down")
			},
		})

	mc_doc = {
		"credit": "Exported with Importawhere for Blender",
		"textures": {"0": "block/stone"},
		"elements": elements,
	}
	with open(filepath, "w", encoding="utf-8") as fh:
		json.dump(mc_doc, fh, indent="\t")


def export_scene(
	context,
	filepath,
	export_format,
	selected_only=True,
	engine_preset="DEFAULT",
	apply_modifiers=True,
	apply_transforms=False,
	triangulate=False,
	center_to_floor=False,
	texture_max_dim=0,
):
	"""Dispatches static export with presets and optional non-destructive preprocessing."""
	objects = list(context.selected_objects) if selected_only else list(context.scene.objects)
	if not objects:
		objects = list(context.scene.objects)

	if export_format == "BBMODEL":
		export_bbmodel(
			context,
			filepath,
			objects,
			apply_modifiers=apply_modifiers,
			center_to_floor=center_to_floor,
			texture_max_dim=texture_max_dim,
		)
		return

	if export_format == "MINECRAFT_JSON":
		export_minecraft_json(context, filepath, objects, center_to_floor=center_to_floor)
		return

	# Engine axis presets for FBX/OBJ
	use_yup = engine_preset in ("UNITY", "GODOT", "BLOCKBENCH")
	use_sel = selected_only and bool(context.selected_objects)

	if export_format in ("GLB", "GLTF"):
		bpy.ops.export_scene.gltf(
			filepath=filepath,
			export_format="GLB" if export_format == "GLB" else "GLTF_SEPARATE",
			use_selection=use_sel,
			export_apply=apply_modifiers,
			export_yup=use_yup or engine_preset == "DEFAULT",
		)
	elif export_format == "FBX":
		bpy.ops.export_scene.fbx(
			filepath=filepath,
			use_selection=use_sel,
			use_mesh_modifiers=apply_modifiers,
			bake_space_transform=apply_transforms,
			axis_forward="-Z" if use_yup else "-Y",
			axis_up="Y" if use_yup else "Z",
		)
	elif export_format == "OBJ":
		if hasattr(bpy.ops.wm, "obj_export"):
			bpy.ops.wm.obj_export(
				filepath=filepath,
				export_selected_objects=use_sel,
				apply_modifiers=apply_modifiers,
				export_triangulated_mesh=triangulate,
			)
		else:
			bpy.ops.export_scene.obj(
				filepath=filepath,
				use_selection=use_sel,
				use_mesh_modifiers=apply_modifiers,
				use_triangles=triangulate,
			)
	elif export_format == "STL":
		if hasattr(bpy.ops.wm, "stl_export"):
			bpy.ops.wm.stl_export(filepath=filepath, export_selected_objects=use_sel, apply_modifiers=apply_modifiers)
		else:
			bpy.ops.export_mesh.stl(filepath=filepath, use_selection=use_sel, use_mesh_modifiers=apply_modifiers)
	elif export_format == "PLY":
		if hasattr(bpy.ops.wm, "ply_export"):
			bpy.ops.wm.ply_export(filepath=filepath, export_selected_objects=use_sel, apply_modifiers=apply_modifiers)
		else:
			bpy.ops.export_mesh.ply(filepath=filepath, use_selection=use_sel, use_mesh_modifiers=apply_modifiers)
	elif export_format == "DAE":
		bpy.ops.wm.collada_export(filepath=filepath, selected=use_sel, apply_modifiers=apply_modifiers, triangulate=triangulate)
	elif export_format == "USDZ":
		bpy.ops.wm.usd_export(filepath=filepath, selected_objects_only=use_sel)
	else:
		raise ValueError(f"Unsupported export format: {export_format}")
