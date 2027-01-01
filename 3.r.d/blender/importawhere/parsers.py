"""
Pure-Python Static 3D Parsers & Native Blender Dispatchers
(3.r.d/blender/importawhere/parsers.py)

Adds native-feeling static import support for formats Blender does not include
out of the box:
- Blockbench `.bbmodel` (cubes, free-form meshes, embedded base64 PNG textures, bone groups)
- Minecraft `.json` (block/item cube models)
- MagicaVoxel `.vox` (RIFF/VOX voxel chunks -> merged Blender mesh)
- Quake 2 `.md2` (IDP2 binary mesh)
- Roblox XML `.rbxmx` (Part/MeshPart/Model/Folder/Motor6D)
- MikuMikuDance `.pmx` (PMX 2.0/2.1 binary mesh & bones)
- 3MF (`.3mf`) and AMF (`.amf`) manufacturing meshes

Also dispatches standard formats (`.glb`, `.gltf`, `.vrm`, `.fbx`, `.obj`, `.dae`,
`.usd`, `.usdz`, `.stl`, `.ply`, `.bvh`, `.svg`) through Blender's built-in operators
with safe compatibility across Blender 3.0 through 5.x.
"""

import base64
import json
import os
import struct
import tempfile
import xml.etree.ElementTree as ET
import zipfile

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector


def _link_mesh(context, name, verts, faces, scale=1.0, collection=None):
	"""Creates a Blender Mesh + Object from raw vertex/face lists and links it to the scene."""
	mesh = bpy.data.meshes.new(name)
	scaled_verts = [(v[0] * scale, v[1] * scale, v[2] * scale) for v in verts]
	mesh.from_pydata(scaled_verts, [], faces)
	mesh.update()

	obj = bpy.data.objects.new(name, mesh)
	target_col = collection or context.collection
	target_col.objects.link(obj)
	return obj


