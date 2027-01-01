/**
 * Importawhere v0.3.0 — Universal Selective 3D Importer & Exporter for Blockbench
 *
 * Plugin Entry Point (`src/index.ts`):
 * - Strictly static importer/exporter (no live file watching or auto-sync)
 * - Registers per-format Import options in File -> Import (or under an Importawhere submenu)
 * - Registers per-format Export options in File -> Export (GLB, GLTF, USDZ, OBJ, STL, PLY, JSON)
 * - Loads installed `.card` Expansion Card archives from `<BlockbenchUserData>/importawhere/cards/`
 *   on Desktop, gracefully disabling local card execution on Web/Mobile
 * - Registers Importawhere Settings (Options tab + Advanced tab + Expansion Card tab)
 *   in File -> Preferences, Tools, and synced native Blockbench Settings
 */

import {
	getFormatForFilename,
	getImportOptionById,
	type ExportFormatOption,
	type ImportFormatOption,
} from './formats';
import {
	getEnabledExportOptions,
	getEnabledImportExtensions,
	getEnabledImportOptions,
	isImportOptionEnabled,
	loadSettings,
	saveSettings,
	type ImportawhereSettings,
} from './settings';
import {
	collectInspectableNodes,
	parseWithThreeLoader,
} from './loaders/loader_dispatcher';
import { exportProjectWithOption } from './exporters/export_dispatcher';
import { openSelectiveImportDialog } from './ui/import_dialog';
import { openImportawhereSettingsDialog } from './ui/settings_dialog';
import {
	clearLoadedExpansionCards,
	getExpansionFileHandler,
	IMPORTER_VERSION,
	loadInstalledExpansionCards,
	showExpansionCardRequiredDialog,
	type ExpansionImportContext,
} from './expansion/card_loader';
import type { BlockbenchFileResult } from './types/blockbench_shim';

const PLUGIN_ID = 'importawhere';
const DRAG_HANDLER_ID = 'importawhere_drag_import';
const IMPORT_SUBMENU_ID = 'importawhere_import_submenu';
const EXPORT_SUBMENU_ID = 'importawhere_export_submenu';

let settings: ImportawhereSettings = loadSettings();
let dynamicActions: Action[] = [];
let staticActions: Action[] = [];
let nativeSettings: Setting[] = [];
let isSyncingNativeSettings = false;

/**
 * Processes a single file returned by Blockbench.import or drag-and-drop.
 * Routes Expansion Card formats to the loaded `.card` handler (or prompts the
 * user to install `expansion.001.card` if missing) and all built-in formats to
 * the Three.js loader dispatcher.
 */
async function handleImportedFile(file: BlockbenchFileResult): Promise<void> {
	const format = getFormatForFilename(file.name);
	if (!format) {
		Blockbench.showQuickMessage(`Importawhere: Unsupported file "${file.name}"`, 2500);
		return;
	}

	const parentOption = getImportOptionById(format.optionId);
	if (parentOption && !isImportOptionEnabled(parentOption, settings)) {
		Blockbench.showQuickMessage(
			`Importawhere: ${parentOption.label} is disabled in Importawhere Settings`,
			2800
		);
		return;
	}

	if (format.requiresExpansionCard) {
		const cardHandler = getExpansionFileHandler(format.loaderKey);
		if (!cardHandler) {
			showExpansionCardRequiredDialog(file.name);
			return;
		}

		const ctx: ExpansionImportContext = {
			file,
			format,
			settings,
			updateSettings(mutator) {
				mutator(settings);
				saveSettings(settings);
				syncNativeSettingsFromState();
			},
			async parseGlbBuffer(fileName, buffer) {
				const glbFormat = getFormatForFilename('expansion_export.glb');
				if (!glbFormat) {
					throw new Error('Built-in GLB format descriptor not found.');
				}
				return parseWithThreeLoader(fileName, glbFormat, buffer);
			},
			openSelectiveImport(parsed) {
				openSelectiveImportDialog(parsed, settings);
			},
			collectNodes: collectInspectableNodes,
		};

		try {
			await cardHandler(ctx);
		} catch (err) {
			console.error(`[Importawhere] Expansion Card import error (${file.name}):`, err);
			Blockbench.showMessageBox({
				title: 'Importawhere Expansion Card Error',
				message: err instanceof Error ? err.message : String(err),
			});
		}
		return;
	}

	try {
		const parsed = await parseWithThreeLoader(file.name, format, file.content);
		openSelectiveImportDialog(parsed, settings);
	} catch (err) {
		console.error(`[Importawhere] Failed to parse ${file.name}:`, err);
		Blockbench.showMessageBox({
			title: 'Importawhere Parse Error',
			message: `Could not import "${file.name}" (${format.label}):\n${err instanceof Error ? err.message : String(err)}`,
		});
	}
}

/**
 * Opens a Blockbench file picker pre-filtered to one specific Import format option.
 */
