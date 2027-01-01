/**
 * Central Format Registry for Importawhere v0.3.0 (Import + Export)
 *
 * Defines every supported Import and Export option, its file extensions, UI
 * labels, icon, rig capability, Expansion Card requirement, and category/feature
 * flags (`isEnvironmental`, `isLegacy`, `requiresExpansionCard`) so menus,
 * drag handlers, loaders, exporters, and the Settings UI all stay in sync from
 * one single source of truth.
 */

export type FormatCategory =
	| 'General 3D & Scenes'
	| 'Environmental'
	| 'Legacy'
	| '3D Printing & Scans'
	| 'Voxel & Brick'
	| 'Animation & 2D'
	| 'Expansion Card Formats';

export type FormatGroup =
	| 'core'
	| 'environmental'
	| 'legacy'
	| 'printing'
	| 'voxel'
	| 'anim2d'
	| 'expansion';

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
	| 'expansion_blend'
	| 'expansion_native_hook'
	| 'expansion_vrm'
	| 'expansion_maya_ascii'
	| 'expansion_pmx'
	| 'expansion_vmd'
	| 'expansion_rbxmx';

export type ExporterKey =
	| 'glb'
	| 'gltf'
	| 'usdz'
	| 'obj'
	| 'stl_binary'
	| 'stl_ascii'
	| 'ply_binary'
	| 'ply_ascii'
	| 'three_json';

/** Native 3D software keys supported by the Expansion Card headless fallback engine */
export type NativeSoftwareKey =
	| 'blender'
	| 'cinema4d'
	| 'houdini'
	| 'maya'
	| 'max';

/** Represents one toggleable Import menu option (may cover 1 or more closely related extensions) */
export interface ImportFormatOption {
	/** Unique stable ID used for Settings persistence and menu Action IDs */
	id: string;
	/** Label shown in File -> Import and Settings -> Advanced */
	label: string;
	/** Short description shown in Settings tooltips */
	description: string;
	/** Lowercase file extensions handled by this option (without leading dot) */
	extensions: readonly string[];
	/** Display category name */
	category: FormatCategory;
	/** Primary functional group for category toggles */
	group: FormatGroup;
	/** Controlled by Options -> Have Environmental Imports */
	isEnvironmental?: boolean;
	/** Controlled by Options -> Have Legacy Import Support */
	isLegacy?: boolean;
	/** Material icon name shown in Blockbench menus */
	icon: string;
	/** Internal loader dispatcher key */
	loaderKey: LoaderKey;
	/** Preferred read type for this option */
	readType: 'buffer' | 'text';
	/** True if this format is unlocked by the optional Expansion Card */
	requiresExpansionCard?: boolean;
	/** True if this format can carry skeletal rig / armature / animation data */
	rigCapable?: boolean;
	/** Optional native software key used by headless fallback hooks */
	nativeSoftware?: NativeSoftwareKey;
}

/** Represents one toggleable Export menu option */
export interface ExportFormatOption {
	/** Unique stable ID used for Settings persistence and menu Action IDs */
	id: string;
	/** Label shown in File -> Export and Settings -> Advanced */
	label: string;
	/** Short description shown in Settings tooltips */
	description: string;
	/** Output file extension (without leading dot) */
	extension: string;
	/** Display category name */
	category: FormatCategory;
	/** Primary functional group for category toggles */
	group: FormatGroup;
	/** Controlled by Options -> Have Legacy Import Support (legacy/ASCII formats) */
	isLegacy?: boolean;
	/** Material icon name shown in Blockbench menus */
	icon: string;
	/** Internal exporter dispatcher key */
	exporterKey: ExporterKey;
	/** True if exported payload is binary data */
	isBinary: boolean;
}

