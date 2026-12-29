/**
 * Central Format Registry for Importawhere
 *
 * Defines every supported 3D file extension, its UI category, whether it should
 * be read as binary (`buffer`) or UTF-8 (`text`), and whether it is handled
 * natively via Three.js loaders or routed through the optional local companion
 * bridge (for native DCC project files like `.blend`).
 */

export type FormatCategory =
	| 'General 3D & Scenes'
	| '3D Printing & Scans'
	| 'Voxel, Brick & Retro'
	| 'Animation & 2D'
	| 'Native Project Files (Companion)';

export type LoaderKey =
	| 'gltf'
	| 'fbx'
	| 'obj'
	| 'collada'
	| 'usd'
	| 'tds'
	| 'lwo'
	| 'vrml'
	| 'three_json'
	| 'stl'
	| 'ply'
	| 'threemf'
	| 'amf'
	| 'vox'
	| 'ldraw'
	| 'md2'
	| 'kmz'
	| 'bvh'
	| 'svg'
	| 'companion_project';

export interface FormatDescriptor {
	/** Lowercase file extension without leading dot (e.g., 'dae') */
	extension: string;
	/** Human-readable format name shown in dialogs */
	label: string;
	/** Logical grouping in documentation and import UI */
	category: FormatCategory;
	/** Internal dispatcher key mapped to a Three.js loader or bridge */
	loaderKey: LoaderKey;
	/** How Blockbench.import should read the file from disk */
	readType: 'buffer' | 'text';
	/** True if the format requires the optional local companion app */
	requiresCompanion?: boolean;
}

/**
 * Full catalog of supported formats.
 * Keep this list DRY—file pickers, drag handlers, and loader routing all read from here.
 */
export const SUPPORTED_FORMATS: readonly FormatDescriptor[] = [
	// --- General 3D & Scenes ---
	{ extension: 'glb', label: 'glTF Binary', category: 'General 3D & Scenes', loaderKey: 'gltf', readType: 'buffer' },
	{ extension: 'gltf', label: 'glTF JSON', category: 'General 3D & Scenes', loaderKey: 'gltf', readType: 'text' },
	{ extension: 'fbx', label: 'Autodesk FBX', category: 'General 3D & Scenes', loaderKey: 'fbx', readType: 'buffer' },
	{ extension: 'obj', label: 'Wavefront OBJ', category: 'General 3D & Scenes', loaderKey: 'obj', readType: 'text' },
	{ extension: 'dae', label: 'Collada DAE', category: 'General 3D & Scenes', loaderKey: 'collada', readType: 'text' },
	{ extension: 'usd', label: 'Universal Scene Description (USD)', category: 'General 3D & Scenes', loaderKey: 'usd', readType: 'buffer' },
	{ extension: 'usda', label: 'USD ASCII', category: 'General 3D & Scenes', loaderKey: 'usd', readType: 'text' },
	{ extension: 'usdc', label: 'USD Crate Binary', category: 'General 3D & Scenes', loaderKey: 'usd', readType: 'buffer' },
	{ extension: 'usdz', label: 'USDZ Archive', category: 'General 3D & Scenes', loaderKey: 'usd', readType: 'buffer' },
	{ extension: '3ds', label: 'Autodesk 3DS', category: 'General 3D & Scenes', loaderKey: 'tds', readType: 'buffer' },
	{ extension: 'lwo', label: 'LightWave Object', category: 'General 3D & Scenes', loaderKey: 'lwo', readType: 'buffer' },
	{ extension: 'wrl', label: 'VRML World', category: 'General 3D & Scenes', loaderKey: 'vrml', readType: 'text' },
	{ extension: 'json', label: 'Three.js Object JSON', category: 'General 3D & Scenes', loaderKey: 'three_json', readType: 'text' },

	// --- 3D Printing & Scans ---
	{ extension: 'stl', label: 'Stereolithography (STL)', category: '3D Printing & Scans', loaderKey: 'stl', readType: 'buffer' },
	{ extension: 'ply', label: 'Polygon File Format (PLY)', category: '3D Printing & Scans', loaderKey: 'ply', readType: 'buffer' },
	{ extension: '3mf', label: '3D Manufacturing Format (3MF)', category: '3D Printing & Scans', loaderKey: 'threemf', readType: 'buffer' },
	{ extension: 'amf', label: 'Additive Manufacturing (AMF)', category: '3D Printing & Scans', loaderKey: 'amf', readType: 'buffer' },

	// --- Voxel, Brick & Retro ---
	{ extension: 'vox', label: 'MagicaVoxel (VOX)', category: 'Voxel, Brick & Retro', loaderKey: 'vox', readType: 'buffer' },
	{ extension: 'ldr', label: 'LDraw Brick Model', category: 'Voxel, Brick & Retro', loaderKey: 'ldraw', readType: 'text' },
	{ extension: 'mpd', label: 'LDraw Multi-Part Document', category: 'Voxel, Brick & Retro', loaderKey: 'ldraw', readType: 'text' },
	{ extension: 'md2', label: 'Quake 2 Model (MD2)', category: 'Voxel, Brick & Retro', loaderKey: 'md2', readType: 'buffer' },
	{ extension: 'kmz', label: 'Google Earth KMZ', category: 'Voxel, Brick & Retro', loaderKey: 'kmz', readType: 'buffer' },

	// --- Animation & 2D ---
	{ extension: 'bvh', label: 'Biovision Mocap (BVH)', category: 'Animation & 2D', loaderKey: 'bvh', readType: 'text' },
	{ extension: 'svg', label: 'Scalable Vector Graphics (SVG)', category: 'Animation & 2D', loaderKey: 'svg', readType: 'text' },

	// --- Native Project Files (via Optional Local Companion Bridge) ---
	{
		extension: 'blend',
		label: 'Blender Project (.blend)',
		category: 'Native Project Files (Companion)',
		loaderKey: 'companion_project',
		readType: 'buffer',
		requiresCompanion: true,
	},
] as const;

/** Quick lookup map keyed by lowercase file extension */
const FORMAT_BY_EXTENSION = new Map<string, FormatDescriptor>(
	SUPPORTED_FORMATS.map((fmt) => [fmt.extension, fmt])
);

/**
 * Resolves a filename or path to its matching FormatDescriptor.
 * Returns undefined if the extension is not supported by Importawhere.
 */
export function getFormatForFilename(filename: string): FormatDescriptor | undefined {
	const lastDot = filename.lastIndexOf('.');
	if (lastDot < 0) {
		return undefined;
	}
	const ext = filename.slice(lastDot + 1).toLowerCase();
	return FORMAT_BY_EXTENSION.get(ext);
}

/**
 * Returns all supported extensions (for Blockbench file dialogs).
 * Excludes `.json` from global drag-and-drop so we never hijack Blockbench's
 * native Minecraft JSON model drag handler.
 */
export function getAllExtensions(includeJson = true): string[] {
	return SUPPORTED_FORMATS
		.filter((fmt) => includeJson || fmt.extension !== 'json')
		.map((fmt) => fmt.extension);
}
