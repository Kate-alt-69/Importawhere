/**
 * Direct Static Parsers for Extra Open/Documented Project Formats
 * (`expansion/src/extra_formats.ts`)
 *
 * Modular Expansion Card parsers that read open/documented 3D project files
 * directly without requiring any external 3D software installation:
 * - `.vrm`   — VRM 0.x / 1.0 humanoid avatars (GLB container + VRM humanoid metadata)
 * - `.ma`    — Autodesk Maya ASCII scene files (transforms, joints, polygon meshes)
 * - `.pmx`   — MikuMikuDance PMX 2.0 / 2.1 binary rigged models
 * - `.vmd`   — MikuMikuDance VMD binary skeletal motion tracks
 * - `.rbxmx` — Roblox Studio XML models (Parts, MeshParts, Models, Folders, Motor6D)
 */

import type * as THREE from 'three';
import type {
	ExpansionCardHostApi,
	ExpansionImportContext,
} from '../../src/expansion/card_loader';
import { toArrayBuffer, toUtf8Text } from '../../src/loaders/loader_dispatcher';

/**
 * Imports a `.vrm` avatar (GLB 2.0 container with `VRM` / `VRMC_vrm` JSON extension)
 * through the base plugin's GLB parser so meshes, PBR textures, and humanoid rigs
 * pass straight into the Selective Importer + AutoImportRig pipeline.
 */
export async function handleVrmImport(ctx: ExpansionImportContext): Promise<void> {
	const buffer = toArrayBuffer(ctx.file.content);
	const parsed = await ctx.parseGlbBuffer(ctx.file.name, buffer);
	parsed.format = ctx.format;
	ctx.openSelectiveImport(parsed);
}

/**
 * Static parser for Autodesk Maya ASCII (`.ma`) files.
 * Extracts `createNode transform`, `createNode joint`, and `createNode mesh` nodes,
 * reads `.t` / `.r` / `.s` transform attributes, `.vt` vertices, and `.ed`/`.fc`
 * polygon face loops into a Three.js `Group` and optional `Bone` hierarchy.
 */
