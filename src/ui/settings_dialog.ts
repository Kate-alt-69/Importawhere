/**
 * Importawhere Settings Dialog (Tabbed UI)
 *
 * Provides three dedicated tabs inside a clean Blockbench Dialog:
 * 1. Options  — Category switches (Have Environmental Imports, Have Legacy Import Support,
 *               Printing, Voxel, Animation/2D, Export master toggle, Submenu grouping, scale).
 * 2. Advanced — Granular per-format checkboxes to disable or enable every single Import
 *               and Export option individually, with live category-override indicators.
 * 3. Bridge   — Live Companion Bridge health status and GitHub Releases link.
 */

import {
	EXPORT_FORMAT_OPTIONS,
	IMPORT_FORMAT_OPTIONS,
} from '../formats';
import {
	createDefaultSettings,
	getExportCategoryBlockReason,
	getImportCategoryBlockReason,
	saveSettings,
	type ImportawhereSettings,
} from '../settings';
import {
	checkCompanionHealth,
	COMPANION_DEFAULT_URL,
	COMPANION_DOWNLOAD_URL,
} from '../bridge/companion_client';

type SettingsTabId = 'options' | 'advanced' | 'bridge';

/**
 * Escapes HTML special characters for safe rendering inside dialog markup.
 */
function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * Renders one option row for the Options tab.
 */
function renderOptionRow(
	id: string,
	label: string,
	description: string,
	checked: boolean
): string {
	return `
		<label style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:8px 10px;border-bottom:1px solid var(--color-border);cursor:pointer;">
			<span>
				<div style="font-weight:600;">${escapeHtml(label)}</div>
				<div style="font-size:0.84em;opacity:0.75;margin-top:2px;">${escapeHtml(description)}</div>
			</span>
			<input type="checkbox" id="${id}" ${checked ? 'checked' : ''} style="margin-top:4px;transform:scale(1.1);" />
		</label>
	`;
}

/**
 * Builds the HTML list of individual Import and Export toggles for the Advanced tab.
 */
