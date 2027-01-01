/**
 * AutoImportRig & Animation Importer (`src/converter/rig_and_animation.ts`)
 *
 * Detects skeletal/armature/bone hierarchies across any rig-capable format
 * (.glb/.gltf, .fbx, .dae, .bvh, and .blend/.vrm/.pmx/.vmd/.ma via Expansion Card),
 * prompts the user with the exact AutoImportRig confirmation message, converts
 * bone hierarchies into nested Blockbench `Group` bones, and translates
 * `THREE.AnimationClip` position, rotation, and scale tracks into native
 * Blockbench `Animation` keyframes (including Mixamo & Rokoko naming conventions).
 */

import * as THREE from 'three';
import type { ParsedSceneResult } from '../loaders/loader_dispatcher';
import type { RigImportBehavior } from '../settings';

/** Exact confirmation wording required whenever skeletal/rig data is detected */
export const AUTO_IMPORT_RIG_PROMPT_MESSAGE =
	'This Model contains a Rig do you want to import the Rig as well?';

/** Summary of skeletal and animation assets detected inside a parsed Three.js scene */
export interface DetectedRigInfo {
	hasRig: boolean;
	rootBones: THREE.Bone[];
	totalBoneCount: number;
	animationCount: number;
	/** Recognized third-party rig convention when detectable (e.g. Mixamo, Rokoko, VRM) */
	detectedRigSource: 'Mixamo' | 'Rokoko' | 'VRM' | 'Generic';
}

/** Result statistics returned after importing a rig and its animations */
export interface RigImportStats {
	bonesCreated: number;
	animationsCreated: number;
	keyframesCreated: number;
}

/**
 * Normalizes bone names from third-party rig ecosystems (such as Mixamo's
 * `mixamorig:` / `mixamorig_` prefixes or Maya namespaces `Character:Hips`)
 * into clean, consistent Blockbench Group names while keeping a lookup key.
 */
export function normalizeBoneName(rawName: string): string {
	let cleaned = rawName.trim();
	// Strip Mixamo prefixes like "mixamorig:" or "mixamorig_"
	cleaned = cleaned.replace(/^mixamorig[:_]/i, '');
	// Strip Maya/FBX namespace prefixes like "Armature|Hips" or "Char:Spine"
	if (cleaned.includes('|')) {
		cleaned = cleaned.slice(cleaned.lastIndexOf('|') + 1);
	}
	if (cleaned.includes(':')) {
		cleaned = cleaned.slice(cleaned.lastIndexOf(':') + 1);
	}
	return cleaned || 'Bone';
}

/**
 * Inspects a `ParsedSceneResult` to determine whether it contains any skeletal
 * rig data (explicit `skeleton`, `THREE.Bone` nodes, or `THREE.SkinnedMesh` rigs)
 * and identifies common third-party naming conventions (Mixamo, Rokoko, VRM).
 */
export function detectRigInScene(parsed: ParsedSceneResult): DetectedRigInfo {
	const allBones = new Set<THREE.Bone>();

	// Collect bones attached directly to a BVH/VMD/PMX skeleton
	if (parsed.skeleton?.bones) {
		for (const bone of parsed.skeleton.bones) {
			allBones.add(bone);
		}
	}

	// Traverse the scene graph for Bone nodes and SkinnedMesh skeletons
	parsed.root.traverse((obj) => {
		if ((obj as THREE.Bone).isBone) {
			allBones.add(obj as THREE.Bone);
		}
		const skinned = obj as THREE.SkinnedMesh;
		if (skinned.isSkinnedMesh && skinned.skeleton?.bones) {
			for (const bone of skinned.skeleton.bones) {
				allBones.add(bone);
			}
		}
	});

	// Determine top-level root bones (bones whose parent is not also a Bone in the set)
	const rootBones: THREE.Bone[] = [];
	for (const bone of allBones) {
		const parentIsBone = bone.parent ? allBones.has(bone.parent as THREE.Bone) : false;
		if (!parentIsBone) {
			rootBones.push(bone);
		}
	}

	// Heuristically detect Mixamo, Rokoko, or VRM naming for informative UI badges
	let detectedRigSource: DetectedRigInfo['detectedRigSource'] = 'Generic';
	for (const bone of allBones) {
		const lower = (bone.name || '').toLowerCase();
		if (lower.includes('mixamorig')) {
			detectedRigSource = 'Mixamo';
			break;
		}
		if (lower.includes('rokoko') || lower.includes('newton') || lower.includes('leftupleg')) {
			detectedRigSource = 'Rokoko';
		}
		if (lower.startsWith('j_bip_')) {
			detectedRigSource = 'VRM';
		}
	}

	return {
		hasRig: allBones.size > 0,
		rootBones,
		totalBoneCount: allBones.size,
		animationCount: parsed.animations.length,
		detectedRigSource,
	};
}

