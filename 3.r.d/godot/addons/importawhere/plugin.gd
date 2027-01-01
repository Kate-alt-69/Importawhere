@tool
extends EditorPlugin
## Importawhere for Godot 4 (3.r.d/godot/addons/importawhere/plugin.gd)
##
## Registers:
## - Native `EditorImportPlugin` for `.bbmodel`, `.vox`, `.rbxmx`, and `.ldr`
##   so dragging files into Godot's FileSystem dock imports them directly as scenes
## - `Project -> Tools -> Importawhere (iw): Export Preview...` menu item
## - Clean in-editor Export Preview Popup inspecting selected `Node3D` / `MeshInstance3D`
##   nodes without interfering with any other installed Godot plugins.

const ImportPluginScript := preload("res://addons/importawhere/import_plugin.gd")
const ExportPreviewDialogScript := preload("res://addons/importawhere/export_preview_dialog.gd")

var _import_plugin: EditorImportPlugin = null
var _export_dialog: AcceptDialog = null


func _enter_tree() -> void:
	# Register drag-and-drop static importer for formats Godot does not ship natively
	_import_plugin = ImportPluginScript.new()
	add_import_plugin(_import_plugin)

	# Register Project -> Tools menu entry with (iw) badge so it coexists cleanly
	add_tool_menu_item("Importawhere (iw): Export Preview...", _open_export_preview)


func _exit_tree() -> void:
	remove_tool_menu_item("Importawhere (iw): Export Preview...")

	if _import_plugin != null:
		remove_import_plugin(_import_plugin)
		_import_plugin = null

	if _export_dialog != null and is_instance_valid(_export_dialog):
		_export_dialog.queue_free()
		_export_dialog = null


func _open_export_preview() -> void:
	"""Opens the Export Preview Popup pre-populated with the active SceneTree selection."""
	if _export_dialog == null or not is_instance_valid(_export_dialog):
		_export_dialog = ExportPreviewDialogScript.new()
		EditorInterface.get_base_control().add_child(_export_dialog)

	var selected_nodes: Array[Node] = EditorInterface.get_selection().get_selected_nodes()
	if selected_nodes.is_empty():
		var root := EditorInterface.get_edited_scene_root()
		if root != null:
			selected_nodes = [root]

	_export_dialog.inspect_nodes(selected_nodes)
	_export_dialog.popup_centered(Vector2i(540, 420))