export function parseMayaAsciiToScene(
	host: ExpansionCardHostApi,
	maText: string,
	baseName: string
): { root: THREE.Group; skeleton?: THREE.Skeleton } {
	const T = host.THREE;
	const root = new T.Group();
	root.name = baseName;

	interface MaNode {
		type: string;
		name: string;
		parent: string | null;
		translate: [number, number, number];
		vertices: number[];
		edges: Array<[number, number]>;
		faces: number[][];
	}

	const nodes = new Map<string, MaNode>();
	let current: MaNode | null = null;

	// Split commands by semicolon while preserving multi-line setAttr statements
	const statements = maText.replace(/\r\n/g, '\n').split(';');
	for (const rawStmt of statements) {
		const stmt = rawStmt.trim();
		if (!stmt || stmt.startsWith('//')) {
			continue;
		}

		if (stmt.startsWith('createNode ')) {
			const typeMatch = stmt.match(/^createNode\s+(\w+)/);
			const nameMatch = stmt.match(/-n\s+"([^"]+)"/);
			const parentMatch = stmt.match(/-p\s+"([^"]+)"/);
			if (typeMatch && nameMatch) {
				current = {
					type: typeMatch[1],
					name: nameMatch[1],
					parent: parentMatch ? parentMatch[1] : null,
					translate: [0, 0, 0],
					vertices: [],
					edges: [],
					faces: [],
				};
				nodes.set(current.name, current);
			}
			continue;
		}

		if (!current || !stmt.startsWith('setAttr ')) {
			continue;
		}

		// Translation attribute: setAttr ".t" -type "double3" x y z
		if (stmt.includes('".t"')) {
			const nums = stmt.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
			if (nums && nums.length >= 3) {
				const tail = nums.slice(-3).map(Number);
				current.translate = [tail[0], tail[1], tail[2]];
			}
		}

		// Mesh vertex table: setAttr ... ".vt[0:N]" x0 y0 z0 x1 y1 z1 ...
		if (current.type === 'mesh' && stmt.includes('".vt')) {
			const afterAttr = stmt.slice(stmt.indexOf('"', stmt.indexOf('.vt')) + 1);
			const nums = afterAttr.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
			if (nums) {
				for (let i = 0; i + 2 < nums.length; i += 3) {
					current.vertices.push(Number(nums[i]), Number(nums[i + 1]), Number(nums[i + 2]));
				}
			}
		}

		// Mesh edge table: setAttr ... ".ed[0:N]" v0 v1 smoothFlag ...
		if (current.type === 'mesh' && stmt.includes('".ed')) {
			const afterAttr = stmt.slice(stmt.indexOf('"', stmt.indexOf('.ed')) + 1);
			const nums = afterAttr.match(/-?\d+/g);
			if (nums) {
				for (let i = 0; i + 2 < nums.length; i += 3) {
					current.edges.push([Number(nums[i]), Number(nums[i + 1])]);
				}
			}
		}

		// Mesh polygon faces: setAttr ... ".fc[...]" -type "polyFaces" f <n> e0 e1 ...
		if (current.type === 'mesh' && stmt.includes('".fc')) {
			const faceRegex = /\bf\s+(\d+)((?:\s+-?\d+)+)/g;
			let m: RegExpExecArray | null;
			while ((m = faceRegex.exec(stmt)) !== null) {
				const edgeRefs = m[2].trim().split(/\s+/).map(Number);
				const loopVerts: number[] = [];
				for (const eRef of edgeRefs) {
					const edgeIdx = eRef < 0 ? Math.abs(eRef) - 1 : eRef;
					const edge = current.edges[edgeIdx];
					if (!edge) {
						continue;
					}
					loopVerts.push(eRef < 0 ? edge[1] : edge[0]);
				}
				if (loopVerts.length >= 3) {
					current.faces.push(loopVerts);
				}
			}
		}
	}

	const objectsByName = new Map<string, THREE.Object3D>();
	const bones: THREE.Bone[] = [];

	// Build Three.js Objects / Bones / Meshes from parsed Maya nodes
	for (const node of nodes.values()) {
		if (node.type === 'joint') {
			const bone = new T.Bone();
			bone.name = node.name;
			bone.position.set(...node.translate);
			objectsByName.set(node.name, bone);
			bones.push(bone);
		} else if (node.type === 'transform') {
			const grp = new T.Group();
			grp.name = node.name;
			grp.position.set(...node.translate);
			objectsByName.set(node.name, grp);
		} else if (node.type === 'mesh' && node.vertices.length >= 9) {
			const indices: number[] = [];
			for (const poly of node.faces) {
				for (let k = 1; k + 1 < poly.length; k++) {
					indices.push(poly[0], poly[k], poly[k + 1]);
				}
			}
			const geom = new T.BufferGeometry();
			geom.setAttribute('position', new T.Float32BufferAttribute(node.vertices, 3));
			if (indices.length > 0) {
				geom.setIndex(indices);
			}
			geom.computeVertexNormals();
			const mesh = new T.Mesh(geom, new T.MeshStandardMaterial({ color: 0xcccccc }));
			mesh.name = node.name;
			objectsByName.set(node.name, mesh);
		}
	}

	// Reconstruct parent-child hierarchy
	for (const node of nodes.values()) {
		const obj = objectsByName.get(node.name);
		if (!obj) {
			continue;
		}
		const parentObj = node.parent ? objectsByName.get(node.parent) : undefined;
		if (parentObj) {
			parentObj.add(obj);
		} else {
			root.add(obj);
		}
	}

	root.updateMatrixWorld(true);
	return {
		root,
		skeleton: bones.length > 0 ? new T.Skeleton(bones) : undefined,
	};
}

/**
 * Direct binary parser for MikuMikuDance `.pmx` (v2.0 / v2.1) rigged models.
 * Decodes vertices, UVs, triangle indices, and bone hierarchy into a Three.js
 * `Group` + `THREE.Skeleton`.
 */
