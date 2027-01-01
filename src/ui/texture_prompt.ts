/**
 * Smart Texture Downscaler Prompt (`src/ui/texture_prompt.ts`)
 *
 * Inspects imported texture dimensions against the user's configured threshold
 * (default > 1024px) before committing textures into Blockbench. When oversized
 * textures are detected, opens an interactive dialog letting the user:
 * - Keep Original resolution
 * - Scale Down to Preset (256px, 512px, 1024px, 2048px, 50%, 25%)
 * - Enter a Custom Max Dimension in pixels
 * - Choose Resampling Mode: Smooth (Bilinear) or Crisp (Nearest) via HTML5 <canvas>
 */

import type * as THREE from 'three';
import type { TextureResamplingMode } from '../settings';

/** Preset choices offered in the Smart Texture Downscaler dialog */
export type TextureScaleAction =
	| 'keep'
	| 'max_256'
	| 'max_512'
	| 'max_1024'
	| 'max_2048'
	| 'pct_50'
	| 'pct_25'
	| 'custom';

/** Resolved user choice returned from the downscaler dialog */
export interface TextureDownscaleDecision {
	action: TextureScaleAction;
	customMaxDimension: number;
	resampling: TextureResamplingMode;
}

/** Raw texture candidate inspected prior to Blockbench Texture creation */
export interface TextureCandidate {
	uuid: string;
	name: string;
	texture: THREE.Texture;
	width: number;
	height: number;
}

/** Processed texture output ready to register in Blockbench */
export interface ProcessedTextureResult {
	uuid: string;
	name: string;
	dataUrl: string;
	width: number;
	height: number;
}

/**
 * Escapes HTML special characters in texture names before rendering inside dialogs.
 */
function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * Reads pixel dimensions from a Three.js Texture's underlying image source.
 */
export function getThreeTextureDimensions(tex: THREE.Texture): { width: number; height: number } | null {
	const img = tex.image as
		| HTMLImageElement
		| HTMLCanvasElement
		| ImageBitmap
		| { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }
		| undefined;
	if (!img) {
		return null;
	}
	const width = 'naturalWidth' in img && img.naturalWidth ? img.naturalWidth : (img.width ?? 0);
	const height = 'naturalHeight' in img && img.naturalHeight ? img.naturalHeight : (img.height ?? 0);
	if (width <= 0 || height <= 0) {
		return null;
	}
	return { width, height };
}

/**
 * Computes target output dimensions for a texture given the chosen downscale decision.
 * Always preserves aspect ratio and never upscales smaller textures beyond their original size.
 */
export function computeTargetDimensions(
	width: number,
	height: number,
	decision: TextureDownscaleDecision
): { width: number; height: number } {
	if (decision.action === 'keep') {
		return { width, height };
	}

	if (decision.action === 'pct_50' || decision.action === 'pct_25') {
		const factor = decision.action === 'pct_50' ? 0.5 : 0.25;
		return {
			width: Math.max(1, Math.round(width * factor)),
			height: Math.max(1, Math.round(height * factor)),
		};
	}

	let maxDim = 1024;
	switch (decision.action) {
		case 'max_256':
			maxDim = 256;
			break;
		case 'max_512':
			maxDim = 512;
			break;
		case 'max_1024':
			maxDim = 1024;
			break;
		case 'max_2048':
			maxDim = 2048;
			break;
		case 'custom':
			maxDim = Math.max(16, Math.min(8192, Math.round(decision.customMaxDimension) || 1024));
			break;
	}

	const longest = Math.max(width, height);
	if (longest <= maxDim) {
		return { width, height };
	}

	const ratio = maxDim / longest;
	return {
		width: Math.max(1, Math.round(width * ratio)),
		height: Math.max(1, Math.round(height * ratio)),
	};
}

/**
 * Renders a Three.js Texture onto an HTML5 `<canvas>` at the target dimensions
 * using either Smooth (Bilinear) or Crisp (Nearest) resampling, returning a PNG Data URL.
 */
export function renderTextureToPngDataUrl(
	tex: THREE.Texture,
	targetWidth: number,
	targetHeight: number,
	resampling: TextureResamplingMode
): string | null {
	const img = tex.image as CanvasImageSource | undefined;
	if (!img) {
		return null;
	}

	const canvas = document.createElement('canvas');
	canvas.width = targetWidth;
	canvas.height = targetHeight;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		return null;
	}

	// Configure bilinear vs nearest-neighbor resampling on the 2D canvas context
	if (resampling === 'crisp') {
		ctx.imageSmoothingEnabled = false;
	} else {
		ctx.imageSmoothingEnabled = true;
		ctx.imageSmoothingQuality = 'high';
	}

	ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
	return canvas.toDataURL('image/png');
}

/**
 * Prompts the user when one or more imported textures exceed `thresholdPx`.
 * Returns the chosen downscale decision, or a `keep` decision immediately if
 * no textures are oversized or the prompt is disabled in Settings.
 */
