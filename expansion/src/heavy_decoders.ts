/**
 * Heavy Decoders & Extended Texture Unpacker (`expansion/src/heavy_decoders.ts`)
 *
 * Modular Expansion Card chips providing:
 * 1. Draco & Meshopt `.glb` decompression enhancers for `GLTFLoader`
 * 2. Extended texture unpacking (`.dds`, `.tga`, `.ktx2`, `.psd`, `.webp` -> `.png`)
 * 3. Optional shelf-based Texture Atlas packing for combining multi-material maps
 */

import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Result of decoding an extended texture format to a browser-ready PNG Data URL */
export interface UnpackedTexturePng {
	dataUrl: string;
	width: number;
	height: number;
}

/** Input canvas/image descriptor for optional Texture Atlas packing */
export interface AtlasInputTexture {
	id: string;
	width: number;
	height: number;
	source: CanvasImageSource;
}

/** Output UV rectangle (normalized 0..1) for one packed texture inside an atlas */
export interface AtlasPackedRect {
	id: string;
	u0: number;
	v0: number;
	u1: number;
	v1: number;
	pixelX: number;
	pixelY: number;
	pixelWidth: number;
	pixelHeight: number;
}

/** Complete output from `packTextureAtlas` */
export interface PackedTextureAtlas {
	dataUrl: string;
	width: number;
	height: number;
	rects: Map<string, AtlasPackedRect>;
}

/**
 * Attaches Three.js `DRACOLoader` and `MeshoptDecoder` onto a `GLTFLoader` instance
 * so Draco-compressed (`KHR_draco_mesh_compression`) and Meshopt-compressed
 * (`EXT_meshopt_compression`) `.glb`/`.gltf` files decode seamlessly.
 */
export function attachDracoAndMeshoptDecoders(loader: GLTFLoader): void {
	try {
		const dracoLoader = new DRACOLoader();
		// Prefer local/bundled JS decoder fallback when running offline in Blockbench Desktop
		dracoLoader.setDecoderConfig({ type: 'js' });
		loader.setDRACOLoader(dracoLoader);
	} catch (err) {
		console.warn('[Importawhere Card] Could not attach DRACOLoader:', err);
	}

	try {
		loader.setMeshoptDecoder(MeshoptDecoder);
	} catch (err) {
		console.warn('[Importawhere Card] Could not attach MeshoptDecoder:', err);
	}
}

/**
 * Encodes an RGBA Uint8ClampedArray into a PNG Data URL via an HTML5 `<canvas>`.
 */
function rgbaToPngDataUrl(rgba: Uint8ClampedArray, width: number, height: number): UnpackedTexturePng | null {
	if (typeof document === 'undefined' || width <= 0 || height <= 0) {
		return null;
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		return null;
	}
	const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
	ctx.putImageData(imgData, 0, 0);
	return {
		dataUrl: canvas.toDataURL('image/png'),
		width,
		height,
	};
}

/**
 * Decodes uncompressed and RLE-compressed Truevision TGA (`.tga`) images
 * (8-bit grayscale, 24-bit BGR, and 32-bit BGRA) into RGBA pixels.
 */