export function parsePmxToScene(
	host: ExpansionCardHostApi,
	buffer: ArrayBuffer,
	baseName: string
): { root: THREE.Group; skeleton?: THREE.Skeleton } {
	const T = host.THREE;
	const bytes = new Uint8Array(buffer);
	const view = new DataView(buffer);

	if (bytes.byteLength < 17 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'PMX ') {
		throw new Error('Invalid PMX file header (expected "PMX ").');
	}

	let pos = 8; // skip "PMX " + float32 version
	const globalsCount = bytes[pos++];
	const globals = bytes.subarray(pos, pos + globalsCount);
	pos += globalsCount;

	const textEncoding = globals[0] ?? 0; // 0 = UTF-16LE, 1 = UTF-8
	const additionalVec4 = globals[1] ?? 0;
	const vertexIndexSize = globals[2] ?? 2;
	const textureIndexSize = globals[3] ?? 1;
	const materialIndexSize = globals[4] ?? 1;
	const boneIndexSize = globals[5] ?? 2;

	const decoder = new TextDecoder(textEncoding === 1 ? 'utf-8' : 'utf-16le');
	const readText = (): string => {
		const len = view.getInt32(pos, true);
		pos += 4;
		const str = decoder.decode(bytes.subarray(pos, pos + len));
		pos += len;
		return str;
	};
	const readIndex = (size: number, unsigned: boolean): number => {
		let val = 0;
		if (size === 1) {
			val = unsigned ? view.getUint8(pos) : view.getInt8(pos);
		} else if (size === 2) {
			val = unsigned ? view.getUint16(pos, true) : view.getInt16(pos, true);
		} else {
			val = view.getInt32(pos, true);
		}
		pos += size;
		return val;
	};

	const modelNameLocal = readText();
	readText(); // modelNameUniversal
	readText(); // commentLocal
	readText(); // commentUniversal

	// Vertices
	const vertexCount = view.getInt32(pos, true);
	pos += 4;
	const positions = new Float32Array(vertexCount * 3);
	const normals = new Float32Array(vertexCount * 3);
	const uvs = new Float32Array(vertexCount * 2);

	for (let i = 0; i < vertexCount; i++) {
		// Mirror Z from PMX left-handed to Three.js right-handed coordinates
		positions[i * 3] = view.getFloat32(pos, true);
		positions[i * 3 + 1] = view.getFloat32(pos + 4, true);
		positions[i * 3 + 2] = -view.getFloat32(pos + 8, true);
		normals[i * 3] = view.getFloat32(pos + 12, true);
		normals[i * 3 + 1] = view.getFloat32(pos + 16, true);
		normals[i * 3 + 2] = -view.getFloat32(pos + 20, true);
		uvs[i * 2] = view.getFloat32(pos + 24, true);
		uvs[i * 2 + 1] = 1 - view.getFloat32(pos + 28, true);
		pos += 32 + additionalVec4 * 16;

		// Skip skinning weight deform block
		const weightType = bytes[pos++];
		if (weightType === 0) {
			pos += boneIndexSize;
		} else if (weightType === 1) {
			pos += boneIndexSize * 2 + 4;
		} else if (weightType === 2 || weightType === 4) {
			pos += boneIndexSize * 4 + 16;
		} else if (weightType === 3) {
			pos += boneIndexSize * 2 + 4 + 36;
		}
		pos += 4; // edge scale
	}

	// Triangle indices
	const indexCount = view.getInt32(pos, true);
	pos += 4;
	const indices: number[] = [];
	for (let i = 0; i < indexCount; i++) {
		indices.push(readIndex(vertexIndexSize, true));
	}

	// Skip textures & materials sections to reach Bones
	const texCount = view.getInt32(pos, true);
	pos += 4;
	for (let i = 0; i < texCount; i++) {
		readText();
	}

	const matCount = view.getInt32(pos, true);
	pos += 4;
	for (let i = 0; i < matCount; i++) {
		readText(); // local name
		readText(); // universal name
		pos += 44; // diffuse(16) + specular(12) + specStrength(4) + ambient(12)
		pos += 1; // drawing flags
		pos += 20; // edge color(16) + edge scale(4)
		pos += textureIndexSize * 2; // texture + env texture
		pos += 1; // env blend mode
		const toonFlag = bytes[pos++];
		pos += toonFlag === 0 ? textureIndexSize : 1;
		readText(); // memo
		pos += 4; // surface count
	}

	// Bones
	const bones: THREE.Bone[] = [];
	const parentIndices: number[] = [];
	if (pos + 4 <= bytes.byteLength) {
		const boneCount = view.getInt32(pos, true);
		pos += 4;
		for (let i = 0; i < boneCount && pos < bytes.byteLength; i++) {
			const bLocal = readText();
			const bUniv = readText();
			const bx = view.getFloat32(pos, true);
			const by = view.getFloat32(pos + 4, true);
			const bz = -view.getFloat32(pos + 8, true);
			pos += 12;

			const parentIdx = readIndex(boneIndexSize, false);
			pos += 4; // layer
			const flags = view.getUint16(pos, true);
			pos += 2;

			// Indexed tail vs offset tail
			pos += (flags & 0x0001) ? boneIndexSize : 12;
			if (flags & 0x0100 || flags & 0x0200) {
				pos += boneIndexSize + 4; // inherit parent
			}
			if (flags & 0x0400) {
				pos += 12; // fixed axis
			}
			if (flags & 0x0800) {
				pos += 24; // local coordinate vectors
			}
			if (flags & 0x2000) {
				pos += 4; // external parent key
			}
			if (flags & 0x0020) {
				// IK block
				pos += boneIndexSize + 8;
				const linkCount = view.getInt32(pos, true);
				pos += 4;
				for (let l = 0; l < linkCount; l++) {
					pos += boneIndexSize;
					const hasLimit = bytes[pos++];
					if (hasLimit) {
						pos += 24;
					}
				}
			}

			const bone = new T.Bone();
			bone.name = bUniv || bLocal || `Bone_${i}`;
			bone.position.set(bx, by, bz);
			bones.push(bone);
			parentIndices.push(parentIdx);
		}
	}

	const root = new T.Group();
	root.name = modelNameLocal || baseName;

	const geom = new T.BufferGeometry();
	geom.setAttribute('position', new T.BufferAttribute(positions, 3));
	geom.setAttribute('normal', new T.BufferAttribute(normals, 3));
	geom.setAttribute('uv', new T.BufferAttribute(uvs, 2));
	geom.setIndex(indices);

	const mesh = new T.Mesh(geom, new T.MeshStandardMaterial({ color: 0xffffff }));
	mesh.name = `${root.name}_Mesh`;
	root.add(mesh);

	for (let i = 0; i < bones.length; i++) {
		const pIdx = parentIndices[i];
		if (pIdx >= 0 && pIdx < bones.length && pIdx !== i) {
			bones[pIdx].add(bones[i]);
		} else {
			root.add(bones[i]);
		}
	}

	root.updateMatrixWorld(true);
	return {
		root,
		skeleton: bones.length > 0 ? new T.Skeleton(bones) : undefined,
	};
}

