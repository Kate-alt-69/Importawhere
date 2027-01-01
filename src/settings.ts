/**
 * Persistent Plugin Settings & Filtering Logic (v0.3.0)
 *
 * Manages high-level category switches (Options tab), Texture Downscaler
 * thresholds, AutoImportRig preferences, granular per-format overrides
 * (Advanced tab), and Expansion Card / native software executable paths.
 * Persisted to Blockbench's localStorage with automatic migration from v0.2.0.
 */

import {
	EXPORT_FORMAT_OPTIONS,
	IMPORT_FORMAT_OPTIONS,
	type ExportFormatOption,
	type ImportFormatOption,
	type NativeSoftwareKey,
} from './formats';

const STORAGE_KEY = 'importawhere_settings_v3';
const LEGACY_STORAGE_KEY = 'importawhere_settings_v2';

/** Controls how Importawhere responds when a model contains skeletal rig data */
export type RigImportBehavior = 'prompt' | 'always' | 'never';

/** Resampling filter applied by the Smart Texture Downscaler */
export type TextureResamplingMode = 'smooth' | 'crisp';

export interface ImportawhereSettings {
	// --- Options Tab (Category & Behavior Switches) ---
	haveEnvironmentalImports: boolean;
	haveLegacyImportSupport: boolean;
	havePrintingFormats: boolean;
	haveVoxelFormats: boolean;
	haveAnimation2DFormats: boolean;
	haveExpansionCardFormats: boolean;
	enableExportOptions: boolean;
	groupInSubmenu: boolean;
	showUniversalImportAction: boolean;
	defaultImportScale: number;
	defaultExportScale: number;

	// --- Smart Texture Downscaler Controls ---
	textureDownscalePromptEnabled: boolean;
	textureMaxDimensionThreshold: number;
	textureDefaultResampling: TextureResamplingMode;

	// --- AutoImportRig & Animation Controls ---
	rigImportBehavior: RigImportBehavior;
	importAnimationsWithRig: boolean;

	// --- Expansion Card Native Software Executable Paths ---
	softwareExecutablePaths: Record<NativeSoftwareKey, string>;

	// --- Advanced Tab (Per-Option Individual Overrides) ---
	enabledImports: Record<string, boolean>;
	enabledExports: Record<string, boolean>;
}

/**
 * Produces a fresh default settings object with every format enabled
 * and sensible v0.3.0 defaults for textures, rigs, and Expansion Card hooks.
 */
export function createDefaultSettings(): ImportawhereSettings {
	const enabledImports: Record<string, boolean> = {};
	for (const opt of IMPORT_FORMAT_OPTIONS) {
		enabledImports[opt.id] = true;
	}

	const enabledExports: Record<string, boolean> = {};
	for (const opt of EXPORT_FORMAT_OPTIONS) {
		enabledExports[opt.id] = true;
	}

	return {
		haveEnvironmentalImports: true,
		haveLegacyImportSupport: true,
		havePrintingFormats: true,
		haveVoxelFormats: true,
		haveAnimation2DFormats: true,
		haveExpansionCardFormats: true,
		enableExportOptions: true,
		groupInSubmenu: false,
		showUniversalImportAction: true,
		defaultImportScale: 16,
		defaultExportScale: 16,
		textureDownscalePromptEnabled: true,
		textureMaxDimensionThreshold: 1024,
		textureDefaultResampling: 'smooth',
		rigImportBehavior: 'prompt',
		importAnimationsWithRig: true,
		softwareExecutablePaths: {
			blender: '',
			cinema4d: '',
			houdini: '',
			maya: '',
			max: '',
		},
		enabledImports,
		enabledExports,
	};
}

/**
 * Loads saved settings from localStorage (migrating v0.2.0 settings when present)
 * and merges with defaults so newly added v0.3.0 fields initialize cleanly.
 */
