/**
 * Three.js -> Blockbench Converter
 *
 * Translates selected meshes, materials, textures, and BVH skeletons from a
 * normalized Three.js scene into native Blockbench `Group`, `Mesh`, `MeshFace`,
 * and `Texture` objects—wrapped cleanly in a single Undo/Redo transaction.
 */

import * as THREE from 'three';
import type { ParsedSceneResult } from '../loaders/loader_dispatcher';

export interface ConversionSettings {
	/** Scale multiplier converting source units to Blockbench units (16 = 1 meter) */
	scale: number;
	/** Set of Object3D UUIDs selected by the user in the scene-tree picker */
	selectedUuids: Set<string>;
	/** If true, flattens all selected meshes into one merged Blockbench Mesh */
	mergeIntoSingleMesh: boolean;
	/** Whether to import embedded base-color textures when available */
	importTextures: boolean;
}

export interface ConversionStats {
	meshesCreated: number;
	verticesImported: number;
	facesImported: number;
	texturesCreated: number;
	bonesCreated: number;
}

/**
 * Extracts a Data URL from a Three.js Texture's underlying HTMLImageElement,
 * HTMLCanvasElement, or ImageBitmap so Blockbench can register it natively.
 */
function extractTextureDataUrl(tex: THREE.Texture): string | null {
	const img = tex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
	if (!img) {
		return null;
	}

	if (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
		return img.toDataURL('image/png');
	}

	const width = 'naturalWidth' in img ? img.naturalWidth : img.width;
	const height = 'naturalHeight' in img ? img.naturalHeight : img.height;
	if (!width || !height) {
		return null;
	}

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		return null;
	}
	ctx.drawImage(img as CanvasImageSource, 0, 0);
	return canvas.toDataURL('image/png');
}

/**
 * Pulls the primary diffuse/base-color Three.js texture from a material or material array.
 */
function resolvePrimaryTexture(material: THREE.Material | THREE.Material[]): THREE.Texture | null {
	const mat = Array.isArray(material) ? material[0] : material;
	if (!mat) {
		return null;
	}
	const map = (mat as THREE.MeshStandardMaterial).map;
	return map ?? null;
}

/**
 * Converts a single Three.js Mesh into a Blockbench Mesh element.
 * Deduplicates shared positions within a tight epsilon to keep Blockbench meshes lightweight.
 */
function convertSingleMesh(
	threeMesh: THREE.Mesh,
	scale: number,
	bbTexture: Texture | null,
	parentGroup: Group,
	stats: ConversionStats
): Mesh | null {
	const geometry = threeMesh.geometry;
	if (!geometry) {
		return null;
	}

	const posAttr = geometry.getAttribute('position');
	if (!posAttr || posAttr.count === 0) {
		return null;
	}

	const uvAttr = geometry.getAttribute('uv');
	const indexAttr = geometry.getIndex();
	const worldMatrix = threeMesh.matrixWorld;

	const bbMesh = new Mesh({
		name: threeMesh.name || 'Imported_Mesh',
		vertices: {},
	});

	const tempVec = new THREE.Vector3();
	const vertexKeyByIndex: string[] = new Array(posAttr.count);
	const dedupMap = new Map<string, string>();
	const verticesToAdd: Array<[number, number, number]> = [];
	const dedupOrderKeys: string[] = [];

	// Step 1: Transform every vertex into world space and deduplicate coincident points
	for (let i = 0; i < posAttr.count; i++) {
		tempVec.fromBufferAttribute(posAttr, i).applyMatrix4(worldMatrix).multiplyScalar(scale);
		const hash = `${tempVec.x.toFixed(4)},${tempVec.y.toFixed(4)},${tempVec.z.toFixed(4)}`;

		let vKey = dedupMap.get(hash);
		if (!vKey) {
			const addedKeys = bbMesh.addVertices([tempVec.x, tempVec.y, tempVec.z]);
			vKey = addedKeys[0];
			dedupMap.set(hash, vKey);
			verticesToAdd.push([tempVec.x, tempVec.y, tempVec.z]);
			dedupOrderKeys.push(vKey);
		}
		vertexKeyByIndex[i] = vKey;
	}

	stats.verticesImported += verticesToAdd.length;

	// Step 2: Build Blockbench MeshFace triangles and map UV coordinates
	const triIndexCount = indexAttr ? indexAttr.count : posAttr.count;
	const texWidth = bbTexture?.width || Project?.texture_width || 16;
	const texHeight = bbTexture?.height || Project?.texture_height || 16;
	const facesToAdd: MeshFace[] = [];

	for (let i = 0; i + 2 < triIndexCount; i += 3) {
		const i0 = indexAttr ? indexAttr.getX(i) : i;
		const i1 = indexAttr ? indexAttr.getX(i + 1) : i + 1;
		const i2 = indexAttr ? indexAttr.getX(i + 2) : i + 2;

		const k0 = vertexKeyByIndex[i0];
		const k1 = vertexKeyByIndex[i1];
		const k2 = vertexKeyByIndex[i2];

		// Skip degenerate zero-area triangles
		if (k0 === k1 || k1 === k2 || k2 === k0) {
			continue;
		}

		const uvRecord: Record<string, [number, number]> = {};
		if (uvAttr) {
			// Flip V coordinate: Three.js uses bottom-left origin, Blockbench uses top-left
			uvRecord[k0] = [uvAttr.getX(i0) * texWidth, (1 - uvAttr.getY(i0)) * texHeight];
			uvRecord[k1] = [uvAttr.getX(i1) * texWidth, (1 - uvAttr.getY(i1)) * texHeight];
			uvRecord[k2] = [uvAttr.getX(i2) * texWidth, (1 - uvAttr.getY(i2)) * texHeight];
		}

		const face = new MeshFace(bbMesh, {
			vertices: [k0, k1, k2],
			uv: uvRecord,
			texture: bbTexture ? bbTexture.uuid : false,
		});
		facesToAdd.push(face);
	}

	bbMesh.addFaces(...facesToAdd);
	bbMesh.init();
	bbMesh.addTo(parentGroup);

	stats.meshesCreated += 1;
	stats.facesImported += facesToAdd.length;
	return bbMesh;
}

