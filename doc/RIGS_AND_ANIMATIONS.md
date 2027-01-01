# AutoImportRig & Animation Importer

`src/converter/rig_and_animation.ts` brings skeletal hierarchies and keyframe animations from external 3D tools and motion-capture libraries directly into Blockbench.

## Supported Rig-Capable Formats

- **Built-in:** `.glb`, `.gltf`, `.fbx`, `.dae` (Collada), `.bvh` (Biovision Mocap)
- **Via Expansion Card (`expansion.001.card`):** `.blend` (Armature data-blocks + headless Blender fallback), `.vrm`, `.pmx`, `.vmd`, `.ma` (Maya joints), `.rbxmx` (`Motor6D`), and native headless exports (`.c4d`, `.hip`, `.mb`, `.max`)

## Detection & Confirmation Flow

1. After parsing a file, `detectRigInScene(parsed)` inspects `parsed.skeleton`, every `THREE.Bone` node in the scene graph, and every `THREE.SkinnedMesh.skeleton`.
2. It identifies top-level root bones, counts unique bones and `THREE.AnimationClip` tracks, and recognizes third-party naming conventions (`Mixamo`, `Rokoko`, `VRM`, or `Generic`).
3. When skeletal data is present and **AutoImportRig Behavior** is set to `prompt` (default), Importawhere displays a dialog with the exact confirmation prompt:

   > `This Model contains a Rig do you want to import the Rig as well?`

4. Selecting **Yes, Import Rig** converts the skeleton into nested Blockbench `Group` bones and translates animation clips into Blockbench `Animation` tracks. Selecting **No, Meshes Only** imports only the selected mesh geometry.

## Mixamo, Rokoko & Namespace Normalization

Third-party rigs frequently prefix bone names differently between mesh skeletons and animation tracks:

- **Mixamo:** Strips `mixamorig:` and `mixamorig_` prefixes (e.g., `mixamorig:Hips` -> `Hips`).
- **Maya / FBX Namespaces:** Strips `|` and `:` path/namespace prefixes (e.g., `Character:LeftArm` -> `LeftArm`).
- **Track Matching:** Both the raw bone name and the normalized name (case-sensitive and case-insensitive) are indexed in `boneGroupMap`, so `.bones[mixamorig:Spine].quaternion` and `Spine.quaternion` resolve to the same Blockbench `Group`.

## Blockbench Rigid-Group Rigging Behavior

Blockbench represents rigs as hierarchical **Outliner `Group` bones** rather than smooth vertex-weighted skinning matrices:

- Each `THREE.Bone` becomes a nested Blockbench `Group` whose `origin` is set to the bone's scaled world pivot position (`worldPos * importScale`) and whose rest `rotation` is converted from its local quaternion into ZYX Euler degrees.
- Each `THREE.AnimationClip` becomes a native `Blockbench.Animation` entry containing `BoneAnimator` keyframes for:
  - `position` (scaled by `importScale`)
  - `rotation` (`.quaternion` converted to ZYX Euler degrees, or direct Euler `.rotation` tracks)
  - `scale` (direct XYZ scale factors)
- Meshes are imported cleanly under the import root group alongside the bone hierarchy so you can parent rigid parts to bones or re-export cleanly with preserved bone pivots.
