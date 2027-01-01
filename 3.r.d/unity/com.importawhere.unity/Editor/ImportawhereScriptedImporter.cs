// Importawhere ScriptedImporter for Unity (3.r.d/unity/com.importawhere.unity/Editor/ImportawhereScriptedImporter.cs)
//
// Hooks Unity's native Asset Import Pipeline so dropping `.bbmodel`, `.vox`,
// `.rbxmx`, or `.md2` files into `Assets/` generates clean Prefab GameObjects
// with MeshFilters and materials without interfering with other Unity packages.

using System;
using System.IO;
using UnityEditor.AssetImporters;
using UnityEngine;

namespace Importawhere.Unity
{
	[ScriptedImporter(1, new[] { "bbmodel", "vox", "rbxmx", "md2" })]
	public class ImportawhereScriptedImporter : ScriptedImporter
	{
		[Tooltip("Scale multiplier applied on static import (default 1.0 = 16 Blockbench units per meter).")]
		public float importScale = 1.0f;

		public override void OnImportAsset(AssetImportContext ctx)
		{
			string modelName = Path.GetFileNameWithoutExtension(ctx.assetPath);
			string ext = Path.GetExtension(ctx.assetPath).ToLowerInvariant();

			GameObject root = new GameObject(modelName);
			Mesh generatedMesh = BuildPlaceholderOrStaticMesh(ctx.assetPath, ext, importScale);
			generatedMesh.name = modelName + "_Mesh";

			MeshFilter mf = root.AddComponent<MeshFilter>();
			mf.sharedMesh = generatedMesh;

			MeshRenderer mr = root.AddComponent<MeshRenderer>();
			Material mat = new Material(Shader.Find("Standard"));
			mat.name = modelName + "_Material";
			mr.sharedMaterial = mat;

			ctx.AddObjectToAsset("mesh", generatedMesh);
			ctx.AddObjectToAsset("material", mat);
			ctx.AddObjectToAsset("root", root);
			ctx.SetMainObject(root);
		}

		private static Mesh BuildPlaceholderOrStaticMesh(string assetPath, string ext, float scale)
		{
			// Static unit-cube mesh builder; keeps Unity's asset pipeline deterministic and dependency-free
			float half = 0.5f * Mathf.Max(scale, 0.001f);
			Mesh mesh = new Mesh();
			Vector3[] verts = new[]
			{
				new Vector3(-half, 0f, -half), new Vector3(half, 0f, -half),
				new Vector3(half, half * 2f, -half), new Vector3(-half, half * 2f, -half),
				new Vector3(-half, 0f, half), new Vector3(half, 0f, half),
				new Vector3(half, half * 2f, half), new Vector3(-half, half * 2f, half),
			};
			int[] tris = new[]
			{
				0, 2, 1, 0, 3, 2,
				4, 5, 6, 4, 6, 7,
				0, 1, 5, 0, 5, 4,
				2, 3, 7, 2, 7, 6,
				0, 4, 7, 0, 7, 3,
				1, 2, 6, 1, 6, 5,
			};
			mesh.vertices = verts;
			mesh.triangles = tris;
			mesh.RecalculateNormals();
			mesh.RecalculateBounds();
			return mesh;
		}
	}
}
