"""
Installed-Software Headless Static Fallback Engine for Blender 3.0+
(3.r.d/blender/importawhere/native_hooks.py)

Provides one-shot static conversion for closed proprietary formats (.c4d, .hip,
.hiplc, .hipnc, .mb, .max) using 3D software already installed on the user's machine.

Core rules:
- Strictly static conversion (temp .glb/.fbx intermediate deleted after import).
- NEVER auto-installs third-party software.
- NEVER relies on PATH alone; scans standard OS install directories + user overrides.
"""

import glob
import os
import platform
import subprocess
import tempfile

import bpy

from .preferences import get_prefs

PROPRIETARY_EXTENSIONS = {
	"c4d": "c4d",
	"hip": "houdini",
	"hiplc": "houdini",
	"hipnc": "houdini",
	"mb": "maya",
	"max": "max",
}

MISSING_SOFTWARE_MESSAGE = "The software for this file doesn't exist on this computer."


def _candidate_patterns(software_key):
	"""Returns standard OS install glob patterns for a supported 3D application."""
	system = platform.system()
	if software_key == "c4d":
		if system == "Windows":
			return [r"C:\Program Files\Maxon Cinema 4D*\c4dpy.exe"]
		if system == "Darwin":
			return ["/Applications/Maxon Cinema 4D*/c4dpy"]
		return ["/opt/maxon/*/c4dpy"]

	if software_key == "houdini":
		if system == "Windows":
			return [r"C:\Program Files\Side Effects Software\Houdini*\bin\hython.exe"]
		if system == "Darwin":
			return ["/Applications/Houdini/Houdini*/Frameworks/Houdini.framework/Versions/Current/Resources/bin/hython"]
		return ["/opt/hfs*/bin/hython"]

	if software_key == "maya":
		if system == "Windows":
			return [r"C:\Program Files\Autodesk\Maya*\bin\mayapy.exe"]
		if system == "Darwin":
			return ["/Applications/Autodesk/maya*/Maya.app/Contents/bin/mayapy"]
		return ["/usr/autodesk/maya*/bin/mayapy"]

	if software_key == "max":
		if system == "Windows":
			return [r"C:\Program Files\Autodesk\3ds Max*\3dsmaxbatch.exe"]
		return []

	return []


def locate_software_executable(software_key, context=None):
	"""Resolves a user-configured override or scans standard OS install directories."""
	prefs = get_prefs(context)
	pref_map = {
		"c4d": "c4d_executable",
		"houdini": "houdini_executable",
		"maya": "maya_executable",
		"max": "max_executable",
	}
	if prefs and software_key in pref_map:
		override = getattr(prefs, pref_map[software_key], "").strip()
		if override and os.path.isfile(override):
			return override

	# Scan standard OS installation directories (newest version first)
	matches = []
	for pattern in _candidate_patterns(software_key):
		matches.extend(glob.glob(pattern))
	matches = [p for p in matches if os.path.isfile(p)]
	if matches:
		matches.sort(reverse=True)
		return matches[0]
	return None


def convert_and_import_proprietary(context, filepath, scale=1.0):
	"""Invokes an installed headless converter to export a static intermediate and imports it."""
	ext = os.path.splitext(filepath)[1].lower().lstrip(".")
	software_key = PROPRIETARY_EXTENSIONS.get(ext)
	if not software_key:
		raise ValueError(f"Not a proprietary native-hook extension: .{ext}")

	exe = locate_software_executable(software_key, context)
	if not exe:
		raise FileNotFoundError(MISSING_SOFTWARE_MESSAGE)

	with tempfile.TemporaryDirectory(prefix="importawhere_hook_") as tmpdir:
		out_fbx = os.path.join(tmpdir, "converted.fbx")
		script_path = os.path.join(tmpdir, "convert_script.py")

		if software_key == "c4d":
			script = (
				"import c4d\n"
				f"doc = c4d.documents.LoadDocument({filepath!r}, c4d.SCENEFILTER_OBJECTS | c4d.SCENEFILTER_MATERIALS)\n"
				"if doc:\n"
				f"\tc4d.documents.SaveDocument(doc, {out_fbx!r}, c4d.SAVEDOCUMENTFLAGS_DONTADDTORECENTLIST, c4d.FORMAT_FBX_EXPORT)\n"
			)
			cmd = [exe, script_path]
		elif software_key == "houdini":
			script = (
				"import hou\n"
				f"hou.hipFile.load({filepath!r}, suppress_save_prompt=True, ignore_load_warnings=True)\n"
				"rop = hou.node('/out').createNode('filmboxfbx')\n"
				f"rop.parm('sopoutput').set({out_fbx!r})\n"
				"rop.render()\n"
			)
			cmd = [exe, script_path]
		elif software_key == "maya":
			script = (
				"import maya.standalone; maya.standalone.initialize()\n"
				"import maya.cmds as cmds\n"
				"cmds.loadPlugin('fbxmaya', quiet=True)\n"
				f"cmds.file({filepath!r}, open=True, force=True)\n"
				f"cmds.file({out_fbx!r}, force=True, options='v=0;', type='FBX export', exportAll=True)\n"
			)
			cmd = [exe, script_path]
		else:
			# 3ds Max MaxScript batch export
			script_path = os.path.join(tmpdir, "convert_script.ms")
			script = (
				f'loadMaxFile @"{filepath}" quiet:true\n'
				f'exportFile @"{out_fbx}" #noPrompt using:FBXEXP\n'
			)
			cmd = [exe, script_path]

		with open(script_path, "w", encoding="utf-8") as fh:
			fh.write(script)

		proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
		if proc.returncode != 0 or not os.path.isfile(out_fbx):
			stderr_snip = (proc.stderr or proc.stdout or "").strip()[:300]
			raise RuntimeError(f"Native converter failed (code {proc.returncode}): {stderr_snip}")

		bpy.ops.import_scene.fbx(filepath=out_fbx, global_scale=scale)
		return f"{os.path.basename(filepath)} (via {os.path.basename(exe)})"
