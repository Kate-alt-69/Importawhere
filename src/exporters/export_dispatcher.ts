/**
 * Three.js Export Dispatcher (`src/exporters/export_dispatcher.ts`)
 *
 * Converts the active Blockbench project's visible Cubes and Meshes into a
 * clean Three.js `THREE.Group` (with standard materials so every exporter works
 * reliably) and exports via GLTFExporter, USDZExporter, OBJExporter, STLExporter,
 * PLYExporter, or Three.js JSON.
 */

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { PLYExporter } from 'three/addons/exporters/PLYExporter.js';

import type { ExportFormatOption } from '../formats';

/**
 * Extracts a safe MeshStandardMaterial from a Blockbench element's internal Three.js
 * material so exporters like USDZExporter/GLTFExporter never choke on custom shaders.
 */
function buildStandardMaterialFromElement(
	sourceMaterial: THREE.Material | THREE.Material[] | undefined
): THREE.MeshStandardMaterial {
	const mat = Array.isArray(sourceMaterial) ? sourceMaterial[0] : sourceMaterial;
	const standard = new THREE.MeshStandardMaterial({
		color: 0xffffff,
		roughness: 0.85,
		metalness: 0.0,
	});

	if (mat && 'map' in mat && (mat as THREE.MeshLambertMaterial).map) {
		standard.map = (mat as THREE.MeshLambertMaterial).map;
	}
	if (mat && 'color' in mat && (mat as THREE.MeshLambertMaterial).color) {
		standard.color.copy((mat as THREE.MeshLambertMaterial).color);
	}
	return standard;
}

/**
 * Snapshots all visible Blockbench Cube and Mesh elements into a self-contained
 * `THREE.Group` scaled from Blockbench units (default 16 = 1 meter) to standard meters.
 */
function buildExportGroupFromProject(scaleDivisor: number): THREE.Group {
	const exportGroup = new THREE.Group();
	exportGroup.name = Project?.name || 'Importawhere_Export';

	const safeDivisor = scaleDivisor > 0 ? scaleDivisor : 16;
	const scaleFactor = 1 / safeDivisor;
	const scaleMatrix = new THREE.Matrix4().makeScale(scaleFactor, scaleFactor, scaleFactor);

	const elements = (Outliner?.elements ?? []) as Array<OutlinerElement & { mesh?: THREE.Mesh }>;
	for (const el of elements) {
		if (el.visibility === false || !el.mesh || !el.mesh.geometry) {
			continue;
		}

		el.mesh.updateWorldMatrix(true, false);
		const clonedGeo = el.mesh.geometry.clone();
		clonedGeo.applyMatrix4(el.mesh.matrixWorld);
		clonedGeo.applyMatrix4(scaleMatrix);
		clonedGeo.computeVertexNormals();

		const exportMesh = new THREE.Mesh(
			clonedGeo,
			buildStandardMaterialFromElement(el.mesh.material)
		);
		exportMesh.name = el.name || 'Element';
		exportGroup.add(exportMesh);
	}

	exportGroup.updateMatrixWorld(true);
	return exportGroup;
}

/**
 * Exports the active Blockbench project using the chosen Importawhere export option.
 */
export async function exportProjectWithOption(
	option: ExportFormatOption,
	exportScale: number
): Promise<void> {
	if (!Project) {
		Blockbench.showQuickMessage('Importawhere: Open a project before exporting', 2500);
		return;
	}

	const exportGroup = buildExportGroupFromProject(exportScale);
	if (exportGroup.children.length === 0) {
		Blockbench.showQuickMessage('Importawhere: No visible meshes or cubes to export', 2500);
		return;
	}

	const modelName = (Project.name || 'model').replace(/[^a-zA-Z0-9._-]/g, '_');
	let payload: string | Uint8Array | ArrayBuffer;

	switch (option.exporterKey) {
		case 'glb': {
			const exporter = new GLTFExporter();
			const result = await exporter.parseAsync(exportGroup, { binary: true });
			payload = result as ArrayBuffer;
			break;
		}

		case 'gltf': {
			const exporter = new GLTFExporter();
			const result = await exporter.parseAsync(exportGroup, { binary: false });
			payload = JSON.stringify(result, null, '\t');
			break;
		}

		case 'usdz': {
			const exporter = new USDZExporter();
			payload = await exporter.parseAsync(exportGroup);
			break;
		}

		case 'obj': {
			const exporter = new OBJExporter();
			payload = exporter.parse(exportGroup);
			break;
		}

		case 'stl_binary': {
			const exporter = new STLExporter();
			const dataView = exporter.parse(exportGroup, { binary: true }) as DataView;
			payload = new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
			break;
		}

		case 'stl_ascii': {
			const exporter = new STLExporter();
			payload = exporter.parse(exportGroup, { binary: false }) as string;
			break;
		}

		case 'ply_binary':
		case 'ply_ascii': {
			const exporter = new PLYExporter();
			const binary = option.exporterKey === 'ply_binary';
			payload = await new Promise<string | ArrayBuffer>((resolve, reject) => {
				const result = exporter.parse(
					exportGroup,
					(res) => resolve(res),
					{ binary }
				);
				if (result !== null && result !== undefined) {
					resolve(result);
				} else if (!exporter) {
					reject(new Error('PLYExporter failed to initialize'));
				}
			});
			break;
		}

		case 'three_json': {
			payload = JSON.stringify(exportGroup.toJSON(), null, '\t');
			break;
		}

		default:
			throw new Error(`Unsupported exporter key: ${option.exporterKey}`);
	}

	// Clean up cloned export geometries to keep memory usage low
	exportGroup.traverse((obj) => {
		if ((obj as THREE.Mesh).isMesh) {
			(obj as THREE.Mesh).geometry.dispose();
		}
	});

	Blockbench.export({
		resource_id: `importawhere_${option.id}`,
		type: option.label,
		extensions: [option.extension],
		name: modelName,
		content: payload as unknown as string,
		savetype: (option.isBinary ? 'binary' : 'text') as unknown as WriteType,
	});
}
