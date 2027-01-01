/**
 * Three.js Loader Dispatcher (`src/loaders/loader_dispatcher.ts`)
 *
 * Normalizes 18+ distinct Three.js addon loaders—each with different return shapes
 * (Group, Scene, BufferGeometry, VOX chunks, BVH skeleton, SVG paths)—into a single
 * clean `ParsedSceneResult` containing a root `THREE.Group` and optional animation clips.
 * When an Expansion Card is installed, automatically attaches Draco/Meshopt decoders
 * onto `GLTFLoader` via `applyCardGltfEnhancers`.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { USDZLoader } from 'three/addons/loaders/USDZLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import { LWOLoader } from 'three/addons/loaders/LWOLoader.js';
import { VRMLLoader } from 'three/addons/loaders/VRMLLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { AMFLoader } from 'three/addons/loaders/AMFLoader.js';
import { VOXLoader, VOXMesh, type Chunk as VoxChunk } from 'three/addons/loaders/VOXLoader.js';
import { LDrawLoader } from 'three/addons/loaders/LDrawLoader.js';
import { MD2Loader } from 'three/addons/loaders/MD2Loader.js';
import { KMZLoader } from 'three/addons/loaders/KMZLoader.js';
import { BVHLoader } from 'three/addons/loaders/BVHLoader.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';

import type { FormatDescriptor } from '../formats';
import { applyCardGltfEnhancers } from '../expansion/card_loader';

/** Metadata summary for a single selectable node discovered in a parsed 3D file */
export interface InspectableNode {
	id: string;
	name: string;
	type: 'mesh' | 'group' | 'skeleton';
	depth: number;
	triangleCount: number;
	object: THREE.Object3D;
}

/** Normalized output from any Three.js loader or Expansion Card static parser */
export interface ParsedSceneResult {
	filename: string;
	format: FormatDescriptor;
	root: THREE.Group;
	animations: THREE.AnimationClip[];
	skeleton?: THREE.Skeleton;
	nodes: InspectableNode[];
}

export interface ParseOptions {
	/** Extrusion thickness used when importing 2D SVG vector shapes */
	svgExtrudeDepth?: number;
}

/**
 * Safely converts Node Buffer / Uint8Array / ArrayBuffer / string into a strict ArrayBuffer.
 */
export function toArrayBuffer(raw: string | ArrayBuffer | ArrayBufferView): ArrayBuffer {
	if (raw instanceof ArrayBuffer) {
		return raw;
	}
	if (ArrayBuffer.isView(raw)) {
		const copy = new Uint8Array(raw.byteLength);
		copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
		return copy.buffer;
	}
	const encoded = new TextEncoder().encode(raw);
	const copy = new Uint8Array(encoded.byteLength);
	copy.set(encoded);
	return copy.buffer;
}

/**
 * Safely decodes binary or string input into UTF-8 text for ASCII-based loaders.
 */
export function toUtf8Text(raw: string | ArrayBuffer | ArrayBufferView): string {
	if (typeof raw === 'string') {
		return raw;
	}
	return new TextDecoder('utf-8').decode(toArrayBuffer(raw));
}

/**
 * Wraps a raw BufferGeometry (from STL, PLY, or MD2) into a standard Mesh + Group.
 */
function wrapGeometryAsGroup(geometry: THREE.BufferGeometry, name: string): THREE.Group {
	geometry.computeVertexNormals();
	const hasVertexColors = Boolean(geometry.getAttribute('color'));
	const material = new THREE.MeshStandardMaterial({
		vertexColors: hasVertexColors,
		color: hasVertexColors ? 0xffffff : 0xcccccc,
	});
	const mesh = new THREE.Mesh(geometry, material);
	mesh.name = name;
	const group = new THREE.Group();
	group.name = name;
	group.add(mesh);
	return group;
}

/**
 * Extrudes parsed SVG shapes into 3D meshes so 2D logos/icons can be brought into Blockbench.
 */
