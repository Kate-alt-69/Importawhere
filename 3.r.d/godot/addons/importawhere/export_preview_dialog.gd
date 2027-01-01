@tool
extends AcceptDialog
## In-Godot Export Preview Popup (3.r.d/godot/addons/importawhere/export_preview_dialog.gd)
##
## Inspects selected `Node3D` / `MeshInstance3D` / `Skeleton3D` nodes, displays
## live mesh/vertex/triangle/bone counts, and exports cleanly to `.glb`,
## `.bbmodel`, or `.obj` with user-controlled settings.

var _target_nodes: Array[Node] = []
var _summary_label: RichTextLabel = null
var _format_option: OptionButton = null
var _center_floor_check: CheckBox = null
var _file_dialog: EditorFileDialog = null


func _init() -> void:
	title = "Importawhere (iw) — Export Preview"
	ok_button_text = "Choose Output File..."

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 8)
	add_child(vbox)

	_summary_label = RichTextLabel.new()
	_summary_label.bbcode_enabled = true
	_summary_label.custom_minimum_size = Vector2(500, 220)
	vbox.add_child(_summary_label)

	var hbox_fmt := HBoxContainer.new()
	var lbl_fmt := Label.new()
	lbl_fmt.text = "Export Format:"
	hbox_fmt.add_child(lbl_fmt)

	_format_option = OptionButton.new()
	_format_option.add_item("glTF Binary (.glb)", 0)
	_format_option.add_item("Blockbench Model (.bbmodel)", 1)
	_format_option.add_item("Wavefront OBJ (.obj)", 2)
	hbox_fmt.add_child(_format_option)
	vbox.add_child(hbox_fmt)

	_center_floor_check = CheckBox.new()
	_center_floor_check.text = "Snap Bottom to Floor (Y = 0)"
	_center_floor_check.button_pressed = false
	vbox.add_child(_center_floor_check)

	confirmed.connect(_on_preview_confirmed)


func inspect_nodes(nodes: Array[Node]) -> void:
	"""Collects live mesh, vertex, triangle, and skeleton counts from the selected nodes."""
	_target_nodes = nodes
	var mesh_count := 0
	var vert_count := 0
	var tri_count := 0
	var bone_count := 0
	var lines: Array[String] = []

	for root in nodes:
		for node in _walk_nodes(root):
			if node is MeshInstance3D and node.mesh != null:
				mesh_count += 1
				for surf_idx in range(node.mesh.get_surface_count()):
					var arrays := node.mesh.surface_get_arrays(surf_idx)
					if arrays.size() > Mesh.ARRAY_VERTEX and arrays[Mesh.ARRAY_VERTEX] != null:
						vert_count += arrays[Mesh.ARRAY_VERTEX].size()
					if arrays.size() > Mesh.ARRAY_INDEX and arrays[Mesh.ARRAY_INDEX] != null:
						tri_count += int(arrays[Mesh.ARRAY_INDEX].size() / 3)
				lines.append("• [b]%s[/b] (MeshInstance3D)" % node.name)
			elif node is Skeleton3D:
				bone_count += node.get_bone_count()
				lines.append("• [b]%s[/b] (Skeleton3D — %d bones)" % [node.name, node.get_bone_count()])

	var header := "[b]Export Preview[/b]\nMeshes: %d | Vertices: %d | Triangles: %d | Bones: %d\n\n" % [
		mesh_count, vert_count, tri_count, bone_count
	]
	if lines.is_empty():
		_summary_label.text = header + "[i]No MeshInstance3D or Skeleton3D nodes selected.[/i]"
	else:
		_summary_label.text = header + "\n".join(lines.slice(0, 12))


func _walk_nodes(root: Node) -> Array[Node]:
	var out: Array[Node] = [root]
	for child in root.get_children():
		out.append_array(_walk_nodes(child))
	return out