/**
 * Resolves whether to import the detected rig according to user Settings:
 * - `'always'` -> immediately returns true
 * - `'never'`  -> immediately returns false
 * - `'prompt'` -> opens a modal dialog using the exact AutoImportRig wording
 */
export function resolveShouldImportRig(
	rigInfo: DetectedRigInfo,
	behavior: RigImportBehavior
): Promise<boolean> {
	if (!rigInfo.hasRig) {
		return Promise.resolve(false);
	}
	if (behavior === 'always') {
		return Promise.resolve(true);
	}
	if (behavior === 'never') {
		return Promise.resolve(false);
	}

	const detailBits: string[] = [`${rigInfo.totalBoneCount} bone(s)`];
	if (rigInfo.animationCount > 0) {
		detailBits.push(`${rigInfo.animationCount} animation clip(s)`);
	}
	if (rigInfo.detectedRigSource !== 'Generic') {
		detailBits.push(`${rigInfo.detectedRigSource} rig detected`);
	}

	return new Promise<boolean>((resolve) => {
		let settled = false;
		const finish = (choice: boolean) => {
			if (!settled) {
				settled = true;
				resolve(choice);
			}
		};

		const dialog = new Dialog({
			id: 'importawhere_auto_import_rig_prompt',
			title: 'Importawhere — AutoImportRig',
			width: 440,
			lines: [
				`<p style="font-size:1.05em;font-weight:600;margin-bottom:8px;">${AUTO_IMPORT_RIG_PROMPT_MESSAGE}</p>`,
				`<p style="font-size:0.86em;opacity:0.8;">Detected ${detailBits.join(' • ')}.</p>`,
			],
			buttons: ['Yes, Import Rig', 'No, Meshes Only'],
			confirmIndex: 0,
			cancelIndex: 1,
			onConfirm() {
				finish(true);
			},
			onCancel() {
				finish(false);
			},
		});
		dialog.show();
	});
}

/**
 * Recursively converts a Three.js `Bone` tree into nested Blockbench `Group` bones,
 * preserving bone names, world pivot origins, and local rest rotations.
 * Populates `boneGroupMap` with both raw and normalized bone names so animation
 * tracks resolve cleanly regardless of Mixamo/Rokoko/namespace prefixes.
 */