export function loadSettings(): ImportawhereSettings {
	const defaults = createDefaultSettings();
	try {
		const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
		if (!raw) {
			return defaults;
		}
		const parsed = JSON.parse(raw) as Partial<ImportawhereSettings> & {
			haveCompanionBridge?: boolean;
		};

		// Migrate v0.2.0 `haveCompanionBridge` toggle into `haveExpansionCardFormats`
		const migratedExpansionToggle =
			parsed.haveExpansionCardFormats !== undefined
				? parsed.haveExpansionCardFormats
				: parsed.haveCompanionBridge !== undefined
					? parsed.haveCompanionBridge
					: defaults.haveExpansionCardFormats;

		return {
			...defaults,
			...parsed,
			haveExpansionCardFormats: migratedExpansionToggle,
			softwareExecutablePaths: {
				...defaults.softwareExecutablePaths,
				...(parsed.softwareExecutablePaths ?? {}),
			},
			enabledImports: {
				...defaults.enabledImports,
				...(parsed.enabledImports ?? {}),
			},
			enabledExports: {
				...defaults.enabledExports,
				...(parsed.enabledExports ?? {}),
			},
		};
	} catch (err) {
		console.warn('[Importawhere] Failed to parse stored settings; reverting to defaults.', err);
		return defaults;
	}
}

/**
 * Persists the current settings object to localStorage under the v0.3.0 key.
 */
export function saveSettings(settings: ImportawhereSettings): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
	} catch (err) {
		console.error('[Importawhere] Failed to save settings:', err);
	}
}

/**
 * Returns a human-readable reason if a top-level Options toggle currently blocks
 * an Import format, or null if allowed at the category level.
 */
export function getImportCategoryBlockReason(
	option: ImportFormatOption,
	settings: ImportawhereSettings
): string | null {
	if (option.isEnvironmental && !settings.haveEnvironmentalImports) {
		return 'Disabled by Environmental Imports toggle';
	}
	if (option.isLegacy && !settings.haveLegacyImportSupport) {
		return 'Disabled by Legacy Import Support toggle';
	}
	if (option.group === 'printing' && !settings.havePrintingFormats) {
		return 'Disabled by 3D Printing & Scans toggle';
	}
	if (option.group === 'voxel' && !settings.haveVoxelFormats) {
		return 'Disabled by Voxel & Brick toggle';
	}
	if (option.group === 'anim2d' && !settings.haveAnimation2DFormats) {
		return 'Disabled by Animation & 2D toggle';
	}
	if (option.group === 'expansion' && !settings.haveExpansionCardFormats) {
		return 'Disabled by Expansion Card Formats toggle';
	}
	return null;
}

/**
 * Returns true if an Import option should appear in File -> Import and drag-and-drop.
 */
export function isImportOptionEnabled(
	option: ImportFormatOption,
	settings: ImportawhereSettings
): boolean {
	if (getImportCategoryBlockReason(option, settings) !== null) {
		return false;
	}
	return settings.enabledImports[option.id] !== false;
}

/**
 * Returns a human-readable reason if a top-level Options toggle currently blocks
 * an Export format, or null if allowed at the category level.
 */
export function getExportCategoryBlockReason(
	option: ExportFormatOption,
	settings: ImportawhereSettings
): string | null {
	if (!settings.enableExportOptions) {
		return 'Disabled by Enable Export Options toggle';
	}
	if (option.isLegacy && !settings.haveLegacyImportSupport) {
		return 'Disabled by Legacy Import Support toggle';
	}
	if (option.group === 'printing' && !settings.havePrintingFormats) {
		return 'Disabled by 3D Printing & Scans toggle';
	}
	return null;
}

/**
 * Returns true if an Export option should appear in File -> Export.
 */
export function isExportOptionEnabled(
	option: ExportFormatOption,
	settings: ImportawhereSettings
): boolean {
	if (getExportCategoryBlockReason(option, settings) !== null) {
		return false;
	}
	return settings.enabledExports[option.id] !== false;
}

/**
 * Returns all currently enabled Import format options.
 */
export function getEnabledImportOptions(settings: ImportawhereSettings): ImportFormatOption[] {
	return IMPORT_FORMAT_OPTIONS.filter((opt) => isImportOptionEnabled(opt, settings));
}

/**
 * Returns all currently enabled Export format options.
 */
export function getEnabledExportOptions(settings: ImportawhereSettings): ExportFormatOption[] {
	return EXPORT_FORMAT_OPTIONS.filter((opt) => isExportOptionEnabled(opt, settings));
}

/**
 * Returns every unique file extension currently enabled for importing.
 * Set `includeJson = false` for global drag-and-drop so native Minecraft JSON models stay intact.
 */
export function getEnabledImportExtensions(
	settings: ImportawhereSettings,
	includeJson = true
): string[] {
	const extSet = new Set<string>();
	for (const opt of getEnabledImportOptions(settings)) {
		for (const ext of opt.extensions) {
			if (!includeJson && ext === 'json') {
				continue;
			}
			extSet.add(ext);
		}
	}
	return Array.from(extSet);
}