/**
 * Recursively imports a BVH bone hierarchy as Blockbench Outliner Groups
 * so users can inspect or retarget motion-capture rigs.
 */
function importBoneHierarchy(
	bone: THREE.Bone,
	scale: number,
	parentGroup: Group,
	stats: ConversionStats
): void {
	const worldPos = new THREE.Vector3();
	bone.getWorldPosition(worldPos).multiplyScalar(scale);

	const boneGroup = new Group({
		name: bone.name || 'Bone',
		origin: [worldPos.x, worldPos.y, worldPos.z],
	}).init();
	boneGroup.addTo(parentGroup);
	stats.bonesCreated += 1;

	for (const child of bone.children) {
		if ((child as THREE.Bone).isBone) {
			importBoneHierarchy(child as THREE.Bone, scale, boneGroup, stats);
		}
	}
}

/**
 * Imports the user-selected subset of a parsed Three.js scene into the active
 * Blockbench project (creating a Generic Model project if none is open).
 */
export function importParsedSceneIntoBlockbench(
	parsed: ParsedSceneResult,
	settings: ConversionSettings
): ConversionStats {
	// Ensure Blockbench has an open project that supports free-form Meshes
	if (!Project) {
		Formats.free.new();
	}

	const stats: ConversionStats = {
		meshesCreated: 0,
		verticesImported: 0,
		facesImported: 0,
		texturesCreated: 0,
		bonesCreated: 0,
	};

	const createdElements: OutlinerElement[] = [];
	const createdGroups: Group[] = [];
	const createdTextures: Texture[] = [];
	const textureCache = new Map<string, Texture>();

	Undo.initEdit({
		elements: createdElements,
		groups: createdGroups,
		textures: createdTextures,
		outliner: true,
	});

	const rootGroup = new Group({
		name: parsed.root.name || 'Importawhere_Import',
	}).init();
	rootGroup.addTo();
	createdGroups.push(rootGroup);

	// Import BVH skeleton if present and selected
	if (parsed.skeleton && parsed.skeleton.bones.length > 0) {
		const rootBone = parsed.skeleton.bones[0];
		if (settings.selectedUuids.has(rootBone.uuid)) {
			importBoneHierarchy(rootBone, settings.scale, rootGroup, stats);
		}
	}

	// Traverse scene and convert only the meshes selected by the user
	parsed.root.traverse((obj) => {
		if (!(obj as THREE.Mesh).isMesh) {
			return;
		}
		if (!settings.selectedUuids.has(obj.uuid)) {
			return;
		}

		const mesh = obj as THREE.Mesh;
		let bbTexture: Texture | null = null;

		if (settings.importTextures && mesh.material) {
			const threeTex = resolvePrimaryTexture(mesh.material);
			if (threeTex) {
				bbTexture = textureCache.get(threeTex.uuid) ?? null;
				if (!bbTexture) {
					const dataUrl = extractTextureDataUrl(threeTex);
					if (dataUrl) {
						bbTexture = new Texture({
							name: threeTex.name || `${mesh.name || 'imported'}_tex.png`,
						}).fromDataURL(dataUrl).add(false);
						textureCache.set(threeTex.uuid, bbTexture);
						createdTextures.push(bbTexture);
						stats.texturesCreated += 1;
					}
				}
			}
		}

		const createdMesh = convertSingleMesh(mesh, settings.scale, bbTexture, rootGroup, stats);
		if (createdMesh) {
			createdElements.push(createdMesh);
		}
	});

	Undo.finishEdit(`Importawhere: ${parsed.filename}`);
	Canvas.updateAll();

	return stats;
}