function triggerSingleFormatImport(option: ImportFormatOption): void {
	Blockbench.import(
		{
			resource_id: `importawhere_${option.id}`,
			type: option.label,
			extensions: [...option.extensions],
			readtype: option.readType,
			multiple: false,
		},
		(files) => {
			if (files && files.length > 0) {
				void handleImportedFile(files[0] as unknown as BlockbenchFileResult);
			}
		}
	);
}

/**
 * Opens the catch-all file picker filtered to all currently enabled Import extensions.
 */
function triggerUniversalImportDialog(): void {
	const enabledExts = getEnabledImportExtensions(settings, true);
	if (enabledExts.length === 0) {
		Blockbench.showQuickMessage('Importawhere: All import formats are disabled in Settings', 2500);
		return;
	}

	Blockbench.import(
		{
			resource_id: 'importawhere_any',
			type: 'Importawhere (Any Enabled 3D Format)',
			extensions: enabledExts,
			readtype: 'buffer',
			multiple: false,
		},
		(files) => {
			if (files && files.length > 0) {
				void handleImportedFile(files[0] as unknown as BlockbenchFileResult);
			}
		}
	);
}

/**
 * Runs an Export option safely with user-facing error handling.
 */
async function triggerSingleFormatExport(option: ExportFormatOption): Promise<void> {
	try {
		await exportProjectWithOption(option, settings.defaultExportScale);
	} catch (err) {
		console.error(`[Importawhere] Export failed (${option.id}):`, err);
		Blockbench.showMessageBox({
			title: 'Importawhere Export Error',
			message: `Could not export ${option.label}:\n${err instanceof Error ? err.message : String(err)}`,
		});
	}
}

/**
 * Safely clears all dynamically registered import/export actions and submenus.
 */
function clearDynamicMenuItems(): void {
	for (const action of dynamicActions) {
		action.delete();
	}
	dynamicActions = [];

	// Remove submenus if they were previously added
	const fileMenu = MenuBar.menus.file as unknown as {
		removeAction?: (path: string) => void;
	};
	try {
		fileMenu?.removeAction?.(`import.${IMPORT_SUBMENU_ID}`);
		fileMenu?.removeAction?.(`export.${EXPORT_SUBMENU_ID}`);
	} catch {
		// Ignore if submenu was not currently mounted
	}
}

/**
 * Rebuilds File -> Import, File -> Export, and drag-and-drop handlers to match
 * the active Importawhere settings immediately without requiring a restart.
 */
function syncMenusAndDragHandler(): void {
	clearDynamicMenuItems();

	const enabledImports = getEnabledImportOptions(settings);
	const enabledExports = getEnabledExportOptions(settings);

	// Build Import Actions
	const importActions: Action[] = [];
	if (settings.showUniversalImportAction && enabledImports.length > 0) {
		const anyAction = new Action('importawhere_import_any', {
			name: 'Importawhere (Any Enabled Format)...',
			description: 'Open file picker showing all enabled Importawhere formats',
			icon: 'view_in_ar',
			category: 'file',
			click: triggerUniversalImportDialog,
		});
		importActions.push(anyAction);
		dynamicActions.push(anyAction);
	}

	for (const opt of enabledImports) {
		const action = new Action(`importawhere_import_${opt.id}`, {
			name: `Import ${opt.label}`,
			description: opt.description,
			icon: opt.icon,
			category: 'file',
			click: () => triggerSingleFormatImport(opt),
		});
		importActions.push(action);
		dynamicActions.push(action);
	}

	// Build Export Actions
	const exportActions: Action[] = [];
	for (const opt of enabledExports) {
		const action = new Action(`importawhere_export_${opt.id}`, {
			name: `Export ${opt.label}`,
			description: opt.description,
			icon: opt.icon,
			category: 'file',
			click: () => {
				void triggerSingleFormatExport(opt);
			},
		});
		exportActions.push(action);
		dynamicActions.push(action);
	}

	// Mount into File -> Import and File -> Export
	if (settings.groupInSubmenu) {
		if (importActions.length > 0) {
			MenuBar.addAction(
				{
					id: IMPORT_SUBMENU_ID,
					name: 'Importawhere',
					icon: 'view_in_ar',
					children: importActions,
				} as unknown as Action,
				'file.import'
			);
		}
		if (exportActions.length > 0) {
			MenuBar.addAction(
				{
					id: EXPORT_SUBMENU_ID,
					name: 'Importawhere',
					icon: 'view_in_ar',
					children: exportActions,
				} as unknown as Action,
				'file.export'
			);
		}
	} else {
		for (const action of importActions) {
			MenuBar.addAction(action, 'file.import');
		}
		for (const action of exportActions) {
			MenuBar.addAction(action, 'file.export');
		}
	}

	// Sync Drag-and-Drop Handler to Enabled Extensions Only
	Blockbench.removeDragHandler(DRAG_HANDLER_ID);
	const dragExtensions = getEnabledImportExtensions(settings, false);
	if (dragExtensions.length > 0) {
		const dragCallback = ((files: BlockbenchFileResult[]) => {
			if (files && files.length > 0) {
				void handleImportedFile(files[0]);
			}
		}) as unknown as () => void;

		Blockbench.addDragHandler(
			DRAG_HANDLER_ID,
			{
				extensions: dragExtensions,
				readtype: 'buffer',
			},
			dragCallback
		);
	}
}