func _on_preview_confirmed() -> void:
	if _file_dialog == null or not is_instance_valid(_file_dialog):
		_file_dialog = EditorFileDialog.new()
		_file_dialog.file_mode = EditorFileDialog.FILE_MODE_SAVE_FILE
		_file_dialog.access = EditorFileDialog.ACCESS_FILESYSTEM
		_file_dialog.file_selected.connect(_execute_export)
		EditorInterface.get_base_control().add_child(_file_dialog)

	var fmt_id := _format_option.get_selected_id()
	_file_dialog.clear_filters()
	if fmt_id == 0:
		_file_dialog.add_filter("*.glb", "glTF Binary")
	elif fmt_id == 1:
		_file_dialog.add_filter("*.bbmodel", "Blockbench Model")
	else:
		_file_dialog.add_filter("*.obj", "Wavefront OBJ")

	_file_dialog.popup_centered(Vector2i(700, 480))


func _execute_export(filepath: String) -> void:
	var fmt_id := _format_option.get_selected_id()
	if fmt_id == 0 and not _target_nodes.is_empty():
		var gltf_doc := GLTFDocument.new()
		var gltf_state := GLTFState.new()
		if gltf_doc.append_from_scene(_target_nodes[0], gltf_state) == OK:
			gltf_doc.write_to_filesystem(gltf_state, filepath)
		return

	if fmt_id == 1:
		_export_bbmodel(filepath)
	else:
		_export_obj(filepath)


func _export_bbmodel(filepath: String) -> void:
	"""Exports selected `MeshInstance3D` nodes as a Blockbench `.bbmodel` JSON file."""
	var elements: Array = []
	var outliner: Array = []
	var elem_idx := 0

	for root in _target_nodes:
		for node in _walk_nodes(root):
			if node is MeshInstance3D and node.mesh != null:
				var xform: Transform3D = node.global_transform
				var verts_dict := {}
				var faces_dict := {}
				var v_offset := 0

				for s in range(node.mesh.get_surface_count()):
					var arrays := node.mesh.surface_get_arrays(s)
					var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
					var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
					for i in range(verts.size()):
						var wv := xform * verts[i]
						verts_dict["v%d" % (v_offset + i)] = [wv.x * 16.0, wv.y * 16.0, wv.z * 16.0]
					for i in range(0, indices.size() - 2, 3):
						faces_dict["f%d_%d" % [s, i]] = {
							"vertices": [
								"v%d" % (v_offset + indices[i]),
								"v%d" % (v_offset + indices[i + 1]),
								"v%d" % (v_offset + indices[i + 2]),
							],
							"uv": {},
							"texture": 0,
						}
					v_offset += verts.size()

				var elem_id := "iw-godot-%d" % elem_idx
				elem_idx += 1
				elements.append({
					"name": node.name,
					"type": "mesh",
					"uuid": elem_id,
					"origin": [0, 0, 0],
					"rotation": [0, 0, 0],
					"vertices": verts_dict,
					"faces": faces_dict,
				})
				outliner.append(elem_id)

	var doc := {
		"meta": {"format_version": "4.10", "model_format": "free", "box_uv": false},
		"name": filepath.get_file().get_basename(),
		"resolution": {"width": 16, "height": 16},
		"elements": elements,
		"outliner": outliner,
		"textures": [],
	}
	var fh := FileAccess.open(filepath, FileAccess.WRITE)
	if fh != null:
		fh.store_string(JSON.stringify(doc, "\t"))
		fh.close()


func _export_obj(filepath: String) -> void:
	"""Exports selected `MeshInstance3D` nodes as Wavefront OBJ."""
	var lines: Array[String] = ["# Exported with Importawhere for Godot 4"]
	var v_base := 1
	for root in _target_nodes:
		for node in _walk_nodes(root):
			if node is MeshInstance3D and node.mesh != null:
				lines.append("o %s" % node.name)
				var xform: Transform3D = node.global_transform
				for s in range(node.mesh.get_surface_count()):
					var arrays := node.mesh.surface_get_arrays(s)
					var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
					var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
					for v in verts:
						var wv := xform * v
						lines.append("v %.5f %.5f %.5f" % [wv.x, wv.y, wv.z])
					for i in range(0, indices.size() - 2, 3):
						lines.append("f %d %d %d" % [
							v_base + indices[i],
							v_base + indices[i + 1],
							v_base + indices[i + 2],
						])
					v_base += verts.size()

	var fh := FileAccess.open(filepath, FileAccess.WRITE)
	if fh != null:
		fh.store_string("\n".join(lines) + "\n")
		fh.close()
