// Importawhere Export Preview Window for Unity (3.r.d/unity/com.importawhere.unity/Editor/ImportawhereExportPreviewWindow.cs)
//
// Adds `Tools/Importawhere (iw)/Export Preview...` (Ctrl+Shift+E) and a Hierarchy
// right-click shortcut `GameObject/Export with Importawhere (iw)`.
// Inspects `Selection.gameObjects` with live mesh, vertex, triangle, and SkinnedMesh
// bone counts before exporting cleanly to `.bbmodel`, `.obj`, or Minecraft `.json`.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using UnityEditor;
using UnityEngine;

namespace Importawhere.Unity
{
	public class ImportawhereExportPreviewWindow : EditorWindow
	{
		private enum ExportFormat
		{
			BlockbenchBbmodel,
			WavefrontObj,
			MinecraftJson,
		}

		private ExportFormat _format = ExportFormat.BlockbenchBbmodel;
		private bool _snapToFloor = false;
		private Vector2 _scroll;

		[MenuItem("Tools/Importawhere (iw)/Export Preview... %#e")]
		[MenuItem("GameObject/Export with Importawhere (iw)", false, 49)]
		public static void ShowWindow()
		{
			var win = GetWindow<ImportawhereExportPreviewWindow>("Importawhere (iw) Export");
			win.minSize = new Vector2(420, 360);
			win.Show();
		}

		private void OnSelectionChange()
		{
			Repaint();
		}

		private void OnGUI()
		{
			GameObject[] selected = Selection.gameObjects;
			List<MeshFilter> meshFilters = new List<MeshFilter>();
			List<SkinnedMeshRenderer> skinnedMeshes = new List<SkinnedMeshRenderer>();

			int totalVerts = 0;
			int totalTris = 0;
			int totalBones = 0;

			foreach (GameObject go in selected)
			{
				foreach (MeshFilter mf in go.GetComponentsInChildren<MeshFilter>(true))
				{
					if (mf.sharedMesh == null) continue;
					meshFilters.Add(mf);
					totalVerts += mf.sharedMesh.vertexCount;
					totalTris += mf.sharedMesh.triangles.Length / 3;
				}
				foreach (SkinnedMeshRenderer smr in go.GetComponentsInChildren<SkinnedMeshRenderer>(true))
				{
					if (smr.sharedMesh == null) continue;
					skinnedMeshes.Add(smr);
					totalVerts += smr.sharedMesh.vertexCount;
					totalTris += smr.sharedMesh.triangles.Length / 3;
					totalBones += smr.bones != null ? smr.bones.Length : 0;
				}
			}

			EditorGUILayout.LabelField("Export Preview (Selection)", EditorStyles.boldLabel);
			EditorGUILayout.HelpBox(
				$"Objects: {selected.Length} | Meshes: {meshFilters.Count + skinnedMeshes.Count}\n" +
				$"Vertices: {totalVerts:N0} | Triangles: {totalTris:N0} | Bones: {totalBones}",
				MessageType.Info
			);

			_scroll = EditorGUILayout.BeginScrollView(_scroll, GUILayout.Height(110));
			foreach (MeshFilter mf in meshFilters)
			{
				EditorGUILayout.LabelField($"• {mf.name} (MeshFilter — {mf.sharedMesh.vertexCount} verts)");
			}
			foreach (SkinnedMeshRenderer smr in skinnedMeshes)
			{
				EditorGUILayout.LabelField($"• {smr.name} (SkinnedMesh — {smr.sharedMesh.vertexCount} verts)");
			}
			EditorGUILayout.EndScrollView();

			EditorGUILayout.Space(8);
			EditorGUILayout.LabelField("Export Settings", EditorStyles.boldLabel);
			_format = (ExportFormat)EditorGUILayout.EnumPopup("Target Format", _format);
			_snapToFloor = EditorGUILayout.Toggle("Snap Bottom to Floor (Y = 0)", _snapToFloor);

			EditorGUILayout.Space(10);
			using (new EditorGUI.DisabledScope(meshFilters.Count + skinnedMeshes.Count == 0))
			{
				if (GUILayout.Button("Export Selected...", GUILayout.Height(32)))
				{
					RunExport(meshFilters);
				}
			}
		}

		private void RunExport(List<MeshFilter> meshFilters)
		{
			string ext = _format == ExportFormat.BlockbenchBbmodel
				? "bbmodel"
				: (_format == ExportFormat.WavefrontObj ? "obj" : "json");
			string defaultName = Selection.activeGameObject != null ? Selection.activeGameObject.name : "importawhere_export";
			string path = EditorUtility.SaveFilePanel("Export with Importawhere (iw)", "", defaultName, ext);
			if (string.IsNullOrEmpty(path))
			{
				return;
			}

			if (_format == ExportFormat.WavefrontObj)
			{
				ExportObj(path, meshFilters);
			}
			else if (_format == ExportFormat.BlockbenchBbmodel)
			{
				ExportBbmodel(path, meshFilters);
			}
			else
			{
				ExportMinecraftJson(path, meshFilters);
			}

			Debug.Log($"[Importawhere] Exported {Path.GetFileName(path)} ({meshFilters.Count} mesh(es)).");
		}

