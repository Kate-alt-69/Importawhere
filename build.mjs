/**
 * Importawhere v0.3.0 Build & Expansion Card Packager (`build.mjs`)
 *
 * Self-hosted distribution build pipeline:
 * 1. Bundles `src/index.ts` -> `dist/blockbench-importawhere.js` (aliasing `three` and `jszip`
 *    to Blockbench's runtime globals without any 2 MB plugin-store compromise).
 * 2. Bundles `expansion/src/index.ts` -> `card_bundle.js` (CommonJS module invoked
 *    by `src/expansion/card_loader.ts`).
 * 3. Packages `dist/expansion.001.card` as a standard `.zip` archive containing:
 *    - `manifest.json` (revision 001, SemVer 0.0.1, min_importawhere_version 0.3.0)
 *    - `card_bundle.js`
 *    - `setup.py` (cross-platform Python 3 installer)
 *    - `setup.js` (cross-platform Node.js installer)
 */

import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const isWatchMode = process.argv.includes('--watch');
const isCardOnly = process.argv.includes('--card-only');
const CARD_ARCHIVE_NAME = 'expansion.001.card';

/**
 * Generates an ESM shim module that forwards every named export of the installed
 * `three` package to Blockbench's runtime `globalThis.THREE`.
 * Falls back to a CommonJS proxy module if `three` cannot be evaluated in Node.
 */
async function buildThreeShimSource() {
	try {
		const threeModule = await import('three');
		const validIdentifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
		const exportNames = Object.keys(threeModule)
			.filter((key) => key !== 'default' && validIdentifier.test(key))
			.sort();

		if (exportNames.length === 0) {
			return 'module.exports = globalThis.THREE;';
		}

		return [
			'const T = globalThis.THREE;',
			'export default T;',
			`export const { ${exportNames.join(', ')} } = T;`,
		].join('\n');
	} catch {
		return 'module.exports = globalThis.THREE;';
	}
}

const threeShimContents = await buildThreeShimSource();

/**
 * Custom esbuild plugin that redirects bare `import ... from 'three'` calls
 * to Blockbench's global `THREE` namespace and `jszip` to `globalThis.JSZip`,
 * while allowing esbuild to bundle `three/addons/*` cleanly.
 */
const blockbenchGlobalThreePlugin = {
	name: 'blockbench-global-three',
	setup(build) {
		build.onResolve({ filter: /^three$/ }, (args) => ({
			path: args.path,
			namespace: 'bb-global-three',
		}));

		build.onLoad({ filter: /.*/, namespace: 'bb-global-three' }, () => ({
			contents: threeShimContents,
			loader: 'js',
		}));

		build.onResolve({ filter: /^jszip$/ }, (args) => ({
			path: args.path,
			namespace: 'bb-global-jszip',
		}));

		build.onLoad({ filter: /.*/, namespace: 'bb-global-jszip' }, () => ({
			contents: 'export default globalThis.JSZip;',
			loader: 'js',
		}));
	},
};

/**
 * Computes standard IEEE 802.3 CRC-32 for ZIP archive entries without external dependencies.
 */
const CRC32_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let c = i;
		for (let k = 0; k < 8; k++) {
			c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
		}
		table[i] = c >>> 0;
	}
	return table;
})();