function buildGroupFromSvg(svgText: string, baseName: string, depth: number): THREE.Group {
	const loader = new SVGLoader();
	const svgData = loader.parse(svgText);
	const root = new THREE.Group();
	root.name = baseName;

	// Flip Y because SVG coordinates increase downward while 3D Y increases upward
	root.scale.set(1, -1, 1);

	svgData.paths.forEach((shapePath, pathIdx) => {
		const fillColor = shapePath.userData?.style?.fill;
		if (fillColor === 'none') {
			return;
		}
		const shapes = SVGLoader.createShapes(shapePath);
		const material = new THREE.MeshStandardMaterial({
			color: shapePath.color ?? new THREE.Color(0xffffff),
			side: THREE.DoubleSide,
		});

		shapes.forEach((shape, shapeIdx) => {
			const geometry = new THREE.ExtrudeGeometry(shape, {
				depth,
				bevelEnabled: false,
				curveSegments: 8,
			});
			const mesh = new THREE.Mesh(geometry, material);
			mesh.name = `${baseName}_path_${pathIdx}_${shapeIdx}`;
			root.add(mesh);
		});
	});

	return root;
}

/**
 * Computes triangle count for a single Three.js Mesh geometry.
 */
function countMeshTriangles(mesh: THREE.Mesh): number {
	const geom = mesh.geometry;
	if (!geom) {
		return 0;
	}
	if (geom.index) {
		return Math.floor(geom.index.count / 3);
	}
	const pos = geom.getAttribute('position');
	return pos ? Math.floor(pos.count / 3) : 0;
}

/**
 * Walks a normalized Three.js scene tree and builds a flat, indented list of
 * inspectable nodes for the Selective Scene-Tree Picker UI.
 */
export function collectInspectableNodes(root: THREE.Object3D): InspectableNode[] {
	const nodes: InspectableNode[] = [];
	let counter = 0;

	function walk(obj: THREE.Object3D, depth: number): void {
		if ((obj as THREE.Mesh).isMesh) {
			const mesh = obj as THREE.Mesh;
			nodes.push({
				id: `node_${counter++}`,
				name: mesh.name || `Mesh_${counter}`,
				type: 'mesh',
				depth,
				triangleCount: countMeshTriangles(mesh),
				object: mesh,
			});
		} else if ((obj as THREE.Bone).isBone && depth === 1) {
			nodes.push({
				id: `node_${counter++}`,
				name: obj.name || `Skeleton_${counter}`,
				type: 'skeleton',
				depth,
				triangleCount: 0,
				object: obj,
			});
		} else if (depth > 0 && obj.children.length > 0) {
			nodes.push({
				id: `node_${counter++}`,
				name: obj.name || `Group_${counter}`,
				type: 'group',
				depth,
				triangleCount: 0,
				object: obj,
			});
		}

		for (const child of obj.children) {
			walk(child, depth + 1);
		}
	}

	walk(root, 0);
	return nodes;
}

/**
 * Main entry point: parses raw file data using the appropriate Three.js loader
 * and returns a unified `ParsedSceneResult`.
 */
