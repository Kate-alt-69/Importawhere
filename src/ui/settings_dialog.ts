/**
 * Importawhere Settings Dialog (Tabbed UI — v0.3.0)
 *
 * Provides three dedicated tabs inside a clean Blockbench Dialog:
 * 1. Options        — Category switches, Texture Downscaler threshold & resampling,
 *                     AutoImportRig default behavior, submenu grouping, and scales.
 * 2. Advanced       — Granular per-format checkboxes to disable or enable every single
 *                     Import and Export option individually, with category override badges.
 * 3. Expansion Card — Card slot installation status (Inserted / Not Installed / Web Disabled),
 *                     loaded card revision (001), active card modules, custom native software
 *                     executable paths, and "Download Expansion Card" button.
 */

import {
	EXPORT_FORMAT_OPTIONS,
	IMPORT_FORMAT_OPTIONS,
	type NativeSoftwareKey,
} from '../formats';
import {
	createDefaultSettings,
	getExportCategoryBlockReason,
	getImportCategoryBlockReason,
	saveSettings,
	type ImportawhereSettings,
	type RigImportBehavior,
	type TextureResamplingMode,
} from '../settings';
import {
	detectSoftwareExecutableViaCard,
	EXPANSION_CARD_DOWNLOAD_URL,
	getExpansionCardStatus,
	loadInstalledExpansionCards,
} from '../expansion/card_loader';

type SettingsTabId = 'options' | 'advanced' | 'expansion_card';

/** Human-readable metadata for native software path overrides in the Expansion Card tab */
const NATIVE_SOFTWARE_ROWS: ReadonlyArray<{
	key: NativeSoftwareKey;
	label: string;
	placeholder: string;
}> = [
	{ key: 'blender', label: 'Blender (.blend)', placeholder: 'Auto-detected (blender / blender.exe)' },
	{ key: 'cinema4d', label: 'Cinema 4D (.c4d)', placeholder: 'Auto-detected (c4dpy)' },
	{ key: 'houdini', label: 'Houdini (.hip, .hiplc, .hipnc)', placeholder: 'Auto-detected (hython / hbatch)' },
	{ key: 'maya', label: 'Autodesk Maya (.ma, .mb)', placeholder: 'Auto-detected (mayapy / mayabatch)' },
	{ key: 'max', label: 'Autodesk 3ds Max (.max)', placeholder: 'Auto-detected (3dsmaxbatch.exe)' },
];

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
 * Renders one toggle row for the Options tab.
 */