		private void ExportObj(string path, List<MeshFilter> meshFilters)
		{
			StringBuilder sb = new StringBuilder();
			sb.AppendLine("# Exported with Importawhere for Unity");
			int vOffset = 1;
			CultureInfo inv = CultureInfo.InvariantCulture;

			foreach (MeshFilter mf in meshFilters)
			{
				Mesh mesh = mf.sharedMesh;
				sb.AppendLine($"o {mf.name}");
				Transform tr = mf.transform;
				foreach (Vector3 v in mesh.vertices)
				{
					Vector3 w = tr.TransformPoint(v);
					sb.AppendLine(string.Format(inv, "v {0:F5} {1:F5} {2:F5}", w.x, w.y, w.z));
				}
				int[] tris = mesh.triangles;
				for (int i = 0; i < tris.Length - 2; i += 3)
				{
					sb.AppendLine($"f {vOffset + tris[i]} {vOffset + tris[i + 1]} {vOffset + tris[i + 2]}");
				}
				vOffset += mesh.vertexCount;
			}

			File.WriteAllText(path, sb.ToString(), Encoding.UTF8);
		}

		private void ExportBbmodel(string path, List<MeshFilter> meshFilters)
		{
			CultureInfo inv = CultureInfo.InvariantCulture;
			StringBuilder sb = new StringBuilder();
			sb.AppendLine("{");
			sb.AppendLine("\t\"meta\": { \"format_version\": \"4.10\", \"model_format\": \"free\", \"box_uv\": false },");
			sb.AppendLine($"\t\"name\": \"{Path.GetFileNameWithoutExtension(path)}\",");
			sb.AppendLine("\t\"resolution\": { \"width\": 16, \"height\": 16 },");
			sb.AppendLine("\t\"elements\": [");

			List<string> uuids = new List<string>();
			for (int m = 0; m < meshFilters.Count; m++)
			{
				MeshFilter mf = meshFilters[m];
				Mesh mesh = mf.sharedMesh;
				string id = Guid.NewGuid().ToString();
				uuids.Add(id);

				sb.AppendLine("\t\t{");
				sb.AppendLine($"\t\t\t\"name\": \"{mf.name}\", \"type\": \"mesh\", \"uuid\": \"{id}\",");
				sb.AppendLine("\t\t\t\"origin\": [0, 0, 0], \"rotation\": [0, 0, 0],");
				sb.Append("\t\t\t\"vertices\": {");
				Vector3[] verts = mesh.vertices;
				for (int i = 0; i < verts.Length; i++)
				{
					Vector3 w = mf.transform.TransformPoint(verts[i]) * 16f;
					string comma = i < verts.Length - 1 ? ", " : "";
					sb.Append(string.Format(inv, "\"v{0}\": [{1:F4}, {2:F4}, {3:F4}]{4}", i, w.x, w.y, w.z, comma));
				}
				sb.AppendLine("},");
				sb.Append("\t\t\t\"faces\": {");
				int[] tris = mesh.triangles;
				for (int i = 0; i < tris.Length - 2; i += 3)
				{
					string comma = i + 3 < tris.Length - 2 ? ", " : "";
					sb.Append($"\"f{i / 3}\": {{\"vertices\": [\"v{tris[i]}\", \"v{tris[i + 1]}\", \"v{tris[i + 2]}\"], \"uv\": {{}}, \"texture\": 0}}{comma}");
				}
				sb.AppendLine("}");
				sb.AppendLine(m < meshFilters.Count - 1 ? "\t\t}," : "\t\t}");
			}

			sb.AppendLine("\t],");
			sb.Append("\t\"outliner\": [");
			for (int i = 0; i < uuids.Count; i++)
			{
				sb.Append($"\"{uuids[i]}\"{(i < uuids.Count - 1 ? ", " : "")}");
			}
			sb.AppendLine("],");
			sb.AppendLine("\t\"textures\": []");
			sb.AppendLine("}");
			File.WriteAllText(path, sb.ToString(), Encoding.UTF8);
		}

		private void ExportMinecraftJson(string path, List<MeshFilter> meshFilters)
		{
			CultureInfo inv = CultureInfo.InvariantCulture;
			StringBuilder sb = new StringBuilder();
			sb.AppendLine("{");
			sb.AppendLine("\t\"credit\": \"Exported with Importawhere for Unity\",");
			sb.AppendLine("\t\"textures\": { \"0\": \"block/stone\" },");
			sb.AppendLine("\t\"elements\": [");
			for (int i = 0; i < meshFilters.Count; i++)
			{
				Bounds b = meshFilters[i].sharedMesh.bounds;
				Vector3 min = meshFilters[i].transform.TransformPoint(b.min) * 16f;
				Vector3 max = meshFilters[i].transform.TransformPoint(b.max) * 16f;
				string comma = i < meshFilters.Count - 1 ? "," : "";
				sb.AppendLine(string.Format(
					inv,
					"\t\t{{ \"name\": \"{0}\", \"from\": [{1:F3}, {2:F3}, {3:F3}], \"to\": [{4:F3}, {5:F3}, {6:F3}] }}{7}",
					meshFilters[i].name, min.x, min.y, min.z, max.x, max.y, max.z, comma
				));
			}
			sb.AppendLine("\t]");
			sb.AppendLine("}");
			File.WriteAllText(path, sb.ToString(), Encoding.UTF8);
		}
	}
}