function buildBlockbenchBoneTree(
	bone: THREE.Bone,
	scale: number,
	parentGroup: Group,
	createdGroups: Group[],
	boneGroupMap: Map<string, Group>,
	visited: Set<string>,
	stats: RigImportStats
): void {
	if (visited.has(bone.uuid)) {
		return;
	}
	visited.add(bone.uuid);

	bone.updateWorldMatrix(true, false);
	const worldPos = new THREE.Vector3();
	bone.getWorldPosition(worldPos).multiplyScalar(scale);

	const cleanName = normalizeBoneName(bone.name || 'Bone');
	const restEuler = new THREE.Euler().setFromQuaternion(bone.quaternion, 'ZYX');
	const radToDeg = 180 / Math.PI;

	const boneGroup = new Group({
		name: cleanName,
		origin: [
			Number(worldPos.x.toFixed(4)),
			Number(worldPos.y.toFixed(4)),
			Number(worldPos.z.toFixed(4)),
		],
		rotation: [
			Number((restEuler.x * radToDeg).toFixed(3)),
			Number((restEuler.y * radToDeg).toFixed(3)),
			Number((restEuler.z * radToDeg).toFixed(3)),
		],
	}).init();
	boneGroup.addTo(parentGroup);
	createdGroups.push(boneGroup);
	stats.bonesCreated += 1;

	// Register multiple lookup keys so THREE.AnimationClip tracks always find this bone
	boneGroupMap.set(bone.name, boneGroup);
	boneGroupMap.set(cleanName, boneGroup);
	boneGroupMap.set(bone.name.toLowerCase(), boneGroup);
	boneGroupMap.set(cleanName.toLowerCase(), boneGroup);

	for (const child of bone.children) {
		if ((child as THREE.Bone).isBone) {
			buildBlockbenchBoneTree(
				child as THREE.Bone,
				scale,
				boneGroup,
				createdGroups,
				boneGroupMap,
				visited,
				stats
			);
		}
	}
}

/**
 * Resolves a Three.js keyframe track name (e.g. `mixamorig:Hips.quaternion` or
 * `.bones[Spine].position`) into its target bone name and property channel.
 */
function parseTrackTarget(trackName: string): { boneName: string; property: 'position' | 'quaternion' | 'rotation' | 'scale' } | null {
	const lastDot = trackName.lastIndexOf('.');
	if (lastDot < 0) {
		return null;
	}
	const prop = trackName.slice(lastDot + 1);
	if (prop !== 'position' && prop !== 'quaternion' && prop !== 'rotation' && prop !== 'scale') {
		return null;
	}

	let target = trackName.slice(0, lastDot);
	// Support Three.js `.bones[BoneName]` track syntax
	const bracketMatch = target.match(/\.bones\[([^\]]+)\]/);
	if (bracketMatch) {
		target = bracketMatch[1];
	} else if (target.includes('/')) {
		target = target.slice(target.lastIndexOf('/') + 1);
	}

	return { boneName: target, property: prop };
}

/**
 * Translates an array of `THREE.AnimationClip` objects into native Blockbench
 * `Animation` entries bound to the newly created `Group` bones.
 */