export function decodeTgaToRgba(bytes: Uint8Array): { rgba: Uint8ClampedArray; width: number; height: number } {
	if (bytes.byteLength < 18) {
		throw new Error('TGA file is too small.');
	}
	const idLength = bytes[0];
	const imageType = bytes[2];
	const width = bytes[12] | (bytes[13] << 8);
	const height = bytes[14] | (bytes[15] << 8);
	const bpp = bytes[16];
	const descriptor = bytes[17];
	const bytesPerPixel = bpp >> 3;
	const topOrigin = Boolean(descriptor & 0x20);

	const totalPixels = width * height;
	const rgba = new Uint8ClampedArray(totalPixels * 4);
	let src = 18 + idLength;

	const writePixel = (pixelIdx: number, r: number, g: number, b: number, a: number) => {
		const row = Math.floor(pixelIdx / width);
		const col = pixelIdx % width;
		const dstRow = topOrigin ? row : height - 1 - row;
		const dst = (dstRow * width + col) * 4;
		rgba[dst] = r;
		rgba[dst + 1] = g;
		rgba[dst + 2] = b;
		rgba[dst + 3] = a;
	};

	const readPixelAt = (offset: number): [number, number, number, number] => {
		if (bytesPerPixel === 1) {
			const v = bytes[offset];
			return [v, v, v, 255];
		}
		const b = bytes[offset];
		const g = bytes[offset + 1];
		const r = bytes[offset + 2];
		const a = bytesPerPixel >= 4 ? bytes[offset + 3] : 255;
		return [r, g, b, a];
	};

	if (imageType === 2 || imageType === 3) {
		// Uncompressed true-color or grayscale
		for (let i = 0; i < totalPixels && src + bytesPerPixel <= bytes.byteLength; i++) {
			const [r, g, b, a] = readPixelAt(src);
			writePixel(i, r, g, b, a);
			src += bytesPerPixel;
		}
	} else if (imageType === 10 || imageType === 11) {
		// RLE-compressed true-color or grayscale
		let pixelIdx = 0;
		while (pixelIdx < totalPixels && src < bytes.byteLength) {
			const packetHeader = bytes[src++];
			const count = (packetHeader & 0x7f) + 1;
			if (packetHeader & 0x80) {
				const [r, g, b, a] = readPixelAt(src);
				src += bytesPerPixel;
				for (let k = 0; k < count && pixelIdx < totalPixels; k++) {
					writePixel(pixelIdx++, r, g, b, a);
				}
			} else {
				for (let k = 0; k < count && pixelIdx < totalPixels; k++) {
					const [r, g, b, a] = readPixelAt(src);
					src += bytesPerPixel;
					writePixel(pixelIdx++, r, g, b, a);
				}
			}
		}
	} else {
		throw new Error(`Unsupported TGA image type: ${imageType}`);
	}

	return { rgba, width, height };
}

/**
 * Unpacks RGB565 color into `[r, g, b]` 8-bit channels for DDS BC1/BC2/BC3 blocks.
 */
function unpackRgb565(c: number): [number, number, number] {
	const r = ((c >> 11) & 0x1f) * 255 / 31;
	const g = ((c >> 5) & 0x3f) * 255 / 63;
	const b = (c & 0x1f) * 255 / 31;
	return [Math.round(r), Math.round(g), Math.round(b)];
}

/**
 * Decodes DirectDraw Surface (`.dds`) textures supporting DXT1 (BC1), DXT3 (BC2),
 * DXT5 (BC3), and uncompressed 32-bit RGBA payloads into RGBA pixels.
 */