export function promptForOversizedTextures(
	candidates: TextureCandidate[],
	thresholdPx: number,
	defaultResampling: TextureResamplingMode,
	promptEnabled: boolean
): Promise<TextureDownscaleDecision> {
	const oversized = candidates.filter(
		(c) => c.width > thresholdPx || c.height > thresholdPx
	);

	if (!promptEnabled || oversized.length === 0) {
		return Promise.resolve({
			action: 'keep',
			customMaxDimension: thresholdPx,
			resampling: defaultResampling,
		});
	}

	const listItemsHtml = oversized
		.slice(0, 8)
		.map(
			(item) => `
				<div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px solid var(--color-border);font-size:0.88em;">
					<span>${escapeHtml(item.name)}</span>
					<span style="opacity:0.8;">${item.width} &times; ${item.height} px</span>
				</div>
			`
		)
		.join('');

	const extraCountNote = oversized.length > 8
		? `<div style="padding:4px 8px;font-size:0.82em;opacity:0.75;">...and ${oversized.length - 8} more oversized texture(s).</div>`
		: '';

	const bodyHtml = `
		<div style="margin-bottom:10px;line-height:1.45;">
			Detected <strong>${oversized.length}</strong> texture(s) larger than your configured
			<strong>${thresholdPx}px</strong> threshold. Downscaling large textures improves viewport
			performance and keeps Blockbench projects responsive.
		</div>
		<div style="max-height:140px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;margin-bottom:12px;">
			${listItemsHtml}
			${extraCountNote}
		</div>
		<div style="display:flex;flex-direction:column;gap:10px;">
			<label style="display:flex;flex-direction:column;gap:4px;">
				<span style="font-weight:600;font-size:0.88em;">Scaling Action</span>
				<select id="iw-tex-action" style="padding:6px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;">
					<option value="keep">Keep Original Resolution</option>
					<option value="max_256">Scale Down to Preset: 256px</option>
					<option value="max_512">Scale Down to Preset: 512px</option>
					<option value="max_1024" selected>Scale Down to Preset: 1024px</option>
					<option value="max_2048">Scale Down to Preset: 2048px</option>
					<option value="pct_50">Scale Down to Preset: 50%</option>
					<option value="pct_25">Scale Down to Preset: 25%</option>
					<option value="custom">Custom Max Dimension (px)</option>
				</select>
			</label>
			<label id="iw-tex-custom-wrap" style="display:none;flex-direction:column;gap:4px;">
				<span style="font-weight:600;font-size:0.88em;">Custom Max Dimension (pixels)</span>
				<input type="number" id="iw-tex-custom-px" value="${thresholdPx}" min="16" max="8192" step="16" style="padding:5px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;" />
			</label>
			<label style="display:flex;flex-direction:column;gap:4px;">
				<span style="font-weight:600;font-size:0.88em;">Resampling Mode</span>
				<select id="iw-tex-resampling" style="padding:6px 8px;background:var(--color-back);border:1px solid var(--color-border);color:var(--color-text);border-radius:4px;">
					<option value="smooth" ${defaultResampling === 'smooth' ? 'selected' : ''}>Smooth (Bilinear)</option>
					<option value="crisp" ${defaultResampling === 'crisp' ? 'selected' : ''}>Crisp (Nearest — Pixel Art)</option>
				</select>
			</label>
		</div>
	`;

	return new Promise<TextureDownscaleDecision>((resolve) => {
		let settled = false;
		const finish = (decision: TextureDownscaleDecision) => {
			if (!settled) {
				settled = true;
				resolve(decision);
			}
		};

		const dialog = new Dialog({
			id: 'importawhere_texture_downscaler_prompt',
			title: 'Importawhere — Large Texture Detected',
			width: 480,
			lines: [bodyHtml],
			buttons: ['Apply', 'Keep Original'],
			confirmIndex: 0,
			cancelIndex: 1,
			onOpen() {
				const root = dialog.object;
				if (!root) {
					return;
				}
				const actionSelect = root.querySelector('#iw-tex-action') as HTMLSelectElement | null;
				const customWrap = root.querySelector('#iw-tex-custom-wrap') as HTMLElement | null;
				const syncCustomVisibility = () => {
					if (customWrap && actionSelect) {
						customWrap.style.display = actionSelect.value === 'custom' ? 'flex' : 'none';
					}
				};
				actionSelect?.addEventListener('change', syncCustomVisibility);
				syncCustomVisibility();
			},
			onConfirm() {
				const root = dialog.object;
				const actionEl = root?.querySelector('#iw-tex-action') as HTMLSelectElement | null;
				const customEl = root?.querySelector('#iw-tex-custom-px') as HTMLInputElement | null;
				const resamplingEl = root?.querySelector('#iw-tex-resampling') as HTMLSelectElement | null;

				finish({
					action: (actionEl?.value as TextureScaleAction) || 'max_1024',
					customMaxDimension: Number(customEl?.value) || thresholdPx,
					resampling: (resamplingEl?.value as TextureResamplingMode) || defaultResampling,
				});
			},
			onCancel() {
				finish({
					action: 'keep',
					customMaxDimension: thresholdPx,
					resampling: defaultResampling,
				});
			},
		});

		dialog.show();
	});
}

/**
 * Processes every candidate texture using the resolved downscale decision and
 * returns a map of `THREE.Texture.uuid -> ProcessedTextureResult`.
 */
export function processTextureCandidates(
	candidates: TextureCandidate[],
	decision: TextureDownscaleDecision
): Map<string, ProcessedTextureResult> {
	const results = new Map<string, ProcessedTextureResult>();
	for (const candidate of candidates) {
		const target = computeTargetDimensions(candidate.width, candidate.height, decision);
		const dataUrl = renderTextureToPngDataUrl(
			candidate.texture,
			target.width,
			target.height,
			decision.resampling
		);
		if (dataUrl) {
			results.set(candidate.uuid, {
				uuid: candidate.uuid,
				name: candidate.name,
				dataUrl,
				width: target.width,
				height: target.height,
			});
		}
	}
	return results;
}