function importAnimationClipsIntoBlockbench(
	clips: THREE.AnimationClip[],
	scale: number,
	boneGroupMap: Map<string, Group>,
	stats: RigImportStats
): void {
	const AnimationCtor = (Blockbench as unknown as {
		Animation?: new (opts: Record<string, unknown>) => {
			add: (undo?: boolean) => unknown;
			getBoneAnimator: (group: Group) => {
				addKeyframe: (opts: Record<string, unknown>) => unknown;
			};
		};
	}).Animation;

	if (!AnimationCtor || clips.length === 0) {
		return;
	}

	const radToDeg = 180 / Math.PI;
	const tempQuat = new THREE.Quaternion();
	const tempEuler = new THREE.Euler(0, 0, 0, 'ZYX');

	for (let clipIdx = 0; clipIdx < clips.length; clipIdx++) {
		const clip = clips[clipIdx];
		if (!clip || clip.tracks.length === 0) {
			continue;
		}

		const bbAnim = new AnimationCtor({
			name: clip.name || `Imported_Animation_${clipIdx + 1}`,
			length: Math.max(0.05, Number(clip.duration.toFixed(4)) || 1),
			loop: 'loop',
		});
		bbAnim.add(false);
		stats.animationsCreated += 1;

		for (const track of clip.tracks) {
			const parsedTrack = parseTrackTarget(track.name);
			if (!parsedTrack) {
				continue;
			}

			const normalizedTarget = normalizeBoneName(parsedTrack.boneName);
			const targetGroup =
				boneGroupMap.get(parsedTrack.boneName)
				?? boneGroupMap.get(normalizedTarget)
				?? boneGroupMap.get(parsedTrack.boneName.toLowerCase())
				?? boneGroupMap.get(normalizedTarget.toLowerCase());

			if (!targetGroup) {
				continue;
			}

			const animator = bbAnim.getBoneAnimator(targetGroup);
			if (!animator || typeof animator.addKeyframe !== 'function') {
				continue;
			}

			const stride = track.getValueSize();
			const times = track.times;
			const values = track.values;

			for (let t = 0; t < times.length; t++) {
				const timeSec = Number(times[t].toFixed(4));
				const offset = t * stride;

				if (parsedTrack.property === 'position' && stride >= 3) {
					animator.addKeyframe({
						channel: 'position',
						time: timeSec,
						data_points: [{
							x: Number((values[offset] * scale).toFixed(4)),
							y: Number((values[offset + 1] * scale).toFixed(4)),
							z: Number((values[offset + 2] * scale).toFixed(4)),
						}],
					});
					stats.keyframesCreated += 1;
				} else if (parsedTrack.property === 'quaternion' && stride >= 4) {
					tempQuat.set(values[offset], values[offset + 1], values[offset + 2], values[offset + 3]);
					tempEuler.setFromQuaternion(tempQuat, 'ZYX');
					animator.addKeyframe({
						channel: 'rotation',
						time: timeSec,
						data_points: [{
							x: Number((tempEuler.x * radToDeg).toFixed(3)),
							y: Number((tempEuler.y * radToDeg).toFixed(3)),
							z: Number((tempEuler.z * radToDeg).toFixed(3)),
						}],
					});
					stats.keyframesCreated += 1;
				} else if (parsedTrack.property === 'rotation' && stride >= 3) {
					animator.addKeyframe({
						channel: 'rotation',
						time: timeSec,
						data_points: [{
							x: Number((values[offset] * radToDeg).toFixed(3)),
							y: Number((values[offset + 1] * radToDeg).toFixed(3)),
							z: Number((values[offset + 2] * radToDeg).toFixed(3)),
						}],
					});
					stats.keyframesCreated += 1;
				} else if (parsedTrack.property === 'scale' && stride >= 3) {
					animator.addKeyframe({
						channel: 'scale',
						time: timeSec,
						data_points: [{
							x: Number(values[offset].toFixed(4)),
							y: Number(values[offset + 1].toFixed(4)),
							z: Number(values[offset + 2].toFixed(4)),
						}],
					});
					stats.keyframesCreated += 1;
				}
			}
		}
	}
}

/**
 * Imports the detected skeletal rig hierarchy and (optionally) all `THREE.AnimationClip`
 * tracks into Blockbench under `parentGroup`.
 */
export function importRigAndAnimationsIntoBlockbench(
	parsed: ParsedSceneResult,
	rigInfo: DetectedRigInfo,
	scale: number,
	importAnimations: boolean,
	parentGroup: Group,
	createdGroups: Group[]
): RigImportStats {
	const stats: RigImportStats = {
		bonesCreated: 0,
		animationsCreated: 0,
		keyframesCreated: 0,
	};

	if (!rigInfo.hasRig || rigInfo.rootBones.length === 0) {
		return stats;
	}

	const boneGroupMap = new Map<string, Group>();
	const visited = new Set<string>();

	for (const rootBone of rigInfo.rootBones) {
		buildBlockbenchBoneTree(
			rootBone,
			scale,
			parentGroup,
			createdGroups,
			boneGroupMap,
			visited,
			stats
		);
	}

	if (importAnimations && parsed.animations.length > 0) {
		importAnimationClipsIntoBlockbench(parsed.animations, scale, boneGroupMap, stats);
	}

	return stats;
}
