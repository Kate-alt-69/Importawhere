/**
 * Three.js -> Blockbench Converter (`src/converter/three_to_blockbench.ts`)
 *
 * Translates selected meshes, materials, downscaled textures, skeletal rigs,
 * and AnimationClips from a normalized Three.js scene into native Blockbench
 * `Group`, `Mesh`, `MeshFace`, `Texture`, and `Animation` objects—wrapped
 * cleanly in a single Undo/Redo transaction.
 */

import * as THREE from 'three';
import type { ParsedSceneResult } from '../loaders/loader_dispatcher';
import type { TextureResamplingMode } from '../settings';
import {
	getThreeTextureDimensions,
	processTextureCandidates,
	promptForOversizedTextures,
	type ProcessedTextureResult,
	type TextureCandidate,
} from '../ui/texture_prompt';
import {
	detectRigInScene,
	importRigAndAnimationsIntoBlockbench,
	type DetectedRigInfo,
} from './rig_and_animation';

export interface ConversionSettings {
	/** Scale multiplier converting source units to Blockbench units (16 = 1 meter) */
	scale: number;
	/** Set of Object3D UUIDs selected by the user in the scene-tree picker */
	selectedUuids: Set<string>;
	/** If true, flattens all selected meshes into one merged Blockbench Mesh */
	mergeIntoSingleMesh: boolean;
	/** Whether to import embedded base-color textures when available */
	importTextures: boolean;
	/** Whether to show the Smart Texture Downscaler prompt for oversized textures */
	textureDownscalePromptEnabled: boolean;
	/** Pixel threshold above which textures trigger the downscale prompt (default 1024) */
	textureMaxDimensionThreshold: number;
	/** Default HTML5 canvas resampling filter (Smooth bilinear vs Crisp nearest) */
	textureDefaultResampling: TextureResamplingMode;
	/** Whether to import detected skeletal rig bones */
	importRig: boolean;
	/** Whether to translate THREE.AnimationClip tracks into Blockbench Animations */
	importAnimations: boolean;
	/** Optional pre-computed rig detection snapshot from the import dialog */
	detectedRig?: DetectedRigInfo;
}