export function decodeDdsToRgba(bytes: Uint8Array): { rgba: Uint8ClampedArray; width: number; height: number } {
	if (bytes.byteLength < 128) {
		throw new Error('DDS file header is too small.');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(0, true) !== 0x20534444) {
		throw new Error('Invalid DDS magic header.');
	}
	const height = view.getUint32(12, true);
	const width = view.getUint32(16, true);
	const fourCC = String.fromCharCode(bytes[84], bytes[85], bytes[86], bytes[87]);
	const rgba = new Uint8ClampedArray(width * height * 4);
	let offset = 128;

	if (fourCC === 'DXT1' || fourCC === 'DXT3' || fourCC === 'DXT5') {
		const blocksX = Math.max(1, Math.ceil(width / 4));
		const blocksY = Math.max(1, Math.ceil(height / 4));

		for (let by = 0; by < blocksY; by++) {
			for (let bx = 0; bx < blocksX; bx++) {
				const alphas = new Uint8Array(16);
				alphas.fill(255);

				if (fourCC === 'DXT3') {
					for (let i = 0; i < 8; i++) {
						const byteVal = bytes[offset + i];
						alphas[i * 2] = (byteVal & 0x0f) * 17;
						alphas[i * 2 + 1] = ((byteVal >> 4) & 0x0f) * 17;
					}
					offset += 8;
				} else if (fourCC === 'DXT5') {
					const a0 = bytes[offset];
					const a1 = bytes[offset + 1];
					const palette = [a0, a1, 0, 0, 0, 0, 0, 0];
					if (a0 > a1) {
						for (let k = 1; k <= 6; k++) {
							palette[k + 1] = Math.round(((7 - k) * a0 + k * a1) / 7);
						}
					} else {
						for (let k = 1; k <= 4; k++) {
							palette[k + 1] = Math.round(((5 - k) * a0 + k * a1) / 5);
						}
						palette[6] = 0;
						palette[7] = 255;
					}
					let bits = 0n;
					for (let i = 0; i < 6; i++) {
						bits |= BigInt(bytes[offset + 2 + i]) << BigInt(i * 8);
					}
					for (let i = 0; i < 16; i++) {
						alphas[i] = palette[Number((bits >> BigInt(i * 3)) & 7n)];
					}
					offset += 8;
				}

				const c0 = view.getUint16(offset, true);
				const c1 = view.getUint16(offset + 2, true);
				const indices = view.getUint32(offset + 4, true);
				offset += 8;

				const [r0, g0, b0] = unpackRgb565(c0);
				const [r1, g1, b1] = unpackRgb565(c1);
				const colors: Array<[number, number, number, number]> = [
					[r0, g0, b0, 255],
					[r1, g1, b1, 255],
					c0 > c1 || fourCC !== 'DXT1'
						? [Math.round((2 * r0 + r1) / 3), Math.round((2 * g0 + g1) / 3), Math.round((2 * b0 + b1) / 3), 255]
						: [Math.round((r0 + r1) / 2), Math.round((g0 + g1) / 2), Math.round((b0 + b1) / 2), 255],
					c0 > c1 || fourCC !== 'DXT1'
						? [Math.round((r0 + 2 * r1) / 3), Math.round((g0 + 2 * g1) / 3), Math.round((b0 + 2 * b1) / 3), 255]
						: [0, 0, 0, 0],
				];

				for (let py = 0; py < 4; py++) {
					for (let px = 0; px < 4; px++) {
						const x = bx * 4 + px;
						const y = by * 4 + py;
						if (x >= width || y >= height) {
							continue;
						}
						const idx = (indices >> ((py * 4 + px) * 2)) & 0x03;
						const col = colors[idx];
						const dst = (y * width + x) * 4;
						rgba[dst] = col[0];
						rgba[dst + 1] = col[1];
						rgba[dst + 2] = col[2];
						rgba[dst + 3] = fourCC === 'DXT1' ? col[3] : alphas[py * 4 + px];
					}
				}
			}
		}
		return { rgba, width, height };
	}

	// Uncompressed 32-bit RGBA fallback
	for (let i = 0; i < width * height && offset + 4 <= bytes.byteLength; i++) {
		rgba[i * 4] = bytes[offset];
		rgba[i * 4 + 1] = bytes[offset + 1];
		rgba[i * 4 + 2] = bytes[offset + 2];
		rgba[i * 4 + 3] = bytes[offset + 3];
		offset += 4;
	}
	return { rgba, width, height };
}

/**
 * Decodes Adobe Photoshop (`.psd`) composite image data (raw and PackBits RLE,
 * 8-bit RGB/RGBA) into RGBA pixels.
 */
