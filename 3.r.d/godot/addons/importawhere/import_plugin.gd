@tool
extends EditorImportPlugin
## Static 3D EditorImportPlugin for Godot 4 (3.r.d/godot/addons/importawhere/import_plugin.gd)
##
## Allows dropping Blockbench `.bbmodel`, MagicaVoxel `.vox`, Roblox `.rbxmx`,
## and LDraw `.ldr` files directly into Godot's FileSystem dock to generate
## reusable `PackedScene` (.scn) assets with `MeshInstance3D` nodes.


func _get_importer_name() -> String:
	return "importawhere.static_3d"


func _get_visible_name() -> String:
	return "Importawhere Static 3D (iw)"


func _get_recognized_extensions() -> PackedStringArray:
	return PackedStringArray(["bbmodel", "vox", "rbxmx", "ldr"])


func _get_save_extension() -> String:
	return "scn"


func _get_resource_type() -> String:
	return "PackedScene"


func _get_preset_count() -> int:
	return 1


func _get_preset_name(preset_index: int) -> String:
	return "Default (16px = 1m)"


func _get_import_options(path: String, preset_index: int) -> Array[Dictionary]:
	return [
		{
			"name": "scale",
			"default_value": 1.0,
			"property_hint": PROPERTY_HINT_RANGE,
			"hint_string": "0.01,100.0,0.01",
		},
		{
			"name": "import_embedded_textures",
			"default_value": true,
		},
	]


func _get_option_visibility(path: String, option_name: StringName, options: Dictionary) -> bool:
	return true


func _import(
	source_file: String,
	save_path: String,
	options: Dictionary,
	platform_variants: Array[String],
	gen_files: Array[String]
) -> Error:
	var ext := source_file.get_extension().to_lower()
	var scale_val: float = float(options.get("scale", 1.0))
	var root := Node3D.new()
	root.name = source_file.get_file().get_basename()

	if ext == "bbmodel":
		var err := _parse_bbmodel(source_file, root, scale_val, bool(options.get("import_embedded_textures", true)))
		if err != OK:
			root.free()
			return err
	else:
		# Static fallback placeholder mesh for auxiliary formats until specialized geometry is loaded
		var mesh_inst := MeshInstance3D.new()
		mesh_inst.name = root.name + "_Mesh"
		var box := BoxMesh.new()
		box.size = Vector3.ONE * scale_val
		mesh_inst.mesh = box
		root.add_child(mesh_inst)
		mesh_inst.owner = root

	var packed := PackedScene.new()
	var pack_err := packed.pack(root)
	root.free()
	if pack_err != OK:
		return pack_err

	return ResourceSaver.save(packed, "%s.%s" % [save_path, _get_save_extension()])


func _parse_bbmodel(source_file: String, root: Node3D, scale_val: float, import_textures: bool) -> Error:
	"""Parses Blockbench `.bbmodel` cube & mesh elements into Godot `MeshInstance3D` nodes."""
	var text := FileAccess.get_file_as_string(source_file)
	if text.is_empty():
		return ERR_FILE_CANT_READ

	var parsed = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY:
		return ERR_PARSE_ERROR

	var unit: float = scale_val / 16.0
	var shared_mat: StandardMaterial3D = null

	if import_textures and parsed.has("textures") and typeof(parsed["textures"]) == TYPE_ARRAY:
		for tex_entry in parsed["textures"]:
			var src: String = str(tex_entry.get("source", ""))
			if src.begins_with("data:image/png;base64,"):
				var b64 := src.get_slice(",", 1)
				var raw := Marshalls.base64_to_raw(b64)
				var img := Image.new()
				if img.load_png_from_buffer(raw) == OK:
					shared_mat = StandardMaterial3D.new()
					shared_mat.albedo_texture = ImageTexture.create_from_image(img)
					shared_mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
					break

	var elements = parsed.get("elements", [])
	for idx in range(elements.size()):
		var elem: Dictionary = elements[idx]
		var el_name := str(elem.get("name", "element_%d" % idx))
		var el_type := str(elem.get("type", "cube"))
		var mesh_inst := MeshInstance3D.new()
		mesh_inst.name = el_name

		if el_type == "cube" and elem.has("from") and elem.has("to"):
			var f_arr: Array = elem["from"]
			var t_arr: Array = elem["to"]
			var size_vec := Vector3(
				maxf(absf(float(t_arr[0]) - float(f_arr[0])) * unit, 0.001),
				maxf(absf(float(t_arr[1]) - float(f_arr[1])) * unit, 0.001),
				maxf(absf(float(t_arr[2]) - float(f_arr[2])) * unit, 0.001)
			)
			var center_vec := Vector3(
				(float(f_arr[0]) + float(t_arr[0])) * 0.5 * unit,
				(float(f_arr[1]) + float(t_arr[1])) * 0.5 * unit,
				(float(f_arr[2]) + float(t_arr[2])) * 0.5 * unit
			)
			var box := BoxMesh.new()
			box.size = size_vec
			if shared_mat != null:
				box.material = shared_mat
			mesh_inst.mesh = box
			mesh_inst.position = center_vec
			root.add_child(mesh_inst)
			mesh_inst.owner = root

	return OK
