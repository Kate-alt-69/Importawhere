/**
 * Importawhere — Universal Selective 3D Importer for Blockbench
 *
 * Plugin Entry Point:
 * - Registers the plugin under ID `importawhere` (snake_case per store rules)
 * - Adds a `File -> Import -> Importawhere (Universal 3D)...` action
 * - Registers a drag-and-drop handler for all supported 3D extensions
 * - Routes native DCC project files (like `.blend`) to the optional local companion bridge
 */

import {
	getAllExtensions,
	getFormatForFilename,
	SUPPORTED_FORMATS,
} from './formats';
import { parseWithThreeLoader } from './loaders/loader_dispatcher';
import { openSelectiveImportDialog } from './ui/import_dialog';
import {
	checkCompanionHealth,
	extractSelectedViaCompanion,
	inspectProjectViaCompanion,
	showCompanionRequiredDialog,
} from './bridge/companion_client';

const PLUGIN_ID = 'importawhere';
const DRAG_HANDLER_ID = 'importawhere_drag_import';

let importAction: Action | null = null;
let companionAction: Action | null = null;

/**
 * Handles importing a native project file (e.g., `.blend`) via the local companion app.
 * Step 1: Ask companion for the object manifest (JSON).
 * Step 2: Let user pick which objects to extract.
 * Step 3: Receive `.glb` bytes and pass them through the standard Three.js GLTF pipeline.
 */
async function handleCompanionProjectImport(filePath: string, fileName: string): Promise<void> {
	const online = await checkCompanionHealth();
	if (!online) {
		showCompanionRequiredDialog(fileName);
		return;
	}

	try {
		const manifest = await inspectProjectViaCompanion(filePath);
		const objectNames = manifest.items
			.filter((item) => item.type === 'MESH' || item.type === 'ARMATURE')
			.map((item) => item.name);

		if (objectNames.length === 0) {
			Blockbench.showQuickMessage(`No importable objects found in ${fileName}`, 2500);
			return;
		}

		// Extract selected objects as GLB and reuse our selective Blockbench picker
		const glbBuffer = await extractSelectedViaCompanion(filePath, objectNames);
		const glbFormat = getFormatForFilename('bridge.glb');
		if (!glbFormat) {
			return;
		}
		const parsed = await parseWithThreeLoader(fileName, glbFormat, glbBuffer);
		openSelectiveImportDialog(parsed);
	} catch (err) {
		console.error('[Importawhere] Companion import error:', err);
		Blockbench.showMessageBox({
			title: 'Importawhere Companion Error',
			message: err instanceof Error ? err.message : String(err),
		});
	}
}

/**
 * Processes a single file returned by Blockbench.import or drag-and-drop.
 */
async function handleImportedFile(file: Filesystem.FileResult): Promise<void> {
	const format = getFormatForFilename(file.name);
	if (!format) {
		Blockbench.showQuickMessage(`Importawhere: Unsupported file "${file.name}"`, 2500);
		return;
	}

	if (format.requiresCompanion) {
		await handleCompanionProjectImport(file.path, file.name);
		return;
	}

	try {
		const parsed = await parseWithThreeLoader(file.name, format, file.content as ArrayBuffer | string);
		openSelectiveImportDialog(parsed);
	} catch (err) {
		console.error(`[Importawhere] Failed to parse ${file.name}:`, err);
		Blockbench.showMessageBox({
			title: 'Importawhere Parse Error',
			message: `Could not import "${file.name}" (${format.label}):\n${err instanceof Error ? err.message : String(err)}`,
		});
	}
}

/**
 * Opens the unified file chooser dialog for all Importawhere-supported formats.
 */
function triggerUniversalImportDialog(): void {
	Blockbench.import(
		{
			resource_id: 'importawhere_model',
			type: '3D Model / Scene (Importawhere)',
			extensions: getAllExtensions(true),
			readtype: 'buffer',
			multiple: false,
		},
		(files) => {
			if (files && files.length > 0) {
				void handleImportedFile(files[0]);
			}
		}
	);
}

/**
 * Displays a quick summary of all supported formats and companion bridge status.
 */
async function showCompanionStatusDialog(): Promise<void> {
	const online = await checkCompanionHealth();
	const statusLabel = online
		? '<span style="color:#4caf50;font-weight:bold;">Connected (localhost:47291)</span>'
		: '<span style="color:#f44336;font-weight:bold;">Not Running</span>';

	const formatCount = SUPPORTED_FORMATS.filter((f) => !f.requiresCompanion).length;

	new Dialog({
		id: 'importawhere_status',
		title: 'Importawhere — Status & Formats',
		lines: [
			`<p><strong>Built-in Three.js Formats:</strong> ${formatCount} extensions active</p>`,
			`<p><strong>Local Companion Bridge (.blend):</strong> ${statusLabel}</p>`,
		],
		buttons: ['OK'],
	}).show();
}

Plugin.register(PLUGIN_ID, {
	title: 'Importawhere',
	author: 'Kate-alt-69',
	icon: 'view_in_ar',
	description: 'Universal selective 3D importer for Blockbench supporting Collada, USD/USDZ, 3DS, LWO, VRML, STL, PLY, 3MF, AMF, VOX, LDraw, MD2, KMZ, BVH, SVG, GLB, FBX, OBJ, plus optional .blend companion bridge.',
	version: '0.1.0',
	variant: 'both',
	min_version: '4.10.0',
	tags: ['Importer', 'Mesh', 'Utility'],

	onload() {
		// Register File -> Import menu action
		importAction = new Action('importawhere_import', {
			name: 'Importawhere (Universal 3D)...',
			description: 'Selectively import meshes, voxels, vectors, or skeletons from 18+ 3D formats',
			icon: 'view_in_ar',
			category: 'file',
			click: triggerUniversalImportDialog,
		});
		MenuBar.addAction(importAction, 'file.import');

		// Register status & companion bridge check under Tools
		companionAction = new Action('importawhere_status', {
			name: 'Importawhere Status & Bridge',
			description: 'Check supported formats and optional .blend companion bridge status',
			icon: 'hub',
			category: 'tools',
			click: () => {
				void showCompanionStatusDialog();
			},
		});
		MenuBar.addAction(companionAction, 'tools');

		// Register drag-and-drop support (excluding .json so native Minecraft models stay untouched)
		Blockbench.addDragHandler(
			DRAG_HANDLER_ID,
			{
				extensions: getAllExtensions(false),
				readtype: 'buffer',
			},
			(files) => {
				if (files && files.length > 0) {
					void handleImportedFile(files[0]);
				}
			}
		);
	},

	onunload() {
		importAction?.delete();
		importAction = null;
		companionAction?.delete();
		companionAction = null;
		Blockbench.removeDragHandler(DRAG_HANDLER_ID);
	},
});
