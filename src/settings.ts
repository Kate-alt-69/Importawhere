/**
 * Persistent Plugin Settings & Filtering Logic
 *
 * Manages both high-level category switches (Options tab) and granular
 * per-format overrides (Advanced tab), persisted to Blockbench's localStorage
 * and synced with native Blockbench `Setting` entries.
 */

import {
	EXPORT_FORMAT_OPTIONS,
	IMPORT_FORMAT_OPTIONS,
	type ExportFormatOption,
	type ImportFormatOption,
} from './formats';

const STORAGE_KEY = 'importawhere_settings_v2';

export interface ImportawhereSettings {
	// --- Options Tab (Category & Behavior Switches) ---
	haveEnvironmentalImports: boolean;
	haveLegacyImportSupport: boolean;
	havePrintingFormats: boolean;
	haveVoxelFormats: boolean;
	haveAnimation2DFormats: boolean;
	haveCompanionBridge: boolean;
	enableExportOptions: boolean;
	groupInSubmenu: boolean;
	showUniversalImportAction: boolean;
	defaultImportScale: number;
	defaultExportScale: number;

	// --- Advanced Tab (Per-Option Individual Overrides) ---
	enabledImports: Record<string, boolean>;
	enabledExports: Record<string, boolean>;
}

/**
 * Produces a fresh default settings object with every format enabled.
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
		haveCompanionBridge: true,
		enableExportOptions: true,
		groupInSubmenu: false,
		showUniversalImportAction: true,
		defaultImportScale: 16,
		defaultExportScale: 16,
		enabledImports,
		enabledExports,
	};
}

/**
 * Loads saved settings from localStorage and merges with defaults so newly
 * added formats always initialize cleanly.
 */
export function loadSettings(): ImportawhereSettings {
	const defaults = createDefaultSettings();
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) {
			return defaults;
		}
		const parsed = JSON.parse(raw) as Partial<ImportawhereSettings>;
		return {
			...defaults,
			...parsed,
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
 * Persists the current settings object to localStorage.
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
	if (option.group === 'companion' && !settings.haveCompanionBridge) {
		return 'Disabled by Companion Bridge toggle';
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