function renderAdvancedListHtml(draft: ImportawhereSettings, filterText: string): string {
	const query = filterText.trim().toLowerCase();

	const importRows = IMPORT_FORMAT_OPTIONS
		.filter((opt) => {
			if (!query) {
				return true;
			}
			return (
				opt.label.toLowerCase().includes(query)
				|| opt.category.toLowerCase().includes(query)
				|| opt.extensions.some((e) => e.includes(query))
			);
		})
		.map((opt) => {
			const checked = draft.enabledImports[opt.id] !== false;
			const blockReason = getImportCategoryBlockReason(opt, draft);
			const tags: string[] = [];
			if (opt.isEnvironmental) {
				tags.push('Environmental');
			}
			if (opt.isLegacy) {
				tags.push('Legacy');
			}
			if (tags.length === 0) {
				tags.push(opt.category);
			}
			const badgeHtml = tags
				.map((t) => `<span style="font-size:0.76em;padding:1px 6px;border-radius:3px;background:var(--color-button);opacity:0.85;">${escapeHtml(t)}</span>`)
				.join(' ');
			const overrideNote = blockReason
				? `<div style="font-size:0.78em;color:#ff9800;margin-top:2px;">${escapeHtml(blockReason)}</div>`
				: '';

			return `
				<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 10px;border-bottom:1px solid var(--color-border);cursor:pointer;${blockReason ? 'opacity:0.6;' : ''}">
					<span style="display:flex;align-items:flex-start;gap:8px;">
						<input type="checkbox" class="iw-adv-import-cb" data-id="${escapeHtml(opt.id)}" ${checked ? 'checked' : ''} style="margin-top:3px;" />
						<span>
							<div>${escapeHtml(opt.label)}</div>
							${overrideNote}
						</span>
					</span>
					<span style="display:flex;gap:4px;flex-shrink:0;">${badgeHtml}</span>
				</label>
			`;
		})
		.join('');

	const exportRows = EXPORT_FORMAT_OPTIONS
		.filter((opt) => {
			if (!query) {
				return true;
			}
			return (
				opt.label.toLowerCase().includes(query)
				|| opt.category.toLowerCase().includes(query)
				|| opt.extension.includes(query)
			);
		})
		.map((opt) => {
			const checked = draft.enabledExports[opt.id] !== false;
			const blockReason = getExportCategoryBlockReason(opt, draft);
			const tag = opt.isLegacy ? 'Legacy' : opt.category;
			const overrideNote = blockReason
				? `<div style="font-size:0.78em;color:#ff9800;margin-top:2px;">${escapeHtml(blockReason)}</div>`
				: '';

			return `
				<label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 10px;border-bottom:1px solid var(--color-border);cursor:pointer;${blockReason ? 'opacity:0.6;' : ''}">
					<span style="display:flex;align-items:flex-start;gap:8px;">
						<input type="checkbox" class="iw-adv-export-cb" data-id="${escapeHtml(opt.id)}" ${checked ? 'checked' : ''} style="margin-top:3px;" />
						<span>
							<div>${escapeHtml(opt.label)}</div>
							${overrideNote}
						</span>
					</span>
					<span style="font-size:0.76em;padding:1px 6px;border-radius:3px;background:var(--color-button);opacity:0.85;flex-shrink:0;">${escapeHtml(tag)}</span>
				</label>
			`;
		})
		.join('');

	return `
		<div style="margin-bottom:12px;">
			<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
				<strong>Import Options (${IMPORT_FORMAT_OPTIONS.length})</strong>
				<span style="display:flex;gap:6px;">
					<button type="button" id="iw-adv-imp-all" style="padding:2px 8px;font-size:0.85em;">Enable All</button>
					<button type="button" id="iw-adv-imp-none" style="padding:2px 8px;font-size:0.85em;">Disable All</button>
				</span>
			</div>
			<div style="max-height:175px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;">
				${importRows || '<div style="padding:10px;opacity:0.7;">No matching import formats.</div>'}
			</div>
		</div>
		<div>
			<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
				<strong>Export Options (${EXPORT_FORMAT_OPTIONS.length})</strong>
				<span style="display:flex;gap:6px;">
					<button type="button" id="iw-adv-exp-all" style="padding:2px 8px;font-size:0.85em;">Enable All</button>
					<button type="button" id="iw-adv-exp-none" style="padding:2px 8px;font-size:0.85em;">Disable All</button>
				</span>
			</div>
			<div style="max-height:150px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;">
				${exportRows || '<div style="padding:10px;opacity:0.7;">No matching export formats.</div>'}
			</div>
		</div>
	`;
}

/**
 * Opens the multi-tab Importawhere Settings dialog.
 * Calls `onApply` with the updated settings when the user clicks Save & Apply.
 */