export interface ConversionStats {
	meshesCreated: number;
	verticesImported: number;
	facesImported: number;
	texturesCreated: number;
	bonesCreated: number;
	animationsCreated: number;
	keyframesCreated: number;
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
 * Collects unique Three.js textures referenced by the user-selected meshes so
 * they can be inspected and optionally downscaled before committing to Blockbench.
 */
function collectSelectedTextureCandidates(
	root: THREE.Object3D,
	selectedUuids: Set<string>
): TextureCandidate[] {
	const seen = new Map<string, TextureCandidate>();

	root.traverse((obj) => {
		if (!(obj as THREE.Mesh).isMesh || !selectedUuids.has(obj.uuid)) {
			return;
		}
		const mesh = obj as THREE.Mesh;
		if (!mesh.material) {
			return;
		}
		const threeTex = resolvePrimaryTexture(mesh.material);
		if (!threeTex || seen.has(threeTex.uuid)) {
			return;
		}
		const dims = getThreeTextureDimensions(threeTex);
		if (!dims) {
			return;
		}
		seen.set(threeTex.uuid, {
			uuid: threeTex.uuid,
			name: threeTex.name || `${mesh.name || 'imported'}_tex.png`,
			texture: threeTex,
			width: dims.width,
			height: dims.height,
		});
	});

	return Array.from(seen.values());
}

/**
 * Converts a single Three.js Mesh into a Blockbench Mesh element.
 * Deduplicates shared positions within a tight epsilon to keep Blockbench meshes lightweight.
 */
function convertSingleMesh(
	threeMesh: THREE.Mesh,
	scale: number,
	bbTexture: Texture | null,
	textureWidth: number,
	textureHeight: number,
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

	// Transform every vertex into world space and deduplicate coincident points
	for (let i = 0; i < posAttr.count; i++) {
		tempVec.fromBufferAttribute(posAttr, i).applyMatrix4(worldMatrix).multiplyScalar(scale);
		const hash = `${tempVec.x.toFixed(4)},${tempVec.y.toFixed(4)},${tempVec.z.toFixed(4)}`;

		let vKey = dedupMap.get(hash);
		if (!vKey) {
			const addedKeys = bbMesh.addVertices([tempVec.x, tempVec.y, tempVec.z]);
			vKey = addedKeys[0];
			dedupMap.set(hash, vKey);
			verticesToAdd.push([tempVec.x, tempVec.y, tempVec.z]);
		}
		vertexKeyByIndex[i] = vKey;
	}

	stats.verticesImported += verticesToAdd.length;

	// Build Blockbench MeshFace triangles and map UV coordinates using the final texture size
	const triIndexCount = indexAttr ? indexAttr.count : posAttr.count;
	const texWidth = textureWidth || bbTexture?.width || Project?.texture_width || 16;
	const texHeight = textureHeight || bbTexture?.height || Project?.texture_height || 16;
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
			texture: (bbTexture ? bbTexture.uuid : false) as unknown as Texture,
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
 * Imports the user-selected subset of a parsed Three.js scene into the active
 * Blockbench project (creating a Generic Model project if none is open).
 * Runs the Smart Texture Downscaler prompt before committing textures and
 * imports skeletal rigs + animations when requested.
 */
export async function importParsedSceneIntoBlockbench(
	parsed: ParsedSceneResult,
	settings: ConversionSettings
): Promise<ConversionStats> {
	// Ensure Blockbench has an open project that supports free-form Meshes
	if (!Project) {
		Formats.free.new();
	}

	// Inspect and optionally downscale textures before entering the Undo transaction
	let processedTextures = new Map<string, ProcessedTextureResult>();
	if (settings.importTextures) {
		const candidates = collectSelectedTextureCandidates(parsed.root, settings.selectedUuids);
		if (candidates.length > 0) {
			const decision = await promptForOversizedTextures(
				candidates,
				settings.textureMaxDimensionThreshold,
				settings.textureDefaultResampling,
				settings.textureDownscalePromptEnabled
			);
			processedTextures = processTextureCandidates(candidates, decision);
		}
	}

	const stats: ConversionStats = {
		meshesCreated: 0,
		verticesImported: 0,
		facesImported: 0,
		texturesCreated: 0,
		bonesCreated: 0,
		animationsCreated: 0,
		keyframesCreated: 0,
	};

	const createdElements: OutlinerElement[] = [];
	const createdGroups: Group[] = [];
	const createdTextures: Texture[] = [];
	const textureCache = new Map<string, { bbTexture: Texture; width: number; height: number }>();

	Undo.initEdit({
		elements: createdElements,
		groups: createdGroups,
		textures: createdTextures,
		collections: [],
		outliner: true,
	});

	const rootGroup = new Group({
		name: parsed.root.name || 'Importawhere_Import',
	}).init();
	rootGroup.addTo();
	createdGroups.push(rootGroup);

	// Import skeletal rig & animations when detected and approved
	if (settings.importRig) {
		const rigInfo = settings.detectedRig ?? detectRigInScene(parsed);
		if (rigInfo.hasRig) {
			const rigStats = importRigAndAnimationsIntoBlockbench(
				parsed,
				rigInfo,
				settings.scale,
				settings.importAnimations,
				rootGroup,
				createdGroups
			);
			stats.bonesCreated += rigStats.bonesCreated;
			stats.animationsCreated += rigStats.animationsCreated;
			stats.keyframesCreated += rigStats.keyframesCreated;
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
		let texWidth = Project?.texture_width || 16;
		let texHeight = Project?.texture_height || 16;

		if (settings.importTextures && mesh.material) {
			const threeTex = resolvePrimaryTexture(mesh.material);
			if (threeTex) {
				const cached = textureCache.get(threeTex.uuid);
				if (cached) {
					bbTexture = cached.bbTexture;
					texWidth = cached.width;
					texHeight = cached.height;
				} else {
					const processed = processedTextures.get(threeTex.uuid);
					if (processed) {
						bbTexture = new Texture({
							name: processed.name,
						}).fromDataURL(processed.dataUrl).add(false);
						texWidth = processed.width;
						texHeight = processed.height;
						textureCache.set(threeTex.uuid, {
							bbTexture,
							width: texWidth,
							height: texHeight,
						});
						createdTextures.push(bbTexture);
						stats.texturesCreated += 1;
					}
				}
			}
		}

		const createdMesh = convertSingleMesh(
			mesh,
			settings.scale,
			bbTexture,
			texWidth,
			texHeight,
			rootGroup,
			stats
		);
		if (createdMesh) {
			createdElements.push(createdMesh);
		}
	});

	Undo.finishEdit(`Importawhere: ${parsed.filename}`);
	Canvas.updateAll();

	return stats;
}