/**
 * Direct binary parser for MikuMikuDance `.vmd` motion files.
 * Extracts bone position and quaternion keyframes into a `THREE.AnimationClip`
 * and placeholder `THREE.Skeleton` ready for AutoImportRig.
 */
export function parseVmdToScene(
	host: ExpansionCardHostApi,
	buffer: ArrayBuffer,
	baseName: string
): { root: THREE.Group; skeleton?: THREE.Skeleton; animations: THREE.AnimationClip[] } {
	const T = host.THREE;
	const bytes = new Uint8Array(buffer);
	const view = new DataView(buffer);

	const header = String.fromCharCode(...bytes.subarray(0, 25));
	if (!header.startsWith('Vocaloid Motion Data')) {
		throw new Error('Invalid VMD file header.');
	}

	// VMD 0002 uses 20-byte model name after 30-byte header; VMD 0001 uses 10-byte model name
	const isV2 = header.includes('0002');
	let pos = 30 + (isV2 ? 20 : 10);
	const frameCount = view.getUint32(pos, true);
	pos += 4;

	const boneFrames = new Map<string, Array<{ time: number; pos: number[]; quat: number[] }>>();
	const fps = 30;

	for (let i = 0; i < frameCount && pos + 111 <= bytes.byteLength; i++) {
		let nameEnd = pos;
		while (nameEnd < pos + 15 && bytes[nameEnd] !== 0) {
			nameEnd++;
		}
		const boneName = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(pos, nameEnd)) || `Bone_${i}`;
		pos += 15;

		const frameNum = view.getUint32(pos, true);
		const px = view.getFloat32(pos + 4, true);
		const py = view.getFloat32(pos + 8, true);
		const pz = -view.getFloat32(pos + 12, true);
		const qx = view.getFloat32(pos + 16, true);
		const qy = view.getFloat32(pos + 20, true);
		const qz = -view.getFloat32(pos + 24, true);
		const qw = view.getFloat32(pos + 28, true);
		pos += 32 + 64; // skip 64-byte Bezier interpolation table

		let list = boneFrames.get(boneName);
		if (!list) {
			list = [];
			boneFrames.set(boneName, list);
		}
		list.push({ time: frameNum / fps, pos: [px, py, pz], quat: [qx, qy, qz, qw] });
	}

	const root = new T.Group();
	root.name = baseName;
	const bones: THREE.Bone[] = [];
	const tracks: THREE.KeyframeTrack[] = [];

	for (const [boneName, frames] of boneFrames) {
		frames.sort((a, b) => a.time - b.time);
		const bone = new T.Bone();
		bone.name = boneName;
		root.add(bone);
		bones.push(bone);

		const times = frames.map((f) => f.time);
		const posVals = frames.flatMap((f) => f.pos);
		const quatVals = frames.flatMap((f) => f.quat);

		tracks.push(new T.VectorKeyframeTrack(`${boneName}.position`, times, posVals));
		tracks.push(new T.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, quatVals));
	}

	const clip = new T.AnimationClip(baseName, -1, tracks);
	return {
		root,
		skeleton: bones.length > 0 ? new T.Skeleton(bones) : undefined,
		animations: tracks.length > 0 ? [clip] : [],
	};
}