export async function parseWithThreeLoader(
	filename: string,
	format: FormatDescriptor,
	rawContent: string | ArrayBuffer | ArrayBufferView,
	options: ParseOptions = {}
): Promise<ParsedSceneResult> {
	const baseName = filename.replace(/\.[^.]+$/, '');
	const root = new THREE.Group();
	root.name = baseName;

	let animations: THREE.AnimationClip[] = [];
	let skeleton: THREE.Skeleton | undefined;

	switch (format.loaderKey) {
		case 'gltf': {
			const loader = new GLTFLoader();
			// Attach Draco / Meshopt decoders when the Expansion Card is installed
			applyCardGltfEnhancers(loader);
			const data = format.readType === 'buffer'
				? toArrayBuffer(rawContent)
				: toUtf8Text(rawContent);
			const gltf = await loader.parseAsync(data, '');
			root.add(gltf.scene);
			animations = gltf.animations ?? [];
			break;
		}

		case 'fbx': {
			const loader = new FBXLoader();
			const fbxGroup = loader.parse(toArrayBuffer(rawContent), '');
			root.add(fbxGroup);
			animations = fbxGroup.animations ?? [];
			break;
		}

		case 'obj': {
			const loader = new OBJLoader();
			const objGroup = loader.parse(toUtf8Text(rawContent));
			root.add(objGroup);
			break;
		}

		case 'collada': {
			const loader = new ColladaLoader();
			const collada = loader.parse(toUtf8Text(rawContent), '');
			root.add(collada.scene);
			animations = collada.scene.animations ?? [];
			break;
		}

		case 'usd': {
			// Three.js r175 ships USDZLoader; Promise.resolve supports both sync and async builds
			const loader = new USDZLoader();
			const usdGroup = await Promise.resolve(loader.parse(toArrayBuffer(rawContent)));
			root.add(usdGroup);
			break;
		}

		case 'tds': {
			const loader = new TDSLoader();
			const tdsGroup = loader.parse(toArrayBuffer(rawContent), '');
			root.add(tdsGroup);
			break;
		}

		case 'lwo': {
			const loader = new LWOLoader();
			const lwoResult = loader.parse(toArrayBuffer(rawContent), '', baseName);
			for (const mesh of lwoResult.meshes) {
				root.add(mesh);
			}
			break;
		}

		case 'vrml': {
			const loader = new VRMLLoader();
			const vrmlScene = loader.parse(toUtf8Text(rawContent), '');
			root.add(vrmlScene);
			break;
		}

		case 'three_json': {
			const loader = new THREE.ObjectLoader();
			const parsedJson = JSON.parse(toUtf8Text(rawContent));
			const obj = loader.parse(parsedJson);
			root.add(obj);
			break;
		}

		case 'stl': {
			const loader = new STLLoader();
			const geometry = loader.parse(toArrayBuffer(rawContent));
			root.add(wrapGeometryAsGroup(geometry, baseName));
			break;
		}

		case 'ply': {
			const loader = new PLYLoader();
			const geometry = loader.parse(toArrayBuffer(rawContent));
			root.add(wrapGeometryAsGroup(geometry, baseName));
			break;
		}

		case 'threemf': {
			const loader = new ThreeMFLoader();
			const mfGroup = loader.parse(toArrayBuffer(rawContent));
			root.add(mfGroup);
			break;
		}

		case 'amf': {
			const loader = new AMFLoader();
			const amfGroup = loader.parse(toArrayBuffer(rawContent));
			root.add(amfGroup);
			break;
		}

		case 'vox': {
			const loader = new VOXLoader();
			const chunks = loader.parse(toArrayBuffer(rawContent)) as VoxChunk[];
			chunks.forEach((chunk, index) => {
				const voxMesh = new VOXMesh(chunk);
				voxMesh.name = `${baseName}_voxel_${index}`;
				root.add(voxMesh);
			});
			break;
		}

		case 'ldraw': {
			const loader = new LDrawLoader();
			const ldrawGroup = await new Promise<THREE.Group>((resolve, reject) => {
				loader.parse(toUtf8Text(rawContent), '', resolve, reject);
			});
			root.add(ldrawGroup);
			break;
		}

		case 'md2': {
			const loader = new MD2Loader();
			const geometry = loader.parse(toArrayBuffer(rawContent));
			root.add(wrapGeometryAsGroup(geometry, baseName));
			break;
		}

		case 'kmz': {
			const loader = new KMZLoader();
			const kmzResult = loader.parse(toArrayBuffer(rawContent));
			root.add(kmzResult.scene);
			break;
		}

		case 'bvh': {
			const loader = new BVHLoader();
			const bvhResult = loader.parse(toUtf8Text(rawContent));
			skeleton = bvhResult.skeleton;
			if (bvhResult.skeleton.bones.length > 0) {
				root.add(bvhResult.skeleton.bones[0]);
			}
			if (bvhResult.clip) {
				animations = [bvhResult.clip];
			}
			break;
		}

		case 'svg': {
			const depth = options.svgExtrudeDepth ?? 2;
			const svgGroup = buildGroupFromSvg(toUtf8Text(rawContent), baseName, depth);
			root.add(svgGroup);
			break;
		}

		default:
			throw new Error(`Unsupported loader key: ${format.loaderKey}`);
	}

	// Ensure all world matrices are current before geometry extraction
	root.updateMatrixWorld(true);

	return {
		filename,
		format,
		root,
		animations,
		skeleton,
		nodes: collectInspectableNodes(root),
	};
}