export function decodePsdToRgba(bytes: Uint8Array): { rgba: Uint8ClampedArray; width: number; height: number } {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
	if (sig !== '8BPS') {
		throw new Error('Invalid PSD signature.');
	}
	const channels = view.getUint16(12, false);
	const height = view.getUint32(14, false);
	const width = view.getUint32(18, false);
	const depth = view.getUint16(22, false);
	if (depth !== 8) {
		throw new Error(`Unsupported PSD bit depth: ${depth} (only 8-bit composite PSD is supported).`);
	}

	// Skip Color Mode Data, Image Resources, and Layer/Mask Info sections
	let pos = 26;
	pos += 4 + view.getUint32(pos, false);
	pos += 4 + view.getUint32(pos, false);
	pos += 4 + view.getUint32(pos, false);

	const compression = view.getUint16(pos, false);
	pos += 2;

	const pixelCount = width * height;
	const channelData: Uint8Array[] = [];

	if (compression === 0) {
		for (let c = 0; c < Math.min(channels, 4); c++) {
			channelData.push(bytes.subarray(pos, pos + pixelCount));
			pos += pixelCount;
		}
	} else if (compression === 1) {
		// PackBits RLE: skip row byte-count table (2 bytes * height * channels)
		pos += height * channels * 2;
		for (let c = 0; c < Math.min(channels, 4); c++) {
			const out = new Uint8Array(pixelCount);
			let dst = 0;
			while (dst < pixelCount && pos < bytes.byteLength) {
				const n = view.getInt8(pos++);
				if (n >= 0) {
					const count = n + 1;
					out.set(bytes.subarray(pos, pos + count), dst);
					pos += count;
					dst += count;
				} else if (n !== -128) {
					const count = 1 - n;
					const val = bytes[pos++];
					out.fill(val, dst, Math.min(pixelCount, dst + count));
					dst += count;
				}
			}
			channelData.push(out);
		}
	} else {
		throw new Error(`Unsupported PSD compression mode: ${compression}`);
	}

	const rgba = new Uint8ClampedArray(pixelCount * 4);
	for (let i = 0; i < pixelCount; i++) {
		rgba[i * 4] = channelData[0]?.[i] ?? 255;
		rgba[i * 4 + 1] = channelData[1]?.[i] ?? channelData[0]?.[i] ?? 255;
		rgba[i * 4 + 2] = channelData[2]?.[i] ?? channelData[0]?.[i] ?? 255;
		rgba[i * 4 + 3] = channelData[3]?.[i] ?? 255;
	}
	return { rgba, width, height };
}

/**
 * Decodes browser-supported `.webp` bytes into a PNG Data URL via `createImageBitmap` + `<canvas>`.
 */
async function decodeWebpToPng(bytes: Uint8Array): Promise<UnpackedTexturePng | null> {
	if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') {
		return null;
	}
	const blob = new Blob([new Uint8Array(bytes)], { type: 'image/webp' });
	const bitmap = await createImageBitmap(blob);
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		bitmap.close();
		return null;
	}
	ctx.drawImage(bitmap, 0, 0);
	bitmap.close();
	return {
		dataUrl: canvas.toDataURL('image/png'),
		width: canvas.width,
		height: canvas.height,
	};
}

/**
 * Decodes uncompressed RGBA8 KTX2 (`.ktx2`) level-0 textures into a PNG Data URL.
 */