export function openImportawhereSettingsDialog(
	currentSettings: ImportawhereSettings,
	onApply: (next: ImportawhereSettings) => void
): void {
	// Deep-copy settings into a mutable draft so Cancel leaves live settings untouched
	let draft: ImportawhereSettings = {
		...currentSettings,
		enabledImports: { ...currentSettings.enabledImports },
		enabledExports: { ...currentSettings.enabledExports },
	};
	let activeTab: SettingsTabId = 'options';
	let filterQuery = '';

	const shellHtml = `
		<div id="iw-settings-root" style="user-select:none;">
			<div style="display:flex;gap:6px;border-bottom:2px solid var(--color-border);margin-bottom:12px;padding-bottom:8px;">
				<button type="button" class="iw-tab-btn" data-tab="options" style="padding:5px 14px;font-weight:600;">Options</button>
				<button type="button" class="iw-tab-btn" data-tab="advanced" style="padding:5px 14px;font-weight:600;">Advanced</button>
				<button type="button" class="iw-tab-btn" data-tab="bridge" style="padding:5px 14px;font-weight:600;">Bridge</button>
				<span style="flex:1;"></span>
				<button type="button" id="iw-reset-defaults" style="padding:5px 10px;font-size:0.85em;opacity:0.85;">Reset Defaults</button>
			</div>

			<div id="iw-panel-options"></div>

			<div id="iw-panel-advanced" style="display:none;">
				<div style="margin-bottom:10px;">
					<input type="text" id="iw-adv-search" placeholder="Filter import/export formats (e.g. stl, vox, legacy, kmz)..." style="width:100%;padding:6px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
				</div>
				<div id="iw-adv-lists"></div>
			</div>

			<div id="iw-panel-bridge" style="display:none;">
				<div style="padding:10px;border:1px solid var(--color-border);border-radius:4px;margin-bottom:10px;">
					<div style="margin-bottom:6px;"><strong>Companion Endpoint:</strong> <code>${COMPANION_DEFAULT_URL}</code></div>
					<div style="margin-bottom:10px;"><strong>Status:</strong> <span id="iw-bridge-status">Checking...</span></div>
					<div style="display:flex;gap:8px;">
						<button type="button" id="iw-bridge-refresh" style="padding:4px 10px;">Refresh Status</button>
						<button type="button" id="iw-bridge-download" style="padding:4px 10px;">Download Companion (GitHub)</button>
					</div>
				</div>
				<div style="font-size:0.86em;opacity:0.8;line-height:1.45;">
					Native software project files (such as <code>.blend</code>) are inspected and converted locally by the optional companion server using pure data (JSON + GLB). No external scripts are downloaded or executed by Blockbench.
				</div>
			</div>
		</div>
	`;

	const dialog = new Dialog({
		id: 'importawhere_settings_dialog',
		title: 'Importawhere Settings',
		width: 640,
		lines: [shellHtml],
		buttons: ['Save & Apply', 'Cancel'],
		confirmIndex: 0,
		cancelIndex: 1,
		onOpen() {
			const root = dialog.object?.querySelector('#iw-settings-root') as HTMLElement | null;
			if (!root) {
				return;
			}

			const optionsPanel = root.querySelector('#iw-panel-options') as HTMLElement;
			const advancedPanel = root.querySelector('#iw-panel-advanced') as HTMLElement;
			const bridgePanel = root.querySelector('#iw-panel-bridge') as HTMLElement;
			const advLists = root.querySelector('#iw-adv-lists') as HTMLElement;
			const advSearch = root.querySelector('#iw-adv-search') as HTMLInputElement;
			const bridgeStatus = root.querySelector('#iw-bridge-status') as HTMLElement;

			/** Re-renders the Options tab and binds checkbox/number inputs to `draft` */
			const renderOptionsPanel = () => {
				optionsPanel.innerHTML = `
					<div style="border:1px solid var(--color-border);border-radius:4px;margin-bottom:12px;">
						${renderOptionRow(
							'iw-opt-env',
							'Have Environmental Imports',
							'Enable geographic and virtual world scene formats (.kmz, .wrl).',
							draft.haveEnvironmentalImports
						)}
						${renderOptionRow(
							'iw-opt-legacy',
							'Have Legacy Import Support',
							'Enable older/retro formats (.3ds, .lwo, .wrl, .md2, Three.js .json, ASCII STL/PLY).',
							draft.haveLegacyImportSupport
						)}
						${renderOptionRow(
							'iw-opt-printing',
							'Have 3D Printing & Scan Formats',
							'Enable manufacturing and scan formats (.stl, .ply, .3mf, .amf).',
							draft.havePrintingFormats
						)}
						${renderOptionRow(
							'iw-opt-voxel',
							'Have Voxel & Brick Formats',
							'Enable MagicaVoxel (.vox) and LDraw (.ldr, .mpd).',
							draft.haveVoxelFormats
						)}
						${renderOptionRow(
							'iw-opt-anim2d',
							'Have Animation & 2D Formats',
							'Enable Biovision Mocap (.bvh) and extruded SVG (.svg).',
							draft.haveAnimation2DFormats
						)}
						${renderOptionRow(
							'iw-opt-companion',
							'Have Companion Bridge (.blend)',
							'Show Blender (.blend) project import option using the local companion server.',
							draft.haveCompanionBridge
						)}
						${renderOptionRow(
							'iw-opt-exports',
							'Enable Export Options',
							'Show Importawhere exporters (.glb, .gltf, .usdz, .obj, .stl, .ply, .json) in File -> Export.',
							draft.enableExportOptions
						)}
						${renderOptionRow(
							'iw-opt-submenu',
							'Group Formats in Submenu',
							'Collapse options into an Importawhere > submenu instead of listing directly inside File -> Import / Export.',
							draft.groupInSubmenu
						)}
						${renderOptionRow(
							'iw-opt-universal',
							'Show "Any Enabled Format..." Shortcut',
							'Keep the catch-all Importawhere picker alongside individual format options.',
							draft.showUniversalImportAction
						)}
					</div>
					<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
						<label style="display:flex;flex-direction:column;gap:4px;">
							<span style="font-size:0.86em;font-weight:600;">Default Import Scale</span>
							<input type="number" id="iw-opt-imp-scale" value="${draft.defaultImportScale}" min="0.001" max="1000" step="1" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
						</label>
						<label style="display:flex;flex-direction:column;gap:4px;">
							<span style="font-size:0.86em;font-weight:600;">Default Export Scale Divisor</span>
							<input type="number" id="iw-opt-exp-scale" value="${draft.defaultExportScale}" min="0.001" max="1000" step="1" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
						</label>
					</div>
				`;

				const bindCheckbox = (elId: string, key: keyof ImportawhereSettings) => {
					const el = optionsPanel.querySelector(`#${elId}`) as HTMLInputElement | null;
					el?.addEventListener('change', () => {
						(draft as unknown as Record<string, unknown>)[key] = el.checked;
					});
				};

				bindCheckbox('iw-opt-env', 'haveEnvironmentalImports');
				bindCheckbox('iw-opt-legacy', 'haveLegacyImportSupport');
				bindCheckbox('iw-opt-printing', 'havePrintingFormats');
				bindCheckbox('iw-opt-voxel', 'haveVoxelFormats');
				bindCheckbox('iw-opt-anim2d', 'haveAnimation2DFormats');
				bindCheckbox('iw-opt-companion', 'haveCompanionBridge');
				bindCheckbox('iw-opt-exports', 'enableExportOptions');
				bindCheckbox('iw-opt-submenu', 'groupInSubmenu');
				bindCheckbox('iw-opt-universal', 'showUniversalImportAction');

				const impScale = optionsPanel.querySelector('#iw-opt-imp-scale') as HTMLInputElement | null;
				impScale?.addEventListener('change', () => {
					draft.defaultImportScale = Math.max(0.001, Number(impScale.value) || 16);
				});
				const expScale = optionsPanel.querySelector('#iw-opt-exp-scale') as HTMLInputElement | null;
				expScale?.addEventListener('change', () => {
					draft.defaultExportScale = Math.max(0.001, Number(expScale.value) || 16);
				});
			};

			/** Re-renders the Advanced tab lists and binds per-format checkboxes */
			const renderAdvancedPanel = () => {
				advLists.innerHTML = renderAdvancedListHtml(draft, filterQuery);

				advLists.querySelectorAll<HTMLInputElement>('.iw-adv-import-cb').forEach((cb) => {
					cb.addEventListener('change', () => {
						if (cb.dataset.id) {
							draft.enabledImports[cb.dataset.id] = cb.checked;
						}
					});
				});

				advLists.querySelectorAll<HTMLInputElement>('.iw-adv-export-cb').forEach((cb) => {
					cb.addEventListener('change', () => {
						if (cb.dataset.id) {
							draft.enabledExports[cb.dataset.id] = cb.checked;
						}
					});
				});

				advLists.querySelector('#iw-adv-imp-all')?.addEventListener('click', () => {
					for (const opt of IMPORT_FORMAT_OPTIONS) {
						draft.enabledImports[opt.id] = true;
					}
					renderAdvancedPanel();
				});
				advLists.querySelector('#iw-adv-imp-none')?.addEventListener('click', () => {
					for (const opt of IMPORT_FORMAT_OPTIONS) {
						draft.enabledImports[opt.id] = false;
					}
					renderAdvancedPanel();
				});
				advLists.querySelector('#iw-adv-exp-all')?.addEventListener('click', () => {
					for (const opt of EXPORT_FORMAT_OPTIONS) {
						draft.enabledExports[opt.id] = true;
					}
					renderAdvancedPanel();
				});
				advLists.querySelector('#iw-adv-exp-none')?.addEventListener('click', () => {
					for (const opt of EXPORT_FORMAT_OPTIONS) {
						draft.enabledExports[opt.id] = false;
					}
					renderAdvancedPanel();
				});
			};

			/** Checks the optional local companion bridge health */
			const refreshBridgeStatus = async () => {
				bridgeStatus.textContent = 'Checking...';
				bridgeStatus.style.color = '';
				const online = await checkCompanionHealth();
				bridgeStatus.textContent = online ? 'Connected' : 'Not Running';
				bridgeStatus.style.color = online ? '#4caf50' : '#f44336';
			};

			/** Switches visible tab panel and updates active button highlighting */
			const setActiveTab = (tab: SettingsTabId) => {
				activeTab = tab;
				optionsPanel.style.display = tab === 'options' ? 'block' : 'none';
				advancedPanel.style.display = tab === 'advanced' ? 'block' : 'none';
				bridgePanel.style.display = tab === 'bridge' ? 'block' : 'none';

				root.querySelectorAll<HTMLButtonElement>('.iw-tab-btn').forEach((btn) => {
					const isCurrent = btn.dataset.tab === activeTab;
					btn.style.background = isCurrent ? 'var(--color-accent)' : 'var(--color-button)';
					btn.style.color = isCurrent ? 'var(--color-accent_text)' : 'var(--color-text)';
				});

				if (tab === 'options') {
					renderOptionsPanel();
				} else if (tab === 'advanced') {
					renderAdvancedPanel();
				} else {
					void refreshBridgeStatus();
				}
			};

			root.querySelectorAll<HTMLButtonElement>('.iw-tab-btn').forEach((btn) => {
				btn.addEventListener('click', () => {
					const targetTab = btn.dataset.tab as SettingsTabId | undefined;
					if (targetTab) {
						setActiveTab(targetTab);
					}
				});
			});

			advSearch.addEventListener('input', () => {
				filterQuery = advSearch.value;
				renderAdvancedPanel();
			});

			root.querySelector('#iw-reset-defaults')?.addEventListener('click', () => {
				draft = createDefaultSettings();
				setActiveTab(activeTab);
				Blockbench.showQuickMessage('Importawhere settings reset (click Save & Apply)', 2000);
			});

			root.querySelector('#iw-bridge-refresh')?.addEventListener('click', () => {
				void refreshBridgeStatus();
			});
			root.querySelector('#iw-bridge-download')?.addEventListener('click', () => {
				Blockbench.openLink(COMPANION_DOWNLOAD_URL);
			});

			setActiveTab('options');
		},
		onConfirm() {
			saveSettings(draft);
			onApply(draft);
			Blockbench.showQuickMessage('Importawhere settings saved & menus updated', 2200);
		},
	});

	dialog.show();
}