/**
 * Direct static parser for Roblox Studio XML (`.rbxmx`) files.
 * Parses `<Item class="Part"|"MeshPart"|"WedgePart"|"Model"|"Folder"|"Motor6D">`,
 * reading `Size`, `CFrame` (position + 3x3 rotation matrix), and `Color3uint8`
 * into a Three.js `Group` with optional Motor6D rig bones.
 */
export function parseRbxmxToScene(
	host: ExpansionCardHostApi,
	xmlText: string,
	baseName: string
): { root: THREE.Group; skeleton?: THREE.Skeleton } {
	const T = host.THREE;
	const root = new T.Group();
	root.name = baseName;
	const bones: THREE.Bone[] = [];

	const parser = new DOMParser();
	const doc = parser.parseFromString(xmlText, 'application/xml');

	const getPropElement = (itemEl: Element, propName: string): Element | null => {
		const props = Array.from(itemEl.children).find((c) => c.tagName === 'Properties');
		if (!props) {
			return null;
		}
		return Array.from(props.children).find((c) => c.getAttribute('name') === propName) ?? null;
	};

	const readChildNumber = (parent: Element | null, tag: string, fallback: number): number => {
		if (!parent) {
			return fallback;
		}
		const el = Array.from(parent.children).find((c) => c.tagName === tag);
		const parsed = el ? Number(el.textContent) : NaN;
		return Number.isFinite(parsed) ? parsed : fallback;
	};

	const walkItem = (itemEl: Element, parentObj: THREE.Object3D): void => {
		const cls = itemEl.getAttribute('class') ?? '';
		const nameEl = getPropElement(itemEl, 'Name');
		const itemName = nameEl?.textContent?.trim() || cls || 'RobloxItem';

		let nextParent = parentObj;

		if (cls === 'Model' || cls === 'Folder') {
			const grp = new T.Group();
			grp.name = itemName;
			parentObj.add(grp);
			nextParent = grp;
		} else if (cls === 'Motor6D' || cls === 'Weld') {
			const bone = new T.Bone();
			bone.name = itemName;
			const c0 = getPropElement(itemEl, 'C0');
			if (c0) {
				bone.position.set(
					readChildNumber(c0, 'X', 0),
					readChildNumber(c0, 'Y', 0),
					readChildNumber(c0, 'Z', 0)
				);
			}
			parentObj.add(bone);
			bones.push(bone);
			nextParent = bone;
		} else if (cls === 'Part' || cls === 'MeshPart' || cls === 'WedgePart' || cls === 'CornerWedgePart') {
			const sizeEl = getPropElement(itemEl, 'size') ?? getPropElement(itemEl, 'Size');
			const sx = readChildNumber(sizeEl, 'X', 2);
			const sy = readChildNumber(sizeEl, 'Y', 1);
			const sz = readChildNumber(sizeEl, 'Z', 2);

			const colorEl = getPropElement(itemEl, 'Color3uint8');
			let hexColor = 0xa3a2a5;
			if (colorEl?.textContent) {
				const rawInt = parseInt(colorEl.textContent.trim(), 10);
				if (Number.isFinite(rawInt)) {
					hexColor = rawInt & 0xffffff;
				}
			}

			const geom = new T.BoxGeometry(sx, sy, sz);
			const mesh = new T.Mesh(geom, new T.MeshStandardMaterial({ color: hexColor }));
			mesh.name = itemName;

			const cfEl = getPropElement(itemEl, 'CFrame');
			if (cfEl) {
				const mat = new T.Matrix4();
				mat.set(
					readChildNumber(cfEl, 'R00', 1),
					readChildNumber(cfEl, 'R01', 0),
					readChildNumber(cfEl, 'R02', 0),
					readChildNumber(cfEl, 'X', 0),
					readChildNumber(cfEl, 'R10', 0),
					readChildNumber(cfEl, 'R11', 1),
					readChildNumber(cfEl, 'R12', 0),
					readChildNumber(cfEl, 'Y', 0),
					readChildNumber(cfEl, 'R20', 0),
					readChildNumber(cfEl, 'R21', 0),
					readChildNumber(cfEl, 'R22', 1),
					readChildNumber(cfEl, 'Z', 0),
					0,
					0,
					0,
					1
				);
				mesh.applyMatrix4(mat);
			}

			parentObj.add(mesh);
			nextParent = mesh;
		}

		for (const child of Array.from(itemEl.children)) {
			if (child.tagName === 'Item') {
				walkItem(child, nextParent);
			}
		}
	};

	const rootEl = doc.documentElement;
	if (rootEl) {
		for (const child of Array.from(rootEl.children)) {
			if (child.tagName === 'Item') {
				walkItem(child, root);
			}
		}
	}

	root.updateMatrixWorld(true);
	return {
		root,
		skeleton: bones.length > 0 ? new T.Skeleton(bones) : undefined,
	};
}