function decodeKtx2ToPng(bytes: Uint8Array): UnpackedTexturePng | null {
	if (bytes.byteLength < 80) {
		return null;
	}
	// Verify KTX2 12-byte magic identifier (0xAB 'K' 'T' 'X' ' ' '2' '0' ...)
	if (bytes[0] !== 0xab || bytes[1] !== 0x4b || bytes[2] !== 0x54 || bytes[3] !== 0x58) {
		return null;
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const width = view.getUint32(20, true);
	const height = view.getUint32(24, true);
	const supercompressionScheme = view.getUint32(44, true);
	const level0Offset = Number(view.getBigUint64(80, true));
	const level0Length = Number(view.getBigUint64(88, true));

	if (supercompressionScheme !== 0 || level0Offset + level0Length > bytes.byteLength) {
		return null;
	}
	if (level0Length < width * height * 4) {
		return null;
	}

	const rgba = new Uint8ClampedArray(width * height * 4);
	rgba.set(bytes.subarray(level0Offset, level0Offset + width * height * 4));
	return rgbaToPngDataUrl(rgba, width, height);
}

/**
 * Unified extended texture unpacker supporting `.dds`, `.tga`, `.ktx2`, `.psd`, and `.webp`.
 */
export async function unpackExtendedTextureToPng(
	filename: string,
	bytes: Uint8Array
): Promise<UnpackedTexturePng | null> {
	const ext = filename.split('.').pop()?.toLowerCase() ?? '';
	try {
		if (ext === 'tga') {
			const { rgba, width, height } = decodeTgaToRgba(bytes);
			return rgbaToPngDataUrl(rgba, width, height);
		}
		if (ext === 'dds') {
			const { rgba, width, height } = decodeDdsToRgba(bytes);
			return rgbaToPngDataUrl(rgba, width, height);
		}
		if (ext === 'psd') {
			const { rgba, width, height } = decodePsdToRgba(bytes);
			return rgbaToPngDataUrl(rgba, width, height);
		}
		if (ext === 'webp') {
			return await decodeWebpToPng(bytes);
		}
		if (ext === 'ktx2') {
			return decodeKtx2ToPng(bytes);
		}
	} catch (err) {
		console.warn(`[Importawhere Card] Failed to unpack extended texture "${filename}":`, err);
	}
	return null;
}

/**
 * Packs multiple texture sources into a single power-of-two Texture Atlas PNG
 * using a deterministic shelf-packing layout and returns normalized UV rectangles.
 */
export function packTextureAtlas(
	inputs: AtlasInputTexture[],
	paddingPx = 2,
	maxAtlasSize = 4096
): PackedTextureAtlas | null {
	if (typeof document === 'undefined' || inputs.length === 0) {
		return null;
	}

	// Sort tallest first to minimize vertical shelf waste
	const sorted = [...inputs].sort((a, b) => b.height - a.height);
	const totalArea = sorted.reduce(
		(sum, t) => sum + (t.width + paddingPx) * (t.height + paddingPx),
		0
	);
	let atlasWidth = 256;
	while (atlasWidth * atlasWidth < totalArea && atlasWidth < maxAtlasSize) {
		atlasWidth *= 2;
	}

	const placements: Array<{
		item: AtlasInputTexture;
		x: number;
		y: number;
	}> = [];
	let cursorX = paddingPx;
	let cursorY = paddingPx;
	let shelfHeight = 0;

	for (const item of sorted) {
		if (cursorX + item.width + paddingPx > atlasWidth) {
			cursorX = paddingPx;
			cursorY += shelfHeight + paddingPx;
			shelfHeight = 0;
		}
		placements.push({ item, x: cursorX, y: cursorY });
		cursorX += item.width + paddingPx;
		shelfHeight = Math.max(shelfHeight, item.height);
	}

	const requiredHeight = cursorY + shelfHeight + paddingPx;
	let atlasHeight = 256;
	while (atlasHeight < requiredHeight && atlasHeight < maxAtlasSize) {
		atlasHeight *= 2;
	}

	const canvas = document.createElement('canvas');
	canvas.width = atlasWidth;
	canvas.height = atlasHeight;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		return null;
	}

	const rects = new Map<string, AtlasPackedRect>();
	for (const p of placements) {
		ctx.drawImage(p.item.source, p.x, p.y, p.item.width, p.item.height);
		rects.set(p.item.id, {
			id: p.item.id,
			u0: p.x / atlasWidth,
			v0: p.y / atlasHeight,
			u1: (p.x + p.item.width) / atlasWidth,
			v1: (p.y + p.item.height) / atlasHeight,
			pixelX: p.x,
			pixelY: p.y,
			pixelWidth: p.item.width,
			pixelHeight: p.item.height,
		});
	}

	return {
		dataUrl: canvas.toDataURL('image/png'),
		width: atlasWidth,
		height: atlasHeight,
		rects,
	};
}