/** Per-extension descriptor used by the Three.js loader dispatcher and Expansion Card router */
export interface FormatDescriptor {
	extension: string;
	optionId: string;
	label: string;
	category: FormatCategory;
	loaderKey: LoaderKey;
	readType: 'buffer' | 'text';
	requiresExpansionCard?: boolean;
	rigCapable?: boolean;
	nativeSoftware?: NativeSoftwareKey;
}

/**
 * All Import options exposed in File -> Import and Settings -> Advanced.
 */
export const IMPORT_FORMAT_OPTIONS: readonly ImportFormatOption[] = [
	// --- General 3D & Scenes ---
	{
		id: 'gltf',
		label: 'glTF / GLB Model (.glb, .gltf)',
		description: 'Standard glTF 2.0 binary or JSON scenes with PBR materials, rigs, and animations',
		extensions: ['glb', 'gltf'],
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'view_in_ar',
		loaderKey: 'gltf',
		readType: 'buffer',
		rigCapable: true,
	},
	{
		id: 'fbx',
		label: 'Autodesk FBX (.fbx)',
		description: 'FBX meshes, rigs, and animations from Blender, Maya, Mixamo, Rokoko, or Unity',
		extensions: ['fbx'],
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'deployed_code',
		loaderKey: 'fbx',
		readType: 'buffer',
		rigCapable: true,
	},
	{
		id: 'obj',
		label: 'Wavefront OBJ (Selective) (.obj)',
		description: 'Selective object-picker importer for multi-mesh Wavefront OBJ files',
		extensions: ['obj'],
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'category',
		loaderKey: 'obj',
		readType: 'text',
	},
	{
		id: 'collada',
		label: 'Collada Scene (.dae)',
		description: 'COLLADA digital asset exchange scenes, meshes, and skeletal rigs',
		extensions: ['dae'],
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'account_tree',
		loaderKey: 'collada',
		readType: 'text',
		rigCapable: true,
	},
	{
		id: 'usdz',
		label: 'USD / USDZ Scene (.usdz, .usd)',
		description: 'Universal Scene Description archives from Apple, Blender, and Pixar pipelines',
		extensions: ['usdz', 'usd', 'usda', 'usdc'],
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'layers',
		loaderKey: 'usd',
		readType: 'buffer',
	},

	// --- Environmental Imports ---
	{
		id: 'kmz',
		label: 'Google Earth Environment (.kmz)',
		description: 'Compressed geographic/environmental 3D scenes from Google Earth & SketchUp',
		extensions: ['kmz'],
		category: 'Environmental',
		group: 'environmental',
		isEnvironmental: true,
		icon: 'public',
		loaderKey: 'kmz',
		readType: 'buffer',
	},
	{
		id: 'vrml',
		label: 'VRML World (.wrl)',
		description: 'Virtual Reality Modeling Language world/environment scenes (also legacy)',
		extensions: ['wrl'],
		category: 'Environmental',
		group: 'environmental',
		isEnvironmental: true,
		isLegacy: true,
		icon: 'language',
		loaderKey: 'vrml',
		readType: 'text',
	},

	// --- Legacy Formats ---
	{
		id: 'tds',
		label: 'Autodesk 3DS (.3ds)',
		description: 'Legacy 3D Studio mesh format',
		extensions: ['3ds'],
		category: 'Legacy',
		group: 'legacy',
		isLegacy: true,
		icon: 'history',
		loaderKey: 'tds',
		readType: 'buffer',
	},
	{
		id: 'lwo',
		label: 'LightWave Object (.lwo)',
		description: 'Legacy LightWave 3D object files',
		extensions: ['lwo'],
		category: 'Legacy',
		group: 'legacy',
		isLegacy: true,
		icon: 'history',
		loaderKey: 'lwo',
		readType: 'buffer',
	},
	{
		id: 'md2',
		label: 'Quake 2 Model (.md2)',
		description: 'Retro Quake 2 low-poly mesh format',
		extensions: ['md2'],
		category: 'Legacy',
		group: 'legacy',
		isLegacy: true,
		icon: 'videogame_asset',
		loaderKey: 'md2',
		readType: 'buffer',
	},
	{
		id: 'three_json',
		label: 'Three.js Object JSON (.json)',
		description: 'Three.js ObjectLoader JSON scene/mesh format',
		extensions: ['json'],
		category: 'Legacy',
		group: 'legacy',
		isLegacy: true,
		icon: 'data_object',
		loaderKey: 'three_json',
		readType: 'text',
	},

	// --- 3D Printing & Scans ---
	{
		id: 'stl',
		label: 'STL Mesh (.stl)',
		description: 'Stereolithography 3D printing meshes (binary & ASCII)',
		extensions: ['stl'],
		category: '3D Printing & Scans',
		group: 'printing',
		icon: 'precision_manufacturing',
		loaderKey: 'stl',
		readType: 'buffer',
	},
	{
		id: 'ply',
		label: 'PLY Scan / Mesh (.ply)',
		description: 'Polygon File Format meshes with optional vertex colors',
		extensions: ['ply'],
		category: '3D Printing & Scans',
		group: 'printing',
		icon: 'grain',
		loaderKey: 'ply',
		readType: 'buffer',
	},
	{
		id: 'threemf',
		label: '3MF Manufacturing (.3mf)',
		description: 'Modern 3D Manufacturing Format with materials and multi-part geometry',
		extensions: ['3mf'],
		category: '3D Printing & Scans',
		group: 'printing',
		icon: 'inventory_2',
		loaderKey: 'threemf',
		readType: 'buffer',
	},
	{
		id: 'amf',
		label: 'AMF Additive Model (.amf)',
		description: 'Additive Manufacturing XML mesh format',
		extensions: ['amf'],
		category: '3D Printing & Scans',
		group: 'printing',
		icon: 'memory',
		loaderKey: 'amf',
		readType: 'buffer',
	},

	// --- Voxel & Brick ---
	{
		id: 'vox',
		label: 'MagicaVoxel (.vox)',
		description: 'Voxel models created in MagicaVoxel',
		extensions: ['vox'],
		category: 'Voxel & Brick',
		group: 'voxel',
		icon: 'grid_view',
		loaderKey: 'vox',
		readType: 'buffer',
	},
	{
		id: 'ldraw',
		label: 'LDraw Brick Model (.ldr, .mpd)',
		description: 'LDraw brick assemblies and multi-part documents',
		extensions: ['ldr', 'mpd'],
		category: 'Voxel & Brick',
		group: 'voxel',
		icon: 'extension',
		loaderKey: 'ldraw',
		readType: 'text',
	},

	// --- Animation & 2D ---
	{
		id: 'bvh',
		label: 'Biovision Mocap Skeleton (.bvh)',
		description: 'Imports BVH motion-capture bone hierarchies and animations as Blockbench groups',
		extensions: ['bvh'],
		category: 'Animation & 2D',
		group: 'anim2d',
		icon: 'accessibility_new',
		loaderKey: 'bvh',
		readType: 'text',
		rigCapable: true,
	},
	{
		id: 'svg',
		label: 'SVG Vector Extrude (.svg)',
		description: 'Extrudes 2D SVG paths into 3D meshes',
		extensions: ['svg'],
		category: 'Animation & 2D',
		group: 'anim2d',
		icon: 'draw',
		loaderKey: 'svg',
		readType: 'text',
	},

	// --- Expansion Card Formats (Native Parsers, Extra Project Formats & Installed-Software Hooks) ---
	{
		id: 'blend',
		label: 'Blender Project (.blend) [Expansion Card]',
		description: 'Native static .blend parser (2.63–5.x) with Append-style virtual folder browser & installed Blender fallback',
		extensions: ['blend'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'sd_card',
		loaderKey: 'expansion_blend',
		readType: 'buffer',
		requiresExpansionCard: true,
		rigCapable: true,
		nativeSoftware: 'blender',
	},
	{
		id: 'vrm',
		label: 'VRM Avatar (.vrm) [Expansion Card]',
		description: 'Direct static VRM 0.x / 1.0 humanoid avatar and rig importer',
		extensions: ['vrm'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'face',
		loaderKey: 'expansion_vrm',
		readType: 'buffer',
		requiresExpansionCard: true,
		rigCapable: true,
	},
	{
		id: 'pmx_vmd',
		label: 'MikuMikuDance (.pmx, .vmd) [Expansion Card]',
		description: 'Direct static parser for PMX rigged models and VMD motion tracks',
		extensions: ['pmx', 'vmd'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'animation',
		loaderKey: 'expansion_pmx',
		readType: 'buffer',
		requiresExpansionCard: true,
		rigCapable: true,
	},
	{
		id: 'rbxmx',
		label: 'Roblox XML Model (.rbxmx) [Expansion Card]',
		description: 'Direct static parser for Roblox Studio XML parts, models, and Motor6D rigs',
		extensions: ['rbxmx'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'widgets',
		loaderKey: 'expansion_rbxmx',
		readType: 'text',
		requiresExpansionCard: true,
		rigCapable: true,
	},
	{
		id: 'maya',
		label: 'Autodesk Maya (.ma, .mb) [Expansion Card]',
		description: 'Static Maya ASCII (.ma) parser plus installed mayapy/mayabatch headless fallback for .mb',
		extensions: ['ma', 'mb'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'hub',
		loaderKey: 'expansion_maya_ascii',
		readType: 'buffer',
		requiresExpansionCard: true,
		rigCapable: true,
		nativeSoftware: 'maya',
	},
	{
		id: 'c4d',
		label: 'Cinema 4D (.c4d) [Expansion Card]',
		description: 'Static import via already-installed Cinema 4D (c4dpy) headless hook',
		extensions: ['c4d'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'hub',
		loaderKey: 'expansion_native_hook',
		readType: 'buffer',
		requiresExpansionCard: true,
		rigCapable: true,
		nativeSoftware: 'cinema4d',
	},
	{
		id: 'houdini',
		label: 'Houdini Scene (.hip, .hiplc, .hipnc) [Expansion Card]',
		description: 'Static import via already-installed Houdini (hython / hbatch) headless hook',
		extensions: ['hip', 'hiplc', 'hipnc'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'hub',
		loaderKey: 'expansion_native_hook',
		readType: 'buffer',
		requiresExpansionCard: true,
		nativeSoftware: 'houdini',
	},
	{
		id: 'max',
		label: 'Autodesk 3ds Max (.max) [Expansion Card]',
		description: 'Static import via already-installed 3ds Max (3dsmaxbatch.exe) headless hook',
		extensions: ['max'],
		category: 'Expansion Card Formats',
		group: 'expansion',
		icon: 'hub',
		loaderKey: 'expansion_native_hook',
		readType: 'buffer',
		requiresExpansionCard: true,
		rigCapable: true,
		nativeSoftware: 'max',
	},
] as const;

/**
 * All Export options exposed in File -> Export and Settings -> Advanced.
 */
export const EXPORT_FORMAT_OPTIONS: readonly ExportFormatOption[] = [
	{
		id: 'export_glb',
		label: 'glTF Binary (.glb)',
		description: 'Compact single-file glTF 2.0 binary with embedded textures',
		extension: 'glb',
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'view_in_ar',
		exporterKey: 'glb',
		isBinary: true,
	},
	{
		id: 'export_gltf',
		label: 'glTF JSON (.gltf)',
		description: 'Human-readable glTF 2.0 JSON scene file',
		extension: 'gltf',
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'code',
		exporterKey: 'gltf',
		isBinary: false,
	},
	{
		id: 'export_usdz',
		label: 'USDZ Archive (.usdz)',
		description: 'Universal Scene Description archive for Apple AR, Blender, and USD pipelines',
		extension: 'usdz',
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'layers',
		exporterKey: 'usdz',
		isBinary: true,
	},
	{
		id: 'export_obj',
		label: 'Wavefront OBJ (Importawhere) (.obj)',
		description: 'Clean Three.js Wavefront OBJ export with configurable scale',
		extension: 'obj',
		category: 'General 3D & Scenes',
		group: 'core',
		icon: 'category',
		exporterKey: 'obj',
		isBinary: false,
	},
	{
		id: 'export_stl_binary',
		label: 'STL Binary (.stl)',
		description: 'Compact binary STL mesh for 3D printing slicers',
		extension: 'stl',
		category: '3D Printing & Scans',
		group: 'printing',
		icon: 'precision_manufacturing',
		exporterKey: 'stl_binary',
		isBinary: true,
	},
	{
		id: 'export_stl_ascii',
		label: 'STL ASCII (.stl)',
		description: 'Legacy plain-text STL format for older CAD/slicer tools',
		extension: 'stl',
		category: 'Legacy',
		group: 'printing',
		isLegacy: true,
		icon: 'history',
		exporterKey: 'stl_ascii',
		isBinary: false,
	},
	{
		id: 'export_ply_binary',
		label: 'PLY Binary (.ply)',
		description: 'Compact binary Polygon File Format export',
		extension: 'ply',
		category: '3D Printing & Scans',
		group: 'printing',
		icon: 'grain',
		exporterKey: 'ply_binary',
		isBinary: true,
	},
	{
		id: 'export_ply_ascii',
		label: 'PLY ASCII (.ply)',
		description: 'Legacy plain-text PLY export',
		extension: 'ply',
		category: 'Legacy',
		group: 'printing',
		isLegacy: true,
		icon: 'history',
		exporterKey: 'ply_ascii',
		isBinary: false,
	},
	{
		id: 'export_three_json',
		label: 'Three.js Object JSON (.json)',
		description: 'Legacy Three.js ObjectLoader JSON representation',
		extension: 'json',
		category: 'Legacy',
		group: 'legacy',
		isLegacy: true,
		icon: 'data_object',
		exporterKey: 'three_json',
		isBinary: false,
	},
] as const;

/** Internal lookup map from lowercase extension -> FormatDescriptor */
const FORMAT_BY_EXTENSION = new Map<string, FormatDescriptor>();
for (const opt of IMPORT_FORMAT_OPTIONS) {
	for (const ext of opt.extensions) {
		// Text extensions within mixed options (e.g. .gltf, .usda, .ma) use text readType
		const resolvedReadType: 'buffer' | 'text' =
			ext === 'gltf' || ext === 'usda' || ext === 'ma' ? 'text' : opt.readType;

		// Split .vmd and .mb to their dedicated loader keys while keeping one clean menu option
		let resolvedLoaderKey: LoaderKey = opt.loaderKey;
		if (ext === 'vmd') {
			resolvedLoaderKey = 'expansion_vmd';
		} else if (ext === 'mb') {
			resolvedLoaderKey = 'expansion_native_hook';
		}

		FORMAT_BY_EXTENSION.set(ext, {
			extension: ext,
			optionId: opt.id,
			label: opt.label,
			category: opt.category,
			loaderKey: resolvedLoaderKey,
			readType: resolvedReadType,
			requiresExpansionCard: opt.requiresExpansionCard,
			rigCapable: opt.rigCapable,
			nativeSoftware: opt.nativeSoftware,
		});
	}
}

/**
 * Resolves a filename or path to its matching FormatDescriptor.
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
 * Looks up the parent ImportFormatOption by its option ID.
 */
export function getImportOptionById(id: string): ImportFormatOption | undefined {
	return IMPORT_FORMAT_OPTIONS.find((opt) => opt.id === id);
}
