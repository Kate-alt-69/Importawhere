/**
 * Importawhere Expansion Card Entry Point (`expansion/src/index.ts`)
 *
 * Packaged inside `dist/expansion.001.card` as `card_bundle.js`.
 * Invoked by `src/expansion/card_loader.ts` when a valid `.card` archive is
 * discovered in `<BlockbenchUserData>/importawhere/cards/`.
 *
 * Registers all modular Expansion Card capabilities:
 * - Native `.blend` static parser (2.63–5.x, Gzip/Zstd, dynamic SDNA, Append UI)
 * - Installed-Software Headless Fallback Engine (Blender, C4D, Houdini, Maya, 3ds Max)
 * - Draco & Meshopt `.glb` decompression chips
 * - Extended texture unpacker (`.dds`, `.tga`, `.ktx2`, `.psd`, `.webp` -> `.png`)
 * - Direct static parsers for `.vrm`, `.ma`, `.pmx`/`.vmd`, and `.rbxmx`
 */

import type { ExpansionCardHostApi } from '../../src/expansion/card_loader';
import { handleBlendFileImport } from './blend_parser';
import {
	detectInstalledSoftware,
	handleNativeHookImport,
} from './native_hooks';
import {
	attachDracoAndMeshoptDecoders,
	unpackExtendedTextureToPng,
} from './heavy_decoders';
import { handleExtraFormatImport } from './extra_formats';

/**
 * Main registration hook called by Importawhere's `card_loader.ts`.
 */
export function registerExpansionCard(host: ExpansionCardHostApi): void {
	// Register native static `.blend` parser (with Append virtual folder browser + fallback hook)
	host.registerFileHandler(['expansion_blend'], (ctx) => handleBlendFileImport(host, ctx));
	host.registerModuleName('Native .blend Static Parser (2.63-5.x + SDNA)');
	host.registerModuleName('Blender Append-Style Virtual Folder Browser');

	// Register headless hooks for proprietary software formats (.c4d, .hip/.hiplc/.hipnc, .mb, .max)
	host.registerFileHandler(['expansion_native_hook'], async (ctx) => {
		const software = ctx.format.nativeSoftware;
		if (!software) {
			throw new Error(`No native software hook configured for .${ctx.format.extension}`);
		}
		await handleNativeHookImport(host, software, ctx);
	});
	host.registerSoftwareDetector((software, customPaths) =>
		detectInstalledSoftware(host, software, customPaths)
	);
	host.registerModuleName('Installed-Software Headless Hooks (Blender, C4D, Houdini, Maya, 3ds Max)');

	// Register Draco & Meshopt decompression chips for GLTFLoader
	host.registerGltfEnhancer(attachDracoAndMeshoptDecoders);
	host.registerModuleName('Draco & Meshopt .glb Decoders');

	// Register extended texture unpacker (.dds, .tga, .ktx2, .psd, .webp -> .png)
	host.registerTextureDecoder(unpackExtendedTextureToPng);
	host.registerModuleName('Extended Texture Unpacker (.dds, .tga, .ktx2, .psd, .webp) + Atlas Packer');

	// Register direct static parsers for extra open/documented formats (.vrm, .ma, .pmx/.vmd, .rbxmx)
	host.registerFileHandler(
		[
			'expansion_vrm',
			'expansion_maya_ascii',
			'expansion_pmx',
			'expansion_vmd',
			'expansion_rbxmx',
		],
		(ctx) => handleExtraFormatImport(host, ctx)
	);
	host.registerModuleName('Extra Project Parsers (.vrm, .ma, .pmx/.vmd, .rbxmx)');
}