/**
 * Keeps Blockbench's native Preferences -> Settings toggles aligned with
 * changes made inside the Importawhere Settings dialog.
 */
function syncNativeSettingsFromState(): void {
	isSyncingNativeSettings = true;
	try {
		const byId = new Map(nativeSettings.map((s) => [s.id, s]));
		byId.get('importawhere_env_imports')?.set(settings.haveEnvironmentalImports);
		byId.get('importawhere_legacy_imports')?.set(settings.haveLegacyImportSupport);
		byId.get('importawhere_enable_exports')?.set(settings.enableExportOptions);
		byId.get('importawhere_group_submenu')?.set(settings.groupInSubmenu);
	} finally {
		isSyncingNativeSettings = false;
	}
}

/**
 * Applies a newly saved settings object from the tabbed Settings dialog.
 */
function applyUpdatedSettings(next: ImportawhereSettings): void {
	settings = next;
	syncNativeSettingsFromState();
	syncMenusAndDragHandler();
}

/**
 * Registers top-level toggles inside Blockbench's native Settings (accessible via
 * File -> Preferences -> Settings and the Plugin card) with live two-way sync.
 */
function registerNativeBlockbenchSettings(): void {
	const makeToggle = (
		id: string,
		name: string,
		description: string,
		key: 'haveEnvironmentalImports' | 'haveLegacyImportSupport' | 'enableExportOptions' | 'groupInSubmenu'
	): Setting => {
		return new Setting(id, {
			name,
			description,
			category: 'export',
			value: settings[key],
			onChange(value) {
				if (isSyncingNativeSettings) {
					return;
				}
				settings[key] = Boolean(value);
				saveSettings(settings);
				syncMenusAndDragHandler();
			},
		});
	};

	nativeSettings = [
		makeToggle(
			'importawhere_env_imports',
			'Importawhere: Have Environmental Imports',
			'Enable geographic and virtual world scene formats (.kmz, .wrl).',
			'haveEnvironmentalImports'
		),
		makeToggle(
			'importawhere_legacy_imports',
			'Importawhere: Have Legacy Import Support',
			'Enable older/retro formats (.3ds, .lwo, .wrl, .md2, Three.js .json, ASCII STL/PLY).',
			'haveLegacyImportSupport'
		),
		makeToggle(
			'importawhere_enable_exports',
			'Importawhere: Enable Export Options',
			'Show Importawhere export options in File -> Export.',
			'enableExportOptions'
		),
		makeToggle(
			'importawhere_group_submenu',
			'Importawhere: Group Formats in Submenu',
			'Collapse Importawhere options into a single submenu inside File -> Import and File -> Export.',
			'groupInSubmenu'
		),
	];
}

const PluginRegistry = Plugin as unknown as PluginStatic;

PluginRegistry.register(PLUGIN_ID, {
	title: 'Importawhere',
	author: 'Kate-alt-69',
	icon: 'view_in_ar',
	description: 'Universal static selective 3D importer & exporter for Blockbench with Smart Texture Downscaler, AutoImportRig & Animation Importer, Expansion Card slot, and tabbed Settings.',
	version: IMPORTER_VERSION,
	variant: 'both',
	min_version: '4.10.0',
	tags: ['Importer', 'Exporter', 'Mesh'],

	onload() {
		settings = loadSettings();
		registerNativeBlockbenchSettings();

		// Add dedicated Settings dialog trigger in both File -> Preferences and Tools
		const openSettingsAction = new Action('importawhere_open_settings', {
			name: 'Importawhere Settings...',
			description: 'Configure Importawhere Options, Texture Downscaler, AutoImportRig, Advanced formats, and Expansion Card',
			icon: 'tune',
			category: 'tools',
			click: () => openImportawhereSettingsDialog(settings, applyUpdatedSettings),
		});
		MenuBar.addAction(openSettingsAction, 'file.preferences');
		MenuBar.addAction(openSettingsAction, 'tools');
		staticActions.push(openSettingsAction);

		syncMenusAndDragHandler();

		// Load installed Expansion Card archive (if present on Desktop)
		void loadInstalledExpansionCards();
	},

	onunload() {
		clearDynamicMenuItems();
		clearLoadedExpansionCards();
		for (const action of staticActions) {
			action.delete();
		}
		staticActions = [];
		for (const setting of nativeSettings) {
			setting.delete();
		}
		nativeSettings = [];
		Blockbench.removeDragHandler(DRAG_HANDLER_ID);
	},
});