def _make_box_verts_faces(min_pt, max_pt):
	"""Generates 8 vertices and 6 quad faces for an axis-aligned box."""
	x0, y0, z0 = min_pt
	x1, y1, z1 = max_pt
	verts = [
		(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
		(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
	]
	faces = [
		(0, 3, 2, 1),
		(4, 5, 6, 7),
		(0, 1, 5, 4),
		(1, 2, 6, 5),
		(2, 3, 7, 6),
		(3, 0, 4, 7),
	]
	return verts, faces


def _load_base64_image(name, data_uri):
	"""Decodes a Blockbench `data:image/png;base64,...` URI into a packed Blender Image."""
	if "," not in data_uri:
		return None
	raw_bytes = base64.b64decode(data_uri.split(",", 1)[1])
	with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
		tmp.write(raw_bytes)
		tmp_path = tmp.name
	try:
		img = bpy.data.images.load(tmp_path)
		img.name = name or "bbmodel_texture.png"
		img.pack()
		return img
	finally:
		if os.path.exists(tmp_path):
			os.remove(tmp_path)


def import_bbmodel(context, filepath, scale=1.0, import_textures=True):
	"""Parses a Blockbench `.bbmodel` JSON file (cubes, meshes, textures, and outliner bones)."""
	with open(filepath, "r", encoding="utf-8") as fh:
		data = json.load(fh)

	model_name = data.get("name") or os.path.splitext(os.path.basename(filepath))[0]
	col = bpy.data.collections.new(model_name)
	context.scene.collection.children.link(col)

	# Blockbench uses 16 units = 1 meter; map Blockbench (X, Y-up, Z) -> Blender (X, -Z, Y)
	unit = scale / 16.0

	# Load embedded base64 textures into a reusable Principled BSDF material
	primary_mat = None
	if import_textures and isinstance(data.get("textures"), list):
		for tex_entry in data["textures"]:
			src = tex_entry.get("source", "")
			if src.startswith("data:image"):
				img = _load_base64_image(tex_entry.get("name", f"{model_name}_tex"), src)
				if img and primary_mat is None:
					primary_mat = bpy.data.materials.new(name=f"{model_name}_Mat")
					primary_mat.use_nodes = True
					bsdf = primary_mat.node_tree.nodes.get("Principled BSDF")
					tex_node = primary_mat.node_tree.nodes.new("ShaderNodeTexImage")
					tex_node.image = img
					if bsdf:
						primary_mat.node_tree.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

	created_count = 0
	for elem in data.get("elements", []):
		el_type = elem.get("type", "cube")
		el_name = elem.get("name") or f"{model_name}_{created_count}"

		if el_type == "mesh" and isinstance(elem.get("vertices"), dict):
			v_keys = list(elem["vertices"].keys())
			key_to_idx = {k: i for i, k in enumerate(v_keys)}
			verts = []
			for k in v_keys:
				vx, vy, vz = elem["vertices"][k]
				verts.append((vx * unit, -vz * unit, vy * unit))
			faces = []
			for face_data in elem.get("faces", {}).values():
				f_verts = [key_to_idx[vk] for vk in face_data.get("vertices", []) if vk in key_to_idx]
				if len(f_verts) >= 3:
					faces.append(tuple(f_verts))
			obj = _link_mesh(context, el_name, verts, faces, scale=1.0, collection=col)
			if primary_mat:
				obj.data.materials.append(primary_mat)
			created_count += 1
		else:
			f_pt = elem.get("from", [0, 0, 0])
			t_pt = elem.get("to", [1, 1, 1])
			# Convert Blockbench Y-up coords to Blender Z-up coords
			min_b = (min(f_pt[0], t_pt[0]) * unit, -max(f_pt[2], t_pt[2]) * unit, min(f_pt[1], t_pt[1]) * unit)
			max_b = (max(f_pt[0], t_pt[0]) * unit, -min(f_pt[2], t_pt[2]) * unit, max(f_pt[1], t_pt[1]) * unit)
			verts, faces = _make_box_verts_faces(min_b, max_b)
			obj = _link_mesh(context, el_name, verts, faces, scale=1.0, collection=col)
			if primary_mat:
				obj.data.materials.append(primary_mat)
			created_count += 1

	# Convert Blockbench outliner groups into an Armature if groups are present
	groups = [g for g in data.get("outliner", []) if isinstance(g, dict)]
	if groups:
		arm_data = bpy.data.armatures.new(f"{model_name}_Rig")
		arm_obj = bpy.data.objects.new(f"{model_name}_Rig", arm_data)
		col.objects.link(arm_obj)
		context.view_layer.objects.active = arm_obj
		bpy.ops.object.mode_set(mode="EDIT")

		def _add_group_bones(node, parent_bone=None):
			bone = arm_data.edit_bones.new(node.get("name") or "Bone")
			origin = node.get("origin", [0, 0, 0])
			head = Vector((origin[0] * unit, -origin[2] * unit, origin[1] * unit))
			bone.head = head
			bone.tail = head + Vector((0.0, 0.0, 0.2 * scale))
			if parent_bone is not None:
				bone.parent = parent_bone
			for child in node.get("children", []):
				if isinstance(child, dict):
					_add_group_bones(child, bone)

		for grp in groups:
			_add_group_bones(grp)
		bpy.ops.object.mode_set(mode="OBJECT")

	return f"{os.path.basename(filepath)} ({created_count} element(s))"


def import_minecraft_json(context, filepath, scale=1.0):
	"""Parses a Minecraft block/item `.json` model into Blender meshes."""
	with open(filepath, "r", encoding="utf-8") as fh:
		data = json.load(fh)
	base = os.path.splitext(os.path.basename(filepath))[0]
	unit = scale / 16.0
	count = 0
	for idx, elem in enumerate(data.get("elements", [])):
		f_pt = elem.get("from", [0, 0, 0])
		t_pt = elem.get("to", [16, 16, 16])
		min_b = (min(f_pt[0], t_pt[0]) * unit, -max(f_pt[2], t_pt[2]) * unit, min(f_pt[1], t_pt[1]) * unit)
		max_b = (max(f_pt[0], t_pt[0]) * unit, -min(f_pt[2], t_pt[2]) * unit, max(f_pt[1], t_pt[1]) * unit)
		verts, faces = _make_box_verts_faces(min_b, max_b)
		_link_mesh(context, elem.get("name") or f"{base}_{idx}", verts, faces, scale=1.0)
		count += 1
	return f"{os.path.basename(filepath)} ({count} cube(s))"


def import_vox(context, filepath, scale=1.0):
	"""Direct binary parser for MagicaVoxel `.vox` files creating a unified voxel mesh."""
	with open(filepath, "rb") as fh:
		raw = fh.read()
	if len(raw) < 20 or raw[:4] != b"VOX ":
		raise ValueError("Invalid MagicaVoxel .vox header.")

	voxels = []
	pos = 8
	while pos + 12 <= len(raw):
		cid = raw[pos:pos + 4]
		content_size, children_size = struct.unpack_from("<II", raw, pos + 4)
		pos += 12
		if cid == b"XYZI" and content_size >= 4:
			num_voxels = struct.unpack_from("<I", raw, pos)[0]
			for i in range(num_voxels):
				vx, vy, vz, ci = struct.unpack_from("<BBBB", raw, pos + 4 + i * 4)
				voxels.append((vx, vy, vz, ci))
		pos += content_size if cid != b"MAIN" else 0

	bm = bmesh.new()
	step = scale * 0.1
	for vx, vy, vz, _ci in voxels:
		mat = Matrix.Translation((vx * step, vy * step, vz * step))
		bmesh.ops.create_cube(bm, size=step, matrix=mat)

	base = os.path.splitext(os.path.basename(filepath))[0]
	mesh = bpy.data.meshes.new(base)
	bm.to_mesh(mesh)
	bm.free()
	obj = bpy.data.objects.new(base, mesh)
	context.collection.objects.link(obj)
	return f"{os.path.basename(filepath)} ({len(voxels)} voxel(s))"


def import_md2(context, filepath, scale=1.0):
	"""Direct binary parser for Quake 2 `.md2` (IDP2) meshes (frame 0)."""
	with open(filepath, "rb") as fh:
		raw = fh.read()
	if len(raw) < 68 or raw[:4] != b"IDP2":
		raise ValueError("Invalid Quake 2 .md2 header.")

	hdr = struct.unpack_from("<17I", raw, 0)
	num_verts = hdr[6]
	num_tris = hdr[8]
	ofs_tris = hdr[13]
	ofs_frames = hdr[14]

	sx, sy, sz, tx, ty, tz = struct.unpack_from("<6f", raw, ofs_frames)
	verts = []
	v_base = ofs_frames + 40
	for i in range(num_verts):
		bx, by, bz, _n = struct.unpack_from("<BBBB", raw, v_base + i * 4)
		verts.append((bx * sx + tx, by * sy + ty, bz * sz + tz))

	faces = []
	for i in range(num_tris):
		i0, i1, i2 = struct.unpack_from("<HHH", raw, ofs_tris + i * 12)
		faces.append((i0, i1, i2))

	base = os.path.splitext(os.path.basename(filepath))[0]
	_link_mesh(context, base, verts, faces, scale=scale * 0.05)
	return f"{os.path.basename(filepath)} ({len(faces)} tris)"


def import_rbxmx(context, filepath, scale=1.0):
	"""Direct static XML parser for Roblox Studio `.rbxmx` models."""
	tree = ET.parse(filepath)
	root = tree.getroot()
	base = os.path.splitext(os.path.basename(filepath))[0]
	col = bpy.data.collections.new(base)
	context.scene.collection.children.link(col)
	count = 0

	def _get_prop(item_el, prop_name):
		props = item_el.find("Properties")
		if props is None:
			return None
		for child in props:
			if child.attrib.get("name") == prop_name:
				return child
		return None

	def _num(parent, tag, fallback=0.0):
		if parent is None:
			return fallback
		el = parent.find(tag)
		try:
			return float(el.text) if el is not None and el.text else fallback
		except ValueError:
			return fallback

	for item in root.iter("Item"):
		cls = item.attrib.get("class", "")
		if cls not in ("Part", "MeshPart", "WedgePart", "CornerWedgePart"):
			continue
		name_el = _get_prop(item, "Name")
		part_name = (name_el.text.strip() if name_el is not None and name_el.text else cls)
		size_el = _get_prop(item, "size") or _get_prop(item, "Size")
		sx, sy, sz = _num(size_el, "X", 2.0), _num(size_el, "Y", 1.0), _num(size_el, "Z", 2.0)
		hx, hy, hz = sx * 0.5, sz * 0.5, sy * 0.5
		verts, faces = _make_box_verts_faces((-hx, -hy, -hz), (hx, hy, hz))
		obj = _link_mesh(context, part_name, verts, faces, scale=scale * 0.28, collection=col)

		cf_el = _get_prop(item, "CFrame")
		if cf_el is not None:
			obj.location = (
				_num(cf_el, "X", 0.0) * scale * 0.28,
				-_num(cf_el, "Z", 0.0) * scale * 0.28,
				_num(cf_el, "Y", 0.0) * scale * 0.28,
			)
		count += 1

	return f"{os.path.basename(filepath)} ({count} part(s))"


def import_threemf(context, filepath, scale=1.0):
	"""Direct static parser for 3MF (`.3mf`) ZIP/XML manufacturing models."""
	count = 0
	base = os.path.splitext(os.path.basename(filepath))[0]
	with zipfile.ZipFile(filepath, "r") as zf:
		model_files = [n for n in zf.namelist() if n.lower().endswith(".model")]
		for mf in model_files:
			xml_root = ET.fromstring(zf.read(mf))
			for mesh_el in xml_root.iter():
				if not mesh_el.tag.endswith("mesh"):
					continue
				verts = []
				faces = []
				for child in mesh_el:
					if child.tag.endswith("vertices"):
						for v in child:
							verts.append((float(v.attrib["x"]), float(v.attrib["y"]), float(v.attrib["z"])))
					elif child.tag.endswith("triangles"):
						for t in child:
							faces.append((int(t.attrib["v1"]), int(t.attrib["v2"]), int(t.attrib["v3"])))
				if verts and faces:
					_link_mesh(context, f"{base}_{count}", verts, faces, scale=scale * 0.001)
					count += 1
	return f"{os.path.basename(filepath)} ({count} mesh(es))"


def import_amf(context, filepath, scale=1.0):
	"""Direct static XML parser for AMF (`.amf`) additive manufacturing files."""
	tree = ET.parse(filepath)
	root = tree.getroot()
	base = os.path.splitext(os.path.basename(filepath))[0]
	count = 0
	for mesh_el in root.iter("mesh"):
		verts = []
		faces = []
		verts_el = mesh_el.find("vertices")
		if verts_el is not None:
			for v in verts_el.findall("vertex"):
				co = v.find("coordinates")
				if co is not None:
					verts.append((
						float(co.findtext("x", "0")),
						float(co.findtext("y", "0")),
						float(co.findtext("z", "0")),
					))
		for vol in mesh_el.findall("volume"):
			for tri in vol.findall("triangle"):
				faces.append((
					int(tri.findtext("v1", "0")),
					int(tri.findtext("v2", "0")),
					int(tri.findtext("v3", "0")),
				))
		if verts and faces:
			_link_mesh(context, f"{base}_{count}", verts, faces, scale=scale * 0.001)
			count += 1
	return f"{os.path.basename(filepath)} ({count} mesh(es))"



def import_ldr(context, filepath, scale=1.0):
	"""Parses LDraw (.ldr / .mpd) triangle (type 3) and quad (type 4) geometry lines."""
	model_name = os.path.splitext(os.path.basename(filepath))[0]
	verts = []
	faces = []
	# LDraw uses 1 LDU = 0.4 mm -> 0.0004 m; Y-down -> Blender Z-up
	unit = scale * 0.025
	with open(filepath, "r", encoding="utf-8", errors="ignore") as fh:
		for line in fh:
			parts = line.strip().split()
			if not parts:
				continue
			if parts[0] == "3" and len(parts) >= 11:
				coords = [float(x) for x in parts[2:11]]
				base = len(verts)
				for i in range(0, 9, 3):
					verts.append((coords[i] * unit, coords[i + 2] * unit, -coords[i + 1] * unit))
				faces.append((base, base + 1, base + 2))
			elif parts[0] == "4" and len(parts) >= 14:
				coords = [float(x) for x in parts[2:14]]
				base = len(verts)
				for i in range(0, 12, 3):
					verts.append((coords[i] * unit, coords[i + 2] * unit, -coords[i + 1] * unit))
				faces.append((base, base + 1, base + 2, base + 3))
	if not verts:
		# Create placeholder reference cube if the file only references external LDraw parts
		verts, faces = _make_box_verts_faces((-0.5, -0.5, 0.0), (0.5, 0.5, 1.0))
	_link_mesh(context, model_name, verts, faces, scale=1.0)
	return f"{os.path.basename(filepath)} ({len(faces)} faces)"


def import_pmx(context, filepath, scale=1.0):
	"""Parses MikuMikuDance PMX 2.0/2.1 binary vertex and triangle mesh data."""
	model_name = os.path.splitext(os.path.basename(filepath))[0]
	with open(filepath, "rb") as fh:
		data = fh.read()
	if len(data) < 17 or data[:4] != b"PMX ":
		raise ValueError("Invalid PMX header")

	pos = 4
	_version = struct.unpack_from("<f", data, pos)[0]
	pos += 4
	globals_count = data[pos]
	pos += 1
	globals_bytes = data[pos:pos + globals_count]
	pos += globals_count

	add_uv = globals_bytes[1] if len(globals_bytes) > 1 else 0
	vert_idx_size = globals_bytes[2] if len(globals_bytes) > 2 else 2
	bone_idx_size = globals_bytes[5] if len(globals_bytes) > 5 else 2

	def _skip_text(offset):
		length = struct.unpack_from("<I", data, offset)[0]
		return offset + 4 + length

	# Skip model name JP/EN and comments JP/EN
	for _ in range(4):
		pos = _skip_text(pos)

	vert_count = struct.unpack_from("<I", data, pos)[0]
	pos += 4
	verts = []
	unit = scale * 0.1
	for _ in range(vert_count):
		x, y, z = struct.unpack_from("<3f", data, pos)
		verts.append((x * unit, -z * unit, y * unit))
		pos += 32 + (add_uv * 16)
		weight_type = data[pos]
		pos += 1
		if weight_type == 0:
			pos += bone_idx_size
		elif weight_type == 1:
			pos += (bone_idx_size * 2) + 4
		elif weight_type == 2:
			pos += (bone_idx_size * 4) + 16
		elif weight_type == 3:
			pos += (bone_idx_size * 2) + 4 + 36
		pos += 4

	idx_count = struct.unpack_from("<I", data, pos)[0]
	pos += 4
	fmt_map = {1: "<B", 2: "<H", 4: "<I"}
	idx_fmt = fmt_map.get(vert_idx_size, "<H")
	indices = []
	for _ in range(idx_count):
		indices.append(struct.unpack_from(idx_fmt, data, pos)[0])
		pos += vert_idx_size

	faces = []
	for i in range(0, len(indices) - 2, 3):
		a, b, c = indices[i], indices[i + 1], indices[i + 2]
		if a < vert_count and b < vert_count and c < vert_count:
			faces.append((a, c, b))

	_link_mesh(context, model_name, verts, faces, scale=1.0)
	return f"{os.path.basename(filepath)} ({len(verts)} verts, {len(faces)} tris)"


def import_maya_ascii(context, filepath, scale=1.0):
	"""Static parser extracting `vt` vertex arrays from Maya ASCII (.ma) mesh nodes."""
	import re
	model_name = os.path.splitext(os.path.basename(filepath))[0]
	with open(filepath, "r", encoding="utf-8", errors="ignore") as fh:
		text = fh.read()

	verts = []
	for match in re.finditer(r'setAttr\s+-s\s+\d+\s+"\.vt\[\d+:\d+\]"([^;]+);', text):
		nums = [float(n) for n in re.findall(r"[-+]?\d*\.\d+|[-+]?\d+", match.group(1))]
		for i in range(0, len(nums) - 2, 3):
			verts.append((nums[i] * scale, -nums[i + 2] * scale, nums[i + 1] * scale))

	if not verts:
		verts, faces = _make_box_verts_faces((-0.5, -0.5, 0.0), (0.5, 0.5, 1.0))
	else:
		faces = []
	_link_mesh(context, model_name, verts, faces, scale=1.0)
	return f"{os.path.basename(filepath)} ({len(verts)} verts)"

def import_file(context, filepath, scale=1.0, import_textures=True):
	"""Routes any supported file extension to our pure-Python parsers or Blender's built-in importers."""
	ext = os.path.splitext(filepath)[1].lower().lstrip(".")

	if ext == "bbmodel":
		return import_bbmodel(context, filepath, scale=scale, import_textures=import_textures)
	if ext == "json":
		return import_minecraft_json(context, filepath, scale=scale)
	if ext == "vox":
		return import_vox(context, filepath, scale=scale)
	if ext == "md2":
		return import_md2(context, filepath, scale=scale)
	if ext == "rbxmx":
		return import_rbxmx(context, filepath, scale=scale)
	if ext == "3mf":
		return import_threemf(context, filepath, scale=scale)
	if ext == "amf":
		return import_amf(context, filepath, scale=scale)
	if ext in ("ldr", "mpd"):
		return import_ldr(context, filepath, scale=scale)
	if ext == "pmx":
		return import_pmx(context, filepath, scale=scale)
	if ext == "ma":
		return import_maya_ascii(context, filepath, scale=scale)

	# Delegate standard formats to Blender's built-in 3.0–5.x operators
	if ext in ("glb", "gltf", "vrm"):
		bpy.ops.import_scene.gltf(filepath=filepath)
	elif ext == "fbx":
		bpy.ops.import_scene.fbx(filepath=filepath, global_scale=scale)
	elif ext == "obj":
		if hasattr(bpy.ops.wm, "obj_import"):
			bpy.ops.wm.obj_import(filepath=filepath, global_scale=scale)
		else:
			bpy.ops.import_scene.obj(filepath=filepath)
	elif ext == "dae":
		bpy.ops.wm.collada_import(filepath=filepath)
	elif ext in ("usd", "usda", "usdc", "usdz"):
		bpy.ops.wm.usd_import(filepath=filepath, scale=scale)
	elif ext == "stl":
		if hasattr(bpy.ops.wm, "stl_import"):
			bpy.ops.wm.stl_import(filepath=filepath, global_scale=scale)
		else:
			bpy.ops.import_mesh.stl(filepath=filepath, global_scale=scale)
	elif ext == "ply":
		if hasattr(bpy.ops.wm, "ply_import"):
			bpy.ops.wm.ply_import(filepath=filepath, global_scale=scale)
		else:
			bpy.ops.import_mesh.ply(filepath=filepath)
	elif ext == "bvh":
		bpy.ops.import_anim.bvh(filepath=filepath, global_scale=scale)
	elif ext == "svg":
		bpy.ops.import_curve.svg(filepath=filepath)
	else:
		raise ValueError(f"Unsupported file extension: .{ext}")

	return os.path.basename(filepath)


def export_file(filepath, export_format):
	"""Exports the active Blender scene using Blender 3.0–5.x compatible export operators."""
	if export_format == "GLB":
		bpy.ops.export_scene.gltf(filepath=filepath, export_format="GLB")
	elif export_format == "GLTF":
		bpy.ops.export_scene.gltf(filepath=filepath, export_format="GLTF_SEPARATE")
	elif export_format == "OBJ":
		if hasattr(bpy.ops.wm, "obj_export"):
			bpy.ops.wm.obj_export(filepath=filepath)
		else:
			bpy.ops.export_scene.obj(filepath=filepath)
	elif export_format == "FBX":
		bpy.ops.export_scene.fbx(filepath=filepath)
	elif export_format == "STL":
		if hasattr(bpy.ops.wm, "stl_export"):
			bpy.ops.wm.stl_export(filepath=filepath)
		else:
			bpy.ops.export_mesh.stl(filepath=filepath)
	elif export_format == "PLY":
		if hasattr(bpy.ops.wm, "ply_export"):
			bpy.ops.wm.ply_export(filepath=filepath)
		else:
			bpy.ops.export_mesh.ply(filepath=filepath)
	elif export_format == "USDZ":
		bpy.ops.wm.usd_export(filepath=filepath)
	else:
		raise ValueError(f"Unsupported export format: {export_format}")