/**
 * Dispatcher helper wiring `.ma`, `.pmx`, `.vmd`, and `.rbxmx` into `openSelectiveImport`.
 */
export async function handleExtraFormatImport(
	host: ExpansionCardHostApi,
	ctx: ExpansionImportContext
): Promise<void> {
	const baseName = ctx.file.name.replace(/\.[^.]+$/, '');
	let root: THREE.Group;
	let skeleton: THREE.Skeleton | undefined;
	let animations: THREE.AnimationClip[] = [];

	switch (ctx.format.loaderKey) {
		case 'expansion_vrm':
			await handleVrmImport(ctx);
			return;
		case 'expansion_maya_ascii': {
			const res = parseMayaAsciiToScene(host, toUtf8Text(ctx.file.content), baseName);
			root = res.root;
			skeleton = res.skeleton;
			break;
		}
		case 'expansion_pmx': {
			const res = parsePmxToScene(host, toArrayBuffer(ctx.file.content), baseName);
			root = res.root;
			skeleton = res.skeleton;
			break;
		}
		case 'expansion_vmd': {
			const res = parseVmdToScene(host, toArrayBuffer(ctx.file.content), baseName);
			root = res.root;
			skeleton = res.skeleton;
			animations = res.animations;
			break;
		}
		case 'expansion_rbxmx': {
			const res = parseRbxmxToScene(host, toUtf8Text(ctx.file.content), baseName);
			root = res.root;
			skeleton = res.skeleton;
			break;
		}
		default:
			throw new Error(`Unsupported Expansion Card extra format: ${ctx.format.loaderKey}`);
	}

	ctx.openSelectiveImport({
		filename: ctx.file.name,
		format: ctx.format,
		root,
		animations,
		skeleton,
		nodes: ctx.collectNodes(root),
	});
}