function crc32(buf) {
	let crc = 0xffffffff;
	for (let i = 0; i < buf.length; i++) {
		crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Writes a standard DEFLATE-compressed ZIP archive from an array of `{ name, data }` entries.
 * Works cross-platform in pure Node.js without shelling out to OS zip utilities.
 */
function writeZipArchive(outputPath, entries) {
	const localParts = [];
	const centralParts = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBytes = Buffer.from(entry.name, 'utf8');
		const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
		const compressed = zlib.deflateRawSync(rawData, { level: 9 });
		const checksum = crc32(rawData);

		// Local File Header (30 bytes + filename)
		const localHeader = Buffer.alloc(30);
		localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
		localHeader.writeUInt16LE(20, 4);         // Version needed (2.0)
		localHeader.writeUInt16LE(0, 6);          // General purpose flags
		localHeader.writeUInt16LE(8, 8);          // Compression method: DEFLATE
		localHeader.writeUInt16LE(0, 10);         // Mod time
		localHeader.writeUInt16LE(0, 12);         // Mod date
		localHeader.writeUInt32LE(checksum, 14);
		localHeader.writeUInt32LE(compressed.length, 18);
		localHeader.writeUInt32LE(rawData.length, 22);
		localHeader.writeUInt16LE(nameBytes.length, 26);
		localHeader.writeUInt16LE(0, 28);         // Extra field length

		localParts.push(localHeader, nameBytes, compressed);

		// Central Directory Header (46 bytes + filename)
		const centralHeader = Buffer.alloc(46);
		centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
		centralHeader.writeUInt16LE(20, 4);         // Version made by
		centralHeader.writeUInt16LE(20, 6);         // Version needed
		centralHeader.writeUInt16LE(0, 8);          // Flags
		centralHeader.writeUInt16LE(8, 10);         // DEFLATE
		centralHeader.writeUInt16LE(0, 12);         // Mod time
		centralHeader.writeUInt16LE(0, 14);         // Mod date
		centralHeader.writeUInt32LE(checksum, 16);
		centralHeader.writeUInt32LE(compressed.length, 20);
		centralHeader.writeUInt32LE(rawData.length, 24);
		centralHeader.writeUInt16LE(nameBytes.length, 28);
		centralHeader.writeUInt16LE(0, 30);         // Extra length
		centralHeader.writeUInt16LE(0, 32);         // Comment length
		centralHeader.writeUInt16LE(0, 34);         // Disk number
		centralHeader.writeUInt16LE(0, 36);         // Internal attrs
		centralHeader.writeUInt32LE(0, 38);         // External attrs
		centralHeader.writeUInt32LE(offset, 42);    // Local header offset

		centralParts.push(centralHeader, nameBytes);
		offset += localHeader.length + nameBytes.length + compressed.length;
	}

	const centralDirBuffer = Buffer.concat(centralParts);
	const endRecord = Buffer.alloc(22);
	endRecord.writeUInt32LE(0x06054b50, 0);           // End of central directory signature
	endRecord.writeUInt16LE(0, 4);                    // Disk number
	endRecord.writeUInt16LE(0, 6);                    // Central dir start disk
	endRecord.writeUInt16LE(entries.length, 8);       // Entries on this disk
	endRecord.writeUInt16LE(entries.length, 10);      // Total entries
	endRecord.writeUInt32LE(centralDirBuffer.length, 12);
	endRecord.writeUInt32LE(offset, 16);              // Offset of central directory
	endRecord.writeUInt16LE(0, 20);                   // Comment length

	const finalZip = Buffer.concat([...localParts, centralDirBuffer, endRecord]);
	fs.mkdirSync(path.dirname(outputPath), { recursive: true });
	fs.writeFileSync(outputPath, finalZip);
}

/**
 * Logs build output size informatively (no 2 MB store cap restriction for self-hosted builds).
 */
function reportOutputSize(outputPath, label) {
	if (!fs.existsSync(outputPath)) {
		return;
	}
	const sizeKB = (fs.statSync(outputPath).size / 1024).toFixed(1);
	console.log(`[Importawhere] Built ${label}: ${outputPath} (${sizeKB} KB)`);
}

const basePluginBuildOptions = {
	entryPoints: ['src/index.ts'],
	bundle: true,
	format: 'iife',
	platform: 'browser',
	target: ['es2022'],
	minify: !isWatchMode,
	sourcemap: isWatchMode ? 'inline' : false,
	outfile: path.join('dist', 'blockbench-importawhere.js'),
	plugins: [blockbenchGlobalThreePlugin],
	define: {
		'process.env.NODE_ENV': JSON.stringify(isWatchMode ? 'development' : 'production'),
	},
};

const cardBundleBuildOptions = {
	entryPoints: ['expansion/src/index.ts'],
	bundle: true,
	format: 'cjs',
	platform: 'browser',
	target: ['es2022'],
	minify: !isWatchMode,
	sourcemap: false,
	write: false,
	plugins: [blockbenchGlobalThreePlugin],
	define: {
		'process.env.NODE_ENV': JSON.stringify(isWatchMode ? 'development' : 'production'),
	},
};

/**
 * Builds the Expansion Card JS bundle and packages `dist/expansion.001.card`.
 */
async function buildExpansionCardArchive() {
	const result = await esbuild.build(cardBundleBuildOptions);
	const cardBundleCode = result.outputFiles[0].contents;

	const archiveEntries = [
		{ name: 'manifest.json', data: fs.readFileSync(path.join('expansion', 'manifest.json')) },
		{ name: 'card_bundle.js', data: cardBundleCode },
		{ name: 'setup.py', data: fs.readFileSync(path.join('expansion', 'setup.py')) },
		{ name: 'setup.js', data: fs.readFileSync(path.join('expansion', 'setup.js')) },
	];

	const archivePath = path.join('dist', CARD_ARCHIVE_NAME);
	writeZipArchive(archivePath, archiveEntries);
	reportOutputSize(archivePath, 'Expansion Card archive');
}

if (isWatchMode) {
	const ctx = await esbuild.context(basePluginBuildOptions);
	await ctx.watch();
	console.log('[Importawhere] Watching src/ for changes...');
} else {
	if (!isCardOnly) {
		await esbuild.build(basePluginBuildOptions);
		reportOutputSize(basePluginBuildOptions.outfile, 'Base plugin');
	}
	await buildExpansionCardArchive();
}
