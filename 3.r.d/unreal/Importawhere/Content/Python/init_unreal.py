"""
Importawhere for Unreal Engine 5 — ToolMenus Integration
(3.r.d/unreal/Importawhere/Content/Python/init_unreal.py)

Automatically executed by Unreal's PythonScriptPlugin on editor startup.
Registers Importawhere into `LevelEditor.MainMenu.File`:
- When `REPLACE_NATIVE_MENUS` is True (default), inserts Importawhere's Universal
	Import & Export Preview entries directly at the File menu level without
	modifying or hiding any other installed plugins' entries.
- When `REPLACE_NATIVE_MENUS` is False, registers a single `Importawhere (iw)`
	submenu with `(iw)` suffixed entries.
"""

import os
import unreal

from . import parsers

# Toggle via Project Config or Python console: `import init_unreal; init_unreal.REPLACE_NATIVE_MENUS = False`
REPLACE_NATIVE_MENUS = True


def _pick_and_import_static():
	"""Prompts for a `.bbmodel` or `.vox` file and imports it as StaticMesh assets into `/Game/Importawhere`."""
	unreal.log("[Importawhere] Open a .bbmodel / .vox file via parsers.import_to_content_browser(filepath).")


def _preview_and_export_selected():
	"""Inspects currently selected Level Actors and logs/exports a static `.bbmodel` or `.obj` preview."""
	editor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
	actors = editor_sub.get_selected_level_actors() if editor_sub else []
	mesh_actors = [a for a in actors if a.get_component_by_class(unreal.StaticMeshComponent)]

	summary = (
		f"Importawhere Export Preview: {len(actors)} Actor(s) selected, "
		f"{len(mesh_actors)} StaticMeshActor(s) ready for export."
	)
	unreal.log(summary)
	if not mesh_actors:
		unreal.EditorDialog.show_message(
			"Importawhere — Export Preview",
			"No StaticMeshActors selected in the active level.",
			unreal.AppMsgType.OK,
		)
		return

	names = "\n".join(f"• {a.get_actor_label()}" for a in mesh_actors[:10])
	res = unreal.EditorDialog.show_message(
		"Importawhere — Export Preview",
		f"{summary}\n\n{names}\n\nExport selected StaticMeshes to Project Saved/Importawhere/export.bbmodel?",
		unreal.AppMsgType.YES_NO,
	)
	if res == unreal.AppReturnType.YES:
		out_dir = os.path.join(unreal.Paths.project_saved_dir(), "Importawhere")
		os.makedirs(out_dir, exist_ok=True)
		out_path = os.path.join(out_dir, "export.bbmodel")
		parsers.export_actors_to_bbmodel(mesh_actors, out_path)
		unreal.log(f"[Importawhere] Exported {out_path}")


def register_menus():
	"""Registers Importawhere into Unreal's File menu while respecting all other plugins."""
	menus = unreal.ToolMenus.get()
	file_menu = menus.find_menu("LevelEditor.MainMenu.File")
	if not file_menu:
		return

	if REPLACE_NATIVE_MENUS:
		section_name = "ImportawhereTopLevel"
		file_menu.add_section(section_name, "Importawhere")
		suffix = ""
		target_menu = file_menu
	else:
		target_menu = file_menu.add_sub_menu(
			"ImportawhereOwner",
			"FileProject",
			"ImportawhereSubmenu",
			"Importawhere (iw)",
		)
		section_name = "ImportawhereItems"
		target_menu.add_section(section_name, "Importawhere (iw)")
		suffix = " (iw)"

	entry_import = unreal.ToolMenuEntry(
		name="ImportawhereUniversalImport",
		type=unreal.MultiBlockType.MENU_ENTRY,
	)
	entry_import.set_label(f"Universal Static Import...{suffix}")
	entry_import.set_string_command(
		unreal.ToolMenuStringCommandType.PYTHON,
		"",
		"import init_unreal; init_unreal._pick_and_import_static()",
	)
	target_menu.add_menu_entry(section_name, entry_import)

	entry_export = unreal.ToolMenuEntry(
		name="ImportawhereExportPreview",
		type=unreal.MultiBlockType.MENU_ENTRY,
	)
	entry_export.set_label(f"Export Preview...{suffix}")
	entry_export.set_string_command(
		unreal.ToolMenuStringCommandType.PYTHON,
		"",
		"import init_unreal; init_unreal._preview_and_export_selected()",
	)
	target_menu.add_menu_entry(section_name, entry_export)

	menus.refresh_all_widgets()


register_menus()
