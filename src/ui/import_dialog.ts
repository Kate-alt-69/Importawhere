/**
 * Selective Scene-Tree Picker Dialog
 *
 * Presents every discovered mesh, group, or skeleton inside a loaded 3D file so
 * the user can cherry-pick exactly which parts to import into Blockbench, along
 * with scale and texture controls.
 */

import type { ParsedSceneResult } from '../loaders/loader_dispatcher';
import type { ConversionSettings } from '../converter/three_to_blockbench';
import { importParsedSceneIntoBlockbench } from '../converter/three_to_blockbench';

/**
 * Escapes HTML special characters in untrusted model node names before rendering.
 */
function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * Opens the interactive Importawhere selection dialog for a parsed Three.js scene.
 */
export function openSelectiveImportDialog(parsed: ParsedSceneResult, defaultScale = 16): void {
	// Pre-select all meshes and skeletons by default
	const selectableNodes = parsed.nodes.filter((n) => n.type === 'mesh' || n.type === 'skeleton');
	const totalTriangles = selectableNodes.reduce((sum, n) => sum + n.triangleCount, 0);

	const rowsHtml = selectableNodes
		.map((node) => {
			const indentPx = Math.max(0, (node.depth - 1) * 14);
			const badge = node.type === 'skeleton'
				? 'Skeleton'
				: `${node.triangleCount.toLocaleString()} tris`;

			return `
				<label style="display:flex;align-items:center;justify-content:space-between;padding:4px 8px;padding-left:${8 + indentPx}px;border-bottom:1px solid var(--color-border);cursor:pointer;">
					<span style="display:flex;align-items:center;gap:8px;">
						<input type="checkbox" class="iw-node-cb" data-uuid="${escapeHtml(node.object.uuid)}" checked />
						<span>${escapeHtml(node.name)}</span>
					</span>
					<span style="opacity:0.7;font-size:0.85em;">${badge}</span>
				</label>
			`;
		})
		.join('');

	const listContainerHtml = `
		<div style="margin-bottom:10px;font-size:0.9em;opacity:0.85;">
			<strong>${escapeHtml(parsed.filename)}</strong> (${escapeHtml(parsed.format.label)}) —
			${selectableNodes.length} importable object(s), ${totalTriangles.toLocaleString()} triangles total.
		</div>
		<div style="display:flex;gap:8px;margin-bottom:6px;">
			<button type="button" id="iw-select-all" style="padding:2px 8px;">Select All</button>
			<button type="button" id="iw-select-none" style="padding:2px 8px;">Select None</button>
		</div>
		<div id="iw-node-list" style="max-height:240px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;margin-bottom:12px;">
			${rowsHtml || '<div style="padding:12px;opacity:0.7;">No mesh or skeleton geometry found in this file.</div>'}
		</div>
	`;

	const dialog = new Dialog({
		id: 'importawhere_selective_picker',
		title: 'Importawhere — Select Objects to Import',
		width: 540,
		lines: [listContainerHtml],
		form: {
			scale: {
				label: 'Import Scale (16 = 1 Blender/Three.js meter)',
				type: 'number',
				value: defaultScale,
				min: 0.001,
				max: 1000,
				step: 1,
			},
			importTextures: {
				label: 'Import Embedded Textures',
				type: 'checkbox',
				value: true,
			},
		},
		onOpen() {
			const dialogEl = dialog.object;
			if (!dialogEl) {
				return;
			}
			const setAll = (checked: boolean) => {
				dialogEl.querySelectorAll<HTMLInputElement>('.iw-node-cb').forEach((cb) => {
					cb.checked = checked;
				});
			};
			dialogEl.querySelector('#iw-select-all')?.addEventListener('click', () => setAll(true));
			dialogEl.querySelector('#iw-select-none')?.addEventListener('click', () => setAll(false));
		},
		onConfirm(formResult) {
			const selectedUuids = new Set<string>();
			dialog.object?.querySelectorAll<HTMLInputElement>('.iw-node-cb:checked').forEach((cb) => {
				if (cb.dataset.uuid) {
					selectedUuids.add(cb.dataset.uuid);
				}
			});

			if (selectedUuids.size === 0) {
				Blockbench.showQuickMessage('Importawhere: No objects selected', 2000);
				return;
			}

			const settings: ConversionSettings = {
				scale: Number(formResult.scale) || defaultScale,
				selectedUuids,
				mergeIntoSingleMesh: false,
				importTextures: Boolean(formResult.importTextures),
			};

			const stats = importParsedSceneIntoBlockbench(parsed, settings);
			Blockbench.showQuickMessage(
				`Imported ${stats.meshesCreated} mesh(es), ${stats.facesImported} faces, ${stats.texturesCreated} texture(s)`,
				3000
			);
		},
	});

	dialog.show();
}