function renderOptionRow(
	id: string,
	label: string,
	description: string,
	checked: boolean
): string {
	return `
		<label style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:7px 10px;border-bottom:1px solid var(--color-border);cursor:pointer;">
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
			if (opt.requiresExpansionCard) {
				tags.push('Expansion Card');
			}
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
		softwareExecutablePaths: { ...currentSettings.softwareExecutablePaths },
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
				<button type="button" class="iw-tab-btn" data-tab="expansion_card" style="padding:5px 14px;font-weight:600;">Expansion Card</button>
				<span style="flex:1;"></span>
				<button type="button" id="iw-reset-defaults" style="padding:5px 10px;font-size:0.85em;opacity:0.85;">Reset Defaults</button>
			</div>

			<div id="iw-panel-options"></div>

			<div id="iw-panel-advanced" style="display:none;">
				<div style="margin-bottom:10px;">
					<input type="text" id="iw-adv-search" placeholder="Filter import/export formats (e.g. blend, vrm, stl, vox, legacy)..." style="width:100%;padding:6px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
				</div>
				<div id="iw-adv-lists"></div>
			</div>

			<div id="iw-panel-expansion-card" style="display:none;"></div>
		</div>
	`;

	const dialog = new Dialog({
		id: 'importawhere_settings_dialog',
		title: 'Importawhere Settings',
		width: 660,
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
			const cardPanel = root.querySelector('#iw-panel-expansion-card') as HTMLElement;
			const advLists = root.querySelector('#iw-adv-lists') as HTMLElement;
			const advSearch = root.querySelector('#iw-adv-search') as HTMLInputElement;

			/** Re-renders the Options tab and binds all controls to `draft` */
			const renderOptionsPanel = () => {
				optionsPanel.innerHTML = `
					<div style="max-height:245px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;margin-bottom:12px;">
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
							'iw-opt-expansion',
							'Have Expansion Card Formats',
							'Show Expansion Card formats (.blend, .vrm, .pmx/.vmd, .rbxmx, .ma/.mb, .c4d, .hip, .max).',
							draft.haveExpansionCardFormats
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
						${renderOptionRow(
							'iw-opt-tex-prompt',
							'Smart Texture Downscaler Prompt',
							'Prompt before committing textures larger than the configured pixel threshold.',
							draft.textureDownscalePromptEnabled
						)}
						${renderOptionRow(
							'iw-opt-rig-anims',
							'Import Animations with Rig',
							'Automatically translate THREE.AnimationClip tracks into Blockbench Animations when importing a rig.',
							draft.importAnimationsWithRig
						)}
					</div>
					<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
						<label style="display:flex;flex-direction:column;gap:4px;">
							<span style="font-size:0.84em;font-weight:600;">Default Import Scale</span>
							<input type="number" id="iw-opt-imp-scale" value="${draft.defaultImportScale}" min="0.001" max="1000" step="1" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
						</label>
						<label style="display:flex;flex-direction:column;gap:4px;">
							<span style="font-size:0.84em;font-weight:600;">Default Export Scale Divisor</span>
							<input type="number" id="iw-opt-exp-scale" value="${draft.defaultExportScale}" min="0.001" max="1000" step="1" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
						</label>
						<label style="display:flex;flex-direction:column;gap:4px;">
							<span style="font-size:0.84em;font-weight:600;">Texture Downscale Threshold (px)</span>
							<input type="number" id="iw-opt-tex-threshold" value="${draft.textureMaxDimensionThreshold}" min="64" max="8192" step="64" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
						</label>
						<label style="display:flex;flex-direction:column;gap:4px;">
							<span style="font-size:0.84em;font-weight:600;">Default Texture Resampling</span>
							<select id="iw-opt-tex-resampling" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;">
								<option value="smooth" ${draft.textureDefaultResampling === 'smooth' ? 'selected' : ''}>Smooth (Bilinear)</option>
								<option value="crisp" ${draft.textureDefaultResampling === 'crisp' ? 'selected' : ''}>Crisp (Nearest)</option>
							</select>
						</label>
						<label style="display:flex;flex-direction:column;gap:4px;grid-column:1 / -1;">
							<span style="font-size:0.84em;font-weight:600;">AutoImportRig Behavior</span>
							<select id="iw-opt-rig-behavior" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;">
								<option value="prompt" ${draft.rigImportBehavior === 'prompt' ? 'selected' : ''}>Ask before importing rig ("This Model contains a Rig do you want to import the Rig as well?")</option>
								<option value="always" ${draft.rigImportBehavior === 'always' ? 'selected' : ''}>Always import detected rigs automatically</option>
								<option value="never" ${draft.rigImportBehavior === 'never' ? 'selected' : ''}>Never import rigs (meshes only)</option>
							</select>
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
				bindCheckbox('iw-opt-expansion', 'haveExpansionCardFormats');
				bindCheckbox('iw-opt-exports', 'enableExportOptions');
				bindCheckbox('iw-opt-submenu', 'groupInSubmenu');
				bindCheckbox('iw-opt-universal', 'showUniversalImportAction');
				bindCheckbox('iw-opt-tex-prompt', 'textureDownscalePromptEnabled');
				bindCheckbox('iw-opt-rig-anims', 'importAnimationsWithRig');

				const impScale = optionsPanel.querySelector('#iw-opt-imp-scale') as HTMLInputElement | null;
				impScale?.addEventListener('change', () => {
					draft.defaultImportScale = Math.max(0.001, Number(impScale.value) || 16);
				});
				const expScale = optionsPanel.querySelector('#iw-opt-exp-scale') as HTMLInputElement | null;
				expScale?.addEventListener('change', () => {
					draft.defaultExportScale = Math.max(0.001, Number(expScale.value) || 16);
				});
				const texThreshold = optionsPanel.querySelector('#iw-opt-tex-threshold') as HTMLInputElement | null;
				texThreshold?.addEventListener('change', () => {
					draft.textureMaxDimensionThreshold = Math.max(64, Number(texThreshold.value) || 1024);
				});
				const texResampling = optionsPanel.querySelector('#iw-opt-tex-resampling') as HTMLSelectElement | null;
				texResampling?.addEventListener('change', () => {
					draft.textureDefaultResampling = (texResampling.value as TextureResamplingMode) || 'smooth';
				});
				const rigBehavior = optionsPanel.querySelector('#iw-opt-rig-behavior') as HTMLSelectElement | null;
				rigBehavior?.addEventListener('change', () => {
					draft.rigImportBehavior = (rigBehavior.value as RigImportBehavior) || 'prompt';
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

			/** Renders the Expansion Card slot status, active modules, and native software path overrides */
			const renderExpansionCardPanel = () => {
				const status = getExpansionCardStatus();

				let statusBadgeText = 'Not Installed';
				let statusBadgeColor = '#f44336';
				if (status.state === 'inserted') {
					statusBadgeText = 'Inserted';
					statusBadgeColor = '#4caf50';
				} else if (status.state === 'web_disabled') {
					statusBadgeText = 'Disabled on Web / Mobile';
					statusBadgeColor = '#ff9800';
				} else if (status.state === 'error') {
					statusBadgeText = 'Load Error';
					statusBadgeColor = '#f44336';
				}

				const revisionText = status.manifest
					? `${escapeHtml(status.manifest.revision)} (v${escapeHtml(status.manifest.version)} — ${escapeHtml(status.manifest.card_id)})`
					: 'None';

				const modulesHtml = status.activeModules.length > 0
					? status.activeModules
						.map(
							(mod) =>
								`<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 7px;border-radius:3px;background:var(--color-button);font-size:0.8em;">${escapeHtml(mod)}</span>`
						)
						.join('')
					: '<span style="opacity:0.7;font-size:0.85em;">No active card modules loaded.</span>';

				const softwareRowsHtml = NATIVE_SOFTWARE_ROWS.map((row) => {
					const detected = detectSoftwareExecutableViaCard(row.key, draft.softwareExecutablePaths);
					const currentVal = draft.softwareExecutablePaths[row.key] || '';
					const statusHint = detected
						? `<span style="color:#4caf50;font-size:0.78em;">Detected: ${escapeHtml(detected)}</span>`
						: '<span style="opacity:0.65;font-size:0.78em;">Not auto-detected</span>';

					return `
						<div style="padding:6px 8px;border-bottom:1px solid var(--color-border);">
							<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
								<strong style="font-size:0.85em;">${escapeHtml(row.label)}</strong>
								${statusHint}
							</div>
							<input type="text" class="iw-software-path-input" data-software="${row.key}" value="${escapeHtml(currentVal)}" placeholder="${escapeHtml(row.placeholder)}" style="width:100%;padding:4px 7px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;font-size:0.84em;" />
						</div>
					`;
				}).join('');

				cardPanel.innerHTML = `
					<div style="padding:10px;border:1px solid var(--color-border);border-radius:4px;margin-bottom:10px;">
						<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
							<div><strong>Card Slot Status:</strong> <span style="font-weight:700;color:${statusBadgeColor};">${statusBadgeText}</span></div>
							<div style="font-size:0.84em;opacity:0.8;"><strong>Revision:</strong> ${revisionText}</div>
						</div>
						<div style="font-size:0.84em;margin-bottom:6px;opacity:0.85;">
							<strong>Slot Directory:</strong> <code>${escapeHtml(status.cardsDirectory)}</code>
						</div>
						<div style="font-size:0.84em;margin-bottom:8px;">
							<strong>Active Card Modules:</strong>
							<div style="margin-top:4px;">${modulesHtml}</div>
						</div>
						<div style="font-size:0.82em;opacity:0.8;margin-bottom:10px;">${escapeHtml(status.message)}</div>
						<div style="display:flex;gap:8px;flex-wrap:wrap;">
							<button type="button" id="iw-card-refresh" style="padding:4px 10px;">Refresh Card Slot</button>
							<button type="button" id="iw-card-download" style="padding:4px 10px;">Download Expansion Card</button>
						</div>
					</div>
					<div style="margin-bottom:6px;font-size:0.85em;font-weight:600;">Installed 3D Software Paths (Headless Static Hooks — Optional Overrides)</div>
					<div style="max-height:175px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;">
						${softwareRowsHtml}
					</div>
					<div style="font-size:0.8em;opacity:0.75;margin-top:6px;">
						Importawhere never auto-installs third-party software; headless hooks only invoke 3D software already installed on your machine.
					</div>
				`;

				cardPanel.querySelector('#iw-card-refresh')?.addEventListener('click', () => {
					void loadInstalledExpansionCards().then(() => renderExpansionCardPanel());
				});
				cardPanel.querySelector('#iw-card-download')?.addEventListener('click', () => {
					Blockbench.openLink(EXPANSION_CARD_DOWNLOAD_URL);
				});
				cardPanel.querySelectorAll<HTMLInputElement>('.iw-software-path-input').forEach((input) => {
					input.addEventListener('change', () => {
						const key = input.dataset.software as NativeSoftwareKey | undefined;
						if (key) {
							draft.softwareExecutablePaths[key] = input.value.trim();
						}
					});
				});
			};

			/** Switches visible tab panel and updates active button highlighting */
			const setActiveTab = (tab: SettingsTabId) => {
				activeTab = tab;
				optionsPanel.style.display = tab === 'options' ? 'block' : 'none';
				advancedPanel.style.display = tab === 'advanced' ? 'block' : 'none';
				cardPanel.style.display = tab === 'expansion_card' ? 'block' : 'none';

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
					renderExpansionCardPanel();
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
