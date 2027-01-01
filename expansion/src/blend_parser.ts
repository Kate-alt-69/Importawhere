/**
 * Native `.blend` Static Parser & Append-Style Virtual Folder Browser
 * (`expansion/src/blend_parser.ts`)
 *
 * Pure static binary reader for Blender `.blend` project files:
 * - Decompresses Gzip (0x1F 0x8B, Classic 2.x) and Zstandard (0x28 0xB5 0x2F 0xFD, 3.0+)
 * - Reads both the standard 12-byte header (`BLENDER...`) and Blender 5.0+'s
 *   17-byte header (`BLENDER17-01v0500` with 64-bit block sizes)
 * - Enforces the Version Cutoff Guard: supports Classic 2.x (2.63–2.93),
 *   3.x (3.0–3.6), 4.x (4.0–4.5), and 5.0+, immediately rejecting Ancient
 *   Blender files (< 2.63, pre-BMesh) with a clear prompt and optional
 *   installed-Blender fallback button
 * - Dynamically parses the `DNA1` (`SDNA`) struct table so both legacy BMesh
 *   (`MVert`/`MPoly`/`MLoop`) and modern CustomData layers (`.position`,
 *   `.corner_vert`, `poly_offset_indices`) decode through one reader with
 *   per-ID `DATA` block scoping (preventing reused pointer corruption in 3.x/5.0+)
 * - Presents a Blender Append-Style Virtual Folder Browser UI (`Collection/`,
 *   `Object/`, `Mesh/`, `Armature/`, `Material/`, `Image/` + toggleable flat view)
 */

import type * as THREE from 'three';
import type {
	ExpansionCardHostApi,
	ExpansionImportContext,
} from '../../src/expansion/card_loader';
import {
	detectInstalledSoftware,
	handleNativeHookImport,
} from './native_hooks';

/** Minimum supported Blender version (2.63 introduced BMesh) */
export const MIN_BLENDER_VERSION_NUM = 263;

/** Parsed `.blend` file header supporting both 12-byte classic and 17-byte 5.0+ layouts */
export interface BlendHeader {
	headerBytes: number;
	pointerSize: 4 | 8;
	littleEndian: boolean;
	/** Numeric version (e.g. 263 for 2.63, 306 for 3.6, 402 for 4.2, 500 for 5.0) */
	versionNumber: number;
	/** Display string (e.g. "2.1", "2.93", "4.2", "5.0") */
	versionDisplay: string;
	/** True when using Blender 5.0+ 17-byte header with 64-bit block lengths */
	isLargeBHead: boolean;
}

/** Single file block (`BHead`) scanned from a `.blend` stream */
export interface BlendBlock {
	code: string;
	size: number;
	oldAddress: bigint;
	sdnaIndex: number;
	count: number;
	dataOffset: number;
	/** Owning top-level ID block address for per-ID DATA scoping */
	ownerIdAddress: bigint | null;
}

/** Parsed SDNA struct field descriptor */
export interface SdnaField {
	name: string;
	cleanName: string;
	typeName: string;
	typeIndex: number;
	offset: number;
	size: number;
	isPointer: boolean;
	arrayLength: number;
}

/** Parsed SDNA struct definition */
export interface SdnaStruct {
	index: number;
	typeName: string;
	size: number;
	fields: SdnaField[];
	fieldMap: Map<string, SdnaField>;
}

/** Dynamic DNA1 catalog decoded from the `.blend` file */
export interface SdnaCatalog {
	names: string[];
	types: string[];
	typeLengths: number[];
	structs: SdnaStruct[];
	structsByName: Map<string, SdnaStruct>;
}

/** Virtual folder categories matching Blender's Append browser */
export type BlendVirtualFolder =
	| 'Collection'
	| 'Object'
	| 'Mesh'
	| 'Armature'
	| 'Material'
	| 'Image';

/** High-level data-block entry displayed in the Append-Style Virtual Folder Browser */
export interface BlendDataBlockEntry {
	id: string;
	folder: BlendVirtualFolder;
	code: string;
	name: string;
	oldAddress: bigint;
	block: BlendBlock;
	/** Scoped DATA blocks belonging exclusively to this ID block */
	scopedDataBlocks: Map<bigint, BlendBlock>;
	detailLabel: string;
}

/** Complete parsed static `.blend` document */
export interface ParsedBlendFile {
	header: BlendHeader;
	dna: SdnaCatalog;
	bytes: Uint8Array;
	view: DataView;
	entries: BlendDataBlockEntry[];
	entriesByFolder: Record<BlendVirtualFolder, BlendDataBlockEntry[]>;
}

interface NodeZlib {
	gunzipSync(buf: Uint8Array): Uint8Array;
	zstdDecompressSync?: (buf: Uint8Array) => Uint8Array;
}

/**
 * Formats a numeric Blender version code (e.g. `210` -> `"2.1"`, `293` -> `"2.93"`,
 * `402` -> `"4.2"`, `500` -> `"5.0"`) for clear user-facing diagnostics.
 */
export function formatBlenderVersion(versionNum: number): string {
	const major = Math.floor(versionNum / 100);
	const minor = versionNum % 100;
	if (major === 2 && minor < 10) {
		return `${major}.0${minor}`;
	}
	if (major === 2 && minor % 10 === 0 && minor < 60) {
		return `${major}.${minor / 10}`;
	}
	return `${major}.${minor}`;
}

/**
 * Decompresses Gzip (`0x1F 0x8B`) or Zstandard (`0x28 0xB5 0x2F 0xFD`) `.blend`
 * streams into raw uncompressed bytes.
 */
export async function decompressBlendBytes(
	host: ExpansionCardHostApi,
	input: Uint8Array
): Promise<Uint8Array> {
	if (input.byteLength < 12) {
		throw new Error('File is too small to be a valid .blend archive.');
	}

	// Detect Gzip magic bytes (0x1F 0x8B — Classic Blender 2.x compressed .blend)
	if (input[0] === 0x1f && input[1] === 0x8b) {
		const zlibMod = host.requireNode<NodeZlib>('zlib');
		if (zlibMod?.gunzipSync) {
			return new Uint8Array(zlibMod.gunzipSync(input));
		}
		if (typeof DecompressionStream !== 'undefined') {
			const stream = new Blob([new Uint8Array(input)]).stream().pipeThrough(new DecompressionStream('gzip'));
			const ab = await new Response(stream).arrayBuffer();
			return new Uint8Array(ab);
		}
		throw new Error('Gzip decompression is unavailable in this environment.');
	}

	// Detect Zstandard magic bytes (0x28 0xB5 0x2F 0xFD — Blender 3.0+ compressed .blend)
	if (
		input[0] === 0x28
		&& input[1] === 0xb5
		&& input[2] === 0x2f
		&& input[3] === 0xfd
	) {
		const zlibMod = host.requireNode<NodeZlib>('zlib');
		if (zlibMod?.zstdDecompressSync) {
			return new Uint8Array(zlibMod.zstdDecompressSync(input));
		}
		return decompressZstdBasicFrames(input);
	}

	return input;
}

/**
 * Minimal pure-TypeScript Zstandard frame decoder supporting Raw and RLE blocks
 * (and surfacing a clear hint to use the installed Blender fallback if a complex
 * FSE-compressed Zstd frame is encountered on an older Node runtime without native Zstd).
 */
function decompressZstdBasicFrames(src: Uint8Array): Uint8Array {
	const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
	let pos = 0;
	const chunks: Uint8Array[] = [];

	while (pos + 4 <= src.byteLength) {
		const magic = view.getUint32(pos, true);
		if (magic !== 0xfd2fb528) {
			break;
		}
		pos += 4;
		if (pos >= src.byteLength) {
			break;
		}

		const descriptor = src[pos++];
		const fcsFlag = (descriptor >> 6) & 0x03;
		const singleSegment = Boolean((descriptor >> 5) & 0x01);
		const dictIdFlag = descriptor & 0x03;

		if (!singleSegment) {
			pos += 1; // Window descriptor
		}
		const dictIdSizes = [0, 1, 2, 4];
		pos += dictIdSizes[dictIdFlag];

		const fcsSizes = [singleSegment ? 1 : 0, 2, 4, 8];
		pos += fcsSizes[fcsFlag];

		let lastBlock = false;
		while (!lastBlock && pos + 3 <= src.byteLength) {
			const header24 = src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16);
			pos += 3;
			lastBlock = Boolean(header24 & 1);
			const blockType = (header24 >> 1) & 0x03;
			const blockSize = header24 >> 3;

			if (blockType === 0) {
				// Raw uncompressed block
				chunks.push(src.subarray(pos, pos + blockSize));
				pos += blockSize;
			} else if (blockType === 1) {
				// RLE block
				const repeated = src[pos++];
				const out = new Uint8Array(blockSize);
				out.fill(repeated);
				chunks.push(out);
			} else {
				throw new Error(
					'This .blend file uses Zstandard FSE compression and requires Node 22+ native Zstd or the installed Blender fallback.'
				);
			}
		}

		// Skip optional 4-byte content checksum
		if ((descriptor >> 2) & 0x01) {
			pos += 4;
		}
	}

	const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
	const merged = new Uint8Array(totalLen);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return merged;
}

/**
 * Parses either a classic 12-byte `.blend` header (`BLENDER-v306`) or a
 * Blender 5.0+ 17-byte header (`BLENDER17-01v0500`).
 */
export function parseBlendHeader(bytes: Uint8Array): BlendHeader {
	const ascii = (start: number, len: number) =>
		String.fromCharCode(...bytes.subarray(start, start + len));

	if (ascii(0, 7) !== 'BLENDER') {
		throw new Error('Invalid .blend file: missing "BLENDER" magic header.');
	}

	// Blender 5.0+ 17-byte header: "BLENDER" + "17" + "-" + "01" + "v"/"V" + "0500"
	const maybeHeaderLen = ascii(7, 2);
	if (maybeHeaderLen === '17' && bytes.byteLength >= 17) {
		const ptrChar = ascii(9, 1);
		const endianChar = ascii(12, 1);
		const verStr = ascii(13, 4);
		const versionNumber = parseInt(verStr, 10) || 500;
		return {
			headerBytes: 17,
			pointerSize: ptrChar === '_' ? 4 : 8,
			littleEndian: endianChar !== 'V',
			versionNumber,
			versionDisplay: formatBlenderVersion(versionNumber),
			isLargeBHead: true,
		};
	}

	// Classic 12-byte header: "BLENDER" + "_"/"-" + "v"/"V" + "293"
	const ptrChar = ascii(7, 1);
	const endianChar = ascii(8, 1);
	const verStr = ascii(9, 3);
	const versionNumber = parseInt(verStr, 10) || 0;
	return {
		headerBytes: 12,
		pointerSize: ptrChar === '_' ? 4 : 8,
		littleEndian: endianChar !== 'V',
		versionNumber,
		versionDisplay: formatBlenderVersion(versionNumber),
		isLargeBHead: false,
	};
}

/**
 * Reads a null-terminated ASCII string from a Uint8Array.
 */
function readCString(bytes: Uint8Array, offset: number, maxLen: number): string {
	let end = offset;
	const limit = Math.min(bytes.byteLength, offset + maxLen);
	while (end < limit && bytes[end] !== 0) {
		end++;
	}
	return String.fromCharCode(...bytes.subarray(offset, end));
}

/**
 * Reads a 4-byte or 8-byte pointer address as a BigInt.
 */
function readPointer(view: DataView, offset: number, pointerSize: 4 | 8, le: boolean): bigint {
	if (pointerSize === 8) {
		return view.getBigUint64(offset, le);
	}
	return BigInt(view.getUint32(offset, le));
}

/**
 * Scans all `BHead` blocks across the `.blend` stream, tagging each `DATA` block
 * with its owning top-level ID block address (`ownerIdAddress`) so reused memory
 * addresses across Blender 3.x / 5.0+ IDs never collide.
 */
function scanBlendBlocks(bytes: Uint8Array, view: DataView, header: BlendHeader): BlendBlock[] {
	const blocks: BlendBlock[] = [];
	const le = header.littleEndian;
	let pos = header.headerBytes;
	let currentOwnerId: bigint | null = null;

	const idCodes = new Set(['OB', 'ME', 'AR', 'GR', 'CL', 'MA', 'IM', 'SC', 'AC', 'CA', 'LA']);

	while (pos + 16 <= bytes.byteLength) {
		const code = readCString(bytes, pos, 4).replace(/\0/g, '').trim();
		if (!code) {
			break;
		}

		let size = 0;
		let oldAddress = 0n;
		let sdnaIndex = 0;
		let count = 0;
		let bheadSize = 0;

		if (header.isLargeBHead) {
			// Blender 5.0+ Large BHead (40 bytes):
			// code[4], sdna_index(i32), old(u64), len(i64), count(i64), pad(8) -> 40 bytes
			if (pos + 40 > bytes.byteLength) {
				break;
			}
			sdnaIndex = view.getInt32(pos + 4, le);
			oldAddress = view.getBigUint64(pos + 8, le);
			size = Number(view.getBigInt64(pos + 16, le));
			count = Number(view.getBigInt64(pos + 24, le));
			bheadSize = 40;
		} else if (header.pointerSize === 8) {
			// Classic 64-bit BHead (24 bytes): code[4], len(i32), old(u64), sdna(i32), nr(i32)
			if (pos + 24 > bytes.byteLength) {
				break;
			}
			size = view.getInt32(pos + 4, le);
			oldAddress = view.getBigUint64(pos + 8, le);
			sdnaIndex = view.getInt32(pos + 16, le);
			count = view.getInt32(pos + 20, le);
			bheadSize = 24;
		} else {
			// Classic 32-bit BHead (20 bytes): code[4], len(i32), old(u32), sdna(i32), nr(i32)
			if (pos + 20 > bytes.byteLength) {
				break;
			}
			size = view.getInt32(pos + 4, le);
			oldAddress = BigInt(view.getUint32(pos + 8, le));
			sdnaIndex = view.getInt32(pos + 12, le);
			count = view.getInt32(pos + 16, le);
			bheadSize = 20;
		}

		const dataOffset = pos + bheadSize;
		if (size < 0 || dataOffset + size > bytes.byteLength) {
			break;
		}

		if (idCodes.has(code)) {
			currentOwnerId = oldAddress;
		} else if (code !== 'DATA') {
			currentOwnerId = null;
		}

		blocks.push({
			code,
			size,
			oldAddress,
			sdnaIndex,
			count,
			dataOffset,
			ownerIdAddress: code === 'DATA' ? currentOwnerId : oldAddress,
		});

		pos = dataOffset + size;
		if (code === 'ENDB') {
			break;
		}
	}

	return blocks;
}

/**
 * Parses a field name declaration like `*mvert` or `obmat[4][4]` into its
 * clean identifier, pointer flag, and total array element count.
 */
function parseSdnaFieldDecl(rawName: string): {
	cleanName: string;
	isPointer: boolean;
	arrayLength: number;
} {
	const isPointer = rawName.startsWith('*') || rawName.startsWith('(*');
	let arrayLength = 1;
	const arrayRegex = /\[(\d+)\]/g;
	let match: RegExpExecArray | null;
	while ((match = arrayRegex.exec(rawName)) !== null) {
		arrayLength *= parseInt(match[1], 10) || 1;
	}
	const cleanName = rawName
		.replace(/^\*+/, '')
		.replace(/^\(\*/, '')
		.replace(/\)\(.*$/, '')
		.replace(/\[.*$/, '')
		.trim();
	return { cleanName, isPointer, arrayLength };
}

/**
 * Dynamically decodes the `DNA1` (`SDNA`) block so any Blender 2.63–5.x struct
 * layout can be read without hardcoded byte offsets.
 */
function parseSdnaCatalog(
	bytes: Uint8Array,
	view: DataView,
	dnaBlock: BlendBlock,
	header: BlendHeader
): SdnaCatalog {
	const le = header.littleEndian;
	let pos = dnaBlock.dataOffset;
	const end = dnaBlock.dataOffset + dnaBlock.size;

	const align4 = () => {
		pos = (pos + 3) & ~3;
	};
	const readTag = () => {
		const tag = readCString(bytes, pos, 4);
		pos += 4;
		return tag;
	};

	if (readTag() !== 'SDNA') {
		throw new Error('DNA1 block is missing SDNA header.');
	}

	// NAME section
	if (readTag() !== 'NAME') {
		throw new Error('SDNA is missing NAME section.');
	}
	const nameCount = view.getInt32(pos, le);
	pos += 4;
	const names: string[] = [];
	for (let i = 0; i < nameCount && pos < end; i++) {
		const s = readCString(bytes, pos, end - pos);
		names.push(s);
		pos += s.length + 1;
	}
	align4();

	// TYPE section
	if (readTag() !== 'TYPE') {
		throw new Error('SDNA is missing TYPE section.');
	}
	const typeCount = view.getInt32(pos, le);
	pos += 4;
	const types: string[] = [];
	for (let i = 0; i < typeCount && pos < end; i++) {
		const s = readCString(bytes, pos, end - pos);
		types.push(s);
		pos += s.length + 1;
	}
	align4();

	// TLEN section
	if (readTag() !== 'TLEN') {
		throw new Error('SDNA is missing TLEN section.');
	}
	const typeLengths: number[] = [];
	for (let i = 0; i < typeCount; i++) {
		typeLengths.push(view.getInt16(pos, le));
		pos += 2;
	}
	align4();

	// STRC section
	if (readTag() !== 'STRC') {
		throw new Error('SDNA is missing STRC section.');
	}
	const structCount = view.getInt32(pos, le);
	pos += 4;

	const structs: SdnaStruct[] = [];
	const structsByName = new Map<string, SdnaStruct>();

	for (let s = 0; s < structCount; s++) {
		const typeIndex = view.getInt16(pos, le);
		const fieldCount = view.getInt16(pos + 2, le);
		pos += 4;

		const fields: SdnaField[] = [];
		const fieldMap = new Map<string, SdnaField>();
		let fieldOffset = 0;

		for (let f = 0; f < fieldCount; f++) {
			const fTypeIdx = view.getInt16(pos, le);
			const fNameIdx = view.getInt16(pos + 2, le);
			pos += 4;

			const rawName = names[fNameIdx] ?? `field_${f}`;
			const typeName = types[fTypeIdx] ?? 'unknown';
			const parsedDecl = parseSdnaFieldDecl(rawName);
			const elemSize = parsedDecl.isPointer
				? header.pointerSize
				: (typeLengths[fTypeIdx] ?? 0);
			const totalSize = elemSize * parsedDecl.arrayLength;

			const field: SdnaField = {
				name: rawName,
				cleanName: parsedDecl.cleanName,
				typeName,
				typeIndex: fTypeIdx,
				offset: fieldOffset,
				size: totalSize,
				isPointer: parsedDecl.isPointer,
				arrayLength: parsedDecl.arrayLength,
			};
			fields.push(field);
			fieldMap.set(field.cleanName, field);
			fieldOffset += totalSize;
		}

		const structTypeName = types[typeIndex] ?? `Struct_${s}`;
		const structDef: SdnaStruct = {
			index: s,
			typeName: structTypeName,
			size: typeLengths[typeIndex] ?? fieldOffset,
			fields,
			fieldMap,
		};
		structs.push(structDef);
		structsByName.set(structTypeName, structDef);
	}

	return { names, types, typeLengths, structs, structsByName };
}

/**
 * Extracts the human-readable Blender ID name (stripping the 2-char prefix like `OBCube` -> `Cube`).
 */
function readBlendIdName(
	bytes: Uint8Array,
	block: BlendBlock,
	dna: SdnaCatalog
): string {
	const structDef = dna.structs[block.sdnaIndex];
	const idField = structDef?.fieldMap.get('id');
	const idStruct = dna.structsByName.get('ID');
	const nameField = idStruct?.fieldMap.get('name');
	const nameOffset = block.dataOffset + (idField?.offset ?? 0) + (nameField?.offset ?? 32);
	const raw = readCString(bytes, nameOffset, 66);
	if (raw.length > 2) {
		return raw.slice(2);
	}
	return raw || `${block.code}_${block.oldAddress.toString(16)}`;
}

/**
 * Reads an integer field from a struct instance using its dynamic SDNA offset.
 */
function readStructInt(
	view: DataView,
	baseOffset: number,
	structDef: SdnaStruct | undefined,
	fieldName: string,
	le: boolean
): number {
	const field = structDef?.fieldMap.get(fieldName);
	if (!field) {
		return 0;
	}
	if (field.size === 2) {
		return view.getInt16(baseOffset + field.offset, le);
	}
	return view.getInt32(baseOffset + field.offset, le);
}

/**
 * Reads a pointer field from a struct instance using its dynamic SDNA offset.
 */
function readStructPtr(
	view: DataView,
	baseOffset: number,
	structDef: SdnaStruct | undefined,
	fieldName: string,
	header: BlendHeader
): bigint {
	const field = structDef?.fieldMap.get(fieldName);
	if (!field) {
		return 0n;
	}
	return readPointer(view, baseOffset + field.offset, header.pointerSize, header.littleEndian);
}

/**
 * Parses a raw (already decompressed) `.blend` buffer into its header, dynamic
 * SDNA table, and Append-Style Virtual Folder entries with per-ID DATA scoping.
 */
export function parseBlendDocument(bytes: Uint8Array): ParsedBlendFile {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const header = parseBlendHeader(bytes);

	if (header.versionNumber < MIN_BLENDER_VERSION_NUM) {
		throw new Error(
			`This Blender file is ${header.versionDisplay} (Legacy). The plugin doesn't support Legacy Blender files — only 2.63 and up.`
		);
	}

	const blocks = scanBlendBlocks(bytes, view, header);
	const dnaBlock = blocks.find((b) => b.code === 'DNA1');
	if (!dnaBlock) {
		throw new Error('Could not locate DNA1 (SDNA) struct table inside .blend file.');
	}
	const dna = parseSdnaCatalog(bytes, view, dnaBlock, header);

	// Group DATA blocks by their owning top-level ID address
	const dataByOwner = new Map<bigint, Map<bigint, BlendBlock>>();
	for (const blk of blocks) {
		if (blk.code === 'DATA' && blk.ownerIdAddress !== null) {
			let bucket = dataByOwner.get(blk.ownerIdAddress);
			if (!bucket) {
				bucket = new Map<bigint, BlendBlock>();
				dataByOwner.set(blk.ownerIdAddress, bucket);
			}
			bucket.set(blk.oldAddress, blk);
		}
	}

	const codeToFolder: Record<string, BlendVirtualFolder> = {
		GR: 'Collection',
		CL: 'Collection',
		OB: 'Object',
		ME: 'Mesh',
		AR: 'Armature',
		MA: 'Material',
		IM: 'Image',
	};

	const entriesByFolder: Record<BlendVirtualFolder, BlendDataBlockEntry[]> = {
		Collection: [],
		Object: [],
		Mesh: [],
		Armature: [],
		Material: [],
		Image: [],
	};
	const entries: BlendDataBlockEntry[] = [];

	for (const blk of blocks) {
		const folder = codeToFolder[blk.code];
		if (!folder) {
			continue;
		}
		const name = readBlendIdName(bytes, blk, dna);
		const scopedDataBlocks = dataByOwner.get(blk.oldAddress) ?? new Map<bigint, BlendBlock>();

		let detailLabel: string = folder;
		if (folder === 'Mesh') {
			const meStruct = dna.structs[blk.sdnaIndex];
			const totvert =
				readStructInt(view, blk.dataOffset, meStruct, 'totvert', header.littleEndian)
				|| readStructInt(view, blk.dataOffset, meStruct, 'verts_num', header.littleEndian);
			const totpoly =
				readStructInt(view, blk.dataOffset, meStruct, 'totpoly', header.littleEndian)
				|| readStructInt(view, blk.dataOffset, meStruct, 'faces_num', header.littleEndian);
			detailLabel = `${totvert} verts, ${totpoly} faces`;
		}

		const entry: BlendDataBlockEntry = {
			id: `${folder}_${blk.oldAddress.toString(16)}`,
			folder,
			code: blk.code,
			name,
			oldAddress: blk.oldAddress,
			block: blk,
			scopedDataBlocks,
			detailLabel,
		};
		entries.push(entry);
		entriesByFolder[folder].push(entry);
	}

	return {
		header,
		dna,
		bytes,
		view,
		entries,
		entriesByFolder,
	};
}

/**
 * Decodes a single `Mesh` data-block into a `THREE.Mesh`, supporting both:
 * - Legacy BMesh (`MVert`, `MPoly`, `MLoop` pointers on `Mesh`)
 * - Modern Blender 3.5+ / 4.x / 5.0+ CustomData layers (`.position`, `.corner_vert`, `poly_offset_indices`)
 * Uses per-ID `scopedDataBlocks` so reused pointers never corrupt geometry.
 */
function buildThreeMeshFromBlendEntry(
	host: ExpansionCardHostApi,
	doc: ParsedBlendFile,
	meshEntry: BlendDataBlockEntry
): THREE.Mesh | null {
	const T = host.THREE;
	const { view, dna, header } = doc;
	const le = header.littleEndian;
	const blk = meshEntry.block;
	const meStruct = dna.structs[blk.sdnaIndex];
	if (!meStruct) {
		return null;
	}

	const totvert =
		readStructInt(view, blk.dataOffset, meStruct, 'totvert', le)
		|| readStructInt(view, blk.dataOffset, meStruct, 'verts_num', le);
	const totpoly =
		readStructInt(view, blk.dataOffset, meStruct, 'totpoly', le)
		|| readStructInt(view, blk.dataOffset, meStruct, 'faces_num', le);

	const positions: number[] = [];
	const indices: number[] = [];

	// Path A: Legacy BMesh (mvert / mpoly / mloop direct pointers)
	const mvertPtr = readStructPtr(view, blk.dataOffset, meStruct, 'mvert', header);
	const mpolyPtr = readStructPtr(view, blk.dataOffset, meStruct, 'mpoly', header);
	const mloopPtr = readStructPtr(view, blk.dataOffset, meStruct, 'mloop', header);

	const mvertBlock = mvertPtr ? meshEntry.scopedDataBlocks.get(mvertPtr) : undefined;
	const mpolyBlock = mpolyPtr ? meshEntry.scopedDataBlocks.get(mpolyPtr) : undefined;
	const mloopBlock = mloopPtr ? meshEntry.scopedDataBlocks.get(mloopPtr) : undefined;

	if (mvertBlock && totvert > 0) {
		const mvertStruct = dna.structs[mvertBlock.sdnaIndex] ?? dna.structsByName.get('MVert');
		const stride = mvertStruct?.size || 20;
		const coOffset = mvertStruct?.fieldMap.get('co')?.offset ?? 0;

		for (let i = 0; i < totvert; i++) {
			const vOff = mvertBlock.dataOffset + i * stride + coOffset;
			if (vOff + 12 > doc.bytes.byteLength) {
				break;
			}
			// Convert Blender Z-up to Three.js / Blockbench Y-up: (x, z, -y)
			const bx = view.getFloat32(vOff, le);
			const by = view.getFloat32(vOff + 4, le);
			const bz = view.getFloat32(vOff + 8, le);
			positions.push(bx, bz, -by);
		}

		if (mpolyBlock && mloopBlock && totpoly > 0) {
			const mpolyStruct = dna.structs[mpolyBlock.sdnaIndex] ?? dna.structsByName.get('MPoly');
			const mloopStruct = dna.structs[mloopBlock.sdnaIndex] ?? dna.structsByName.get('MLoop');
			const polyStride = mpolyStruct?.size || 12;
			const loopStride = mloopStruct?.size || 8;
			const loopstartOff = mpolyStruct?.fieldMap.get('loopstart')?.offset ?? 0;
			const totloopOff = mpolyStruct?.fieldMap.get('totloop')?.offset ?? 4;
			const loopVOff = mloopStruct?.fieldMap.get('v')?.offset ?? 0;

			for (let p = 0; p < totpoly; p++) {
				const pOff = mpolyBlock.dataOffset + p * polyStride;
				const loopStart = view.getInt32(pOff + loopstartOff, le);
				const totLoop = view.getInt32(pOff + totloopOff, le);
				if (totLoop < 3) {
					continue;
				}
				const v0 = view.getInt32(mloopBlock.dataOffset + loopStart * loopStride + loopVOff, le);
				for (let k = 1; k + 1 < totLoop; k++) {
					const v1 = view.getInt32(mloopBlock.dataOffset + (loopStart + k) * loopStride + loopVOff, le);
					const v2 = view.getInt32(mloopBlock.dataOffset + (loopStart + k + 1) * loopStride + loopVOff, le);
					indices.push(v0, v1, v2);
				}
			}
		}
	}

	// Path B: Modern Blender 3.5+ / 4.x / 5.0+ CustomData layers (.position, .corner_vert, poly_offset_indices)
	if (positions.length === 0 && totvert > 0) {
		const readCustomDataLayers = (cdFieldName: string): Map<string, bigint> => {
			const map = new Map<string, bigint>();
			const cdField = meStruct.fieldMap.get(cdFieldName);
			const cdStruct = dna.structsByName.get('CustomData');
			const layerStruct = dna.structsByName.get('CustomDataLayer');
			if (!cdField || !cdStruct || !layerStruct) {
				return map;
			}
			const cdOff = blk.dataOffset + cdField.offset;
			const totlayer = readStructInt(view, cdOff, cdStruct, 'totlayer', le);
			const layersPtr = readStructPtr(view, cdOff, cdStruct, 'layers', header);
			const layersBlock = layersPtr ? meshEntry.scopedDataBlocks.get(layersPtr) : undefined;
			if (!layersBlock) {
				return map;
			}
			const nameOff = layerStruct.fieldMap.get('name')?.offset ?? 16;
			const dataOff = layerStruct.fieldMap.get('data')?.offset ?? (layerStruct.size - header.pointerSize);
			for (let i = 0; i < totlayer; i++) {
				const lBase = layersBlock.dataOffset + i * layerStruct.size;
				if (lBase + layerStruct.size > doc.bytes.byteLength) {
					break;
				}
				const layerName = readCString(doc.bytes, lBase + nameOff, 64);
				const dataPtr = readPointer(view, lBase + dataOff, header.pointerSize, le);
				if (layerName && dataPtr) {
					map.set(layerName, dataPtr);
				}
			}
			return map;
		};

		const vLayers = readCustomDataLayers('vdata');
		const lLayers = readCustomDataLayers('ldata');

		const posPtr = vLayers.get('position');
		const posBlock = posPtr ? meshEntry.scopedDataBlocks.get(posPtr) : undefined;
		if (posBlock) {
			for (let i = 0; i < totvert; i++) {
				const vOff = posBlock.dataOffset + i * 12;
				if (vOff + 12 > doc.bytes.byteLength) {
					break;
				}
				const bx = view.getFloat32(vOff, le);
				const by = view.getFloat32(vOff + 4, le);
				const bz = view.getFloat32(vOff + 8, le);
				positions.push(bx, bz, -by);
			}
		}

		const cornerPtr = lLayers.get('.corner_vert');
		const cornerBlock = cornerPtr ? meshEntry.scopedDataBlocks.get(cornerPtr) : undefined;
		const faceOffsetsPtr = readStructPtr(view, blk.dataOffset, meStruct, 'face_offset_indices', header)
			|| readStructPtr(view, blk.dataOffset, meStruct, 'poly_offset_indices', header);
		const faceOffsetsBlock = faceOffsetsPtr ? meshEntry.scopedDataBlocks.get(faceOffsetsPtr) : undefined;

		if (cornerBlock && faceOffsetsBlock && totpoly > 0) {
			for (let f = 0; f < totpoly; f++) {
				const startLoop = view.getInt32(faceOffsetsBlock.dataOffset + f * 4, le);
				const endLoop = view.getInt32(faceOffsetsBlock.dataOffset + (f + 1) * 4, le);
				const count = endLoop - startLoop;
				if (count < 3) {
					continue;
				}
				const v0 = view.getInt32(cornerBlock.dataOffset + startLoop * 4, le);
				for (let k = 1; k + 1 < count; k++) {
					const v1 = view.getInt32(cornerBlock.dataOffset + (startLoop + k) * 4, le);
					const v2 = view.getInt32(cornerBlock.dataOffset + (startLoop + k + 1) * 4, le);
					indices.push(v0, v1, v2);
				}
			}
		}
	}

	if (positions.length === 0) {
		return null;
	}

	const geometry = new T.BufferGeometry();
	geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
	if (indices.length > 0) {
		geometry.setIndex(indices);
	}
	geometry.computeVertexNormals();

	const mesh = new T.Mesh(
		geometry,
		new T.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.85 })
	);
	mesh.name = meshEntry.name;
	return mesh;
}

/**
 * Decodes an `Armature` (`AR`) data-block into a root `THREE.Bone` tree so
 * AutoImportRig automatically prompts and converts Blender rigs into Blockbench Groups.
 */
function buildThreeArmatureFromBlendEntry(
	host: ExpansionCardHostApi,
	doc: ParsedBlendFile,
	armEntry: BlendDataBlockEntry
): THREE.Bone | null {
	const T = host.THREE;
	const { view, dna, header } = doc;
	const le = header.littleEndian;
	const boneStruct = dna.structsByName.get('Bone');
	if (!boneStruct) {
		return null;
	}

	const rootBone = new T.Bone();
	rootBone.name = armEntry.name || 'Armature';

	// Scan scoped DATA blocks matching the Bone SDNA struct
	const boneBlocks = Array.from(armEntry.scopedDataBlocks.values()).filter(
		(blk) => dna.structs[blk.sdnaIndex]?.typeName === 'Bone'
	);

	const boneByAddr = new Map<bigint, THREE.Bone>();
	const parentPtrByAddr = new Map<bigint, bigint>();

	for (const blk of boneBlocks) {
		const nameField = boneStruct.fieldMap.get('name');
		const boneName = nameField
			? readCString(doc.bytes, blk.dataOffset + nameField.offset, 64)
			: `Bone_${blk.oldAddress.toString(16)}`;
		const bone = new T.Bone();
		bone.name = boneName || 'Bone';

		const headField = boneStruct.fieldMap.get('arm_head') ?? boneStruct.fieldMap.get('head');
		if (headField && blk.dataOffset + headField.offset + 12 <= doc.bytes.byteLength) {
			const bx = view.getFloat32(blk.dataOffset + headField.offset, le);
			const by = view.getFloat32(blk.dataOffset + headField.offset + 4, le);
			const bz = view.getFloat32(blk.dataOffset + headField.offset + 8, le);
			bone.position.set(bx, bz, -by);
		}

		boneByAddr.set(blk.oldAddress, bone);
		const parentPtr = readStructPtr(view, blk.dataOffset, boneStruct, 'parent', header);
		if (parentPtr) {
			parentPtrByAddr.set(blk.oldAddress, parentPtr);
		}
	}

	for (const [addr, bone] of boneByAddr) {
		const parentPtr = parentPtrByAddr.get(addr);
		const parentBone = parentPtr ? boneByAddr.get(parentPtr) : undefined;
		if (parentBone) {
			parentBone.add(bone);
		} else {
			rootBone.add(bone);
		}
	}

	return rootBone;
}

/**
 * Escapes HTML special characters for safe rendering in the Append browser UI.
 */
function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * Opens the Blender Append-Style Virtual Folder Browser UI grouping internal
 * `.blend` data-blocks into `Collection/`, `Object/`, `Mesh/`, `Armature/`,
 * `Material/`, and `Image/` folders with a toggleable Flat / Raw view.
 */
function openBlendVirtualFolderBrowser(
	host: ExpansionCardHostApi,
	doc: ParsedBlendFile,
	ctx: ExpansionImportContext
): void {
	const folders: BlendVirtualFolder[] = [
		'Collection',
		'Object',
		'Mesh',
		'Armature',
		'Material',
		'Image',
	];
	let activeFolder: BlendVirtualFolder = 'Mesh';
	let flatView = false;
	const selectedIds = new Set<string>(
		doc.entries
			.filter((e) => e.folder === 'Mesh' || e.folder === 'Armature')
			.map((e) => e.id)
	);

	const hasLocalBlender = Boolean(
		detectInstalledSoftware(host, 'blender', ctx.settings.softwareExecutablePaths)
	);

	const shellHtml = `
		<div id="iw-blend-browser">
			<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:0.88em;">
				<span><strong>${escapeHtml(ctx.file.name)}</strong> — Blender ${escapeHtml(doc.header.versionDisplay)} (${doc.header.pointerSize * 8}-bit, ${doc.entries.length} data-blocks)</span>
				<label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
					<input type="checkbox" id="iw-blend-flat-toggle" />
					<span>Flat / Raw View</span>
				</label>
			</div>
			<div id="iw-blend-folders" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px;"></div>
			<div id="iw-blend-list" style="max-height:260px;overflow-y:auto;border:1px solid var(--color-border);border-radius:4px;margin-bottom:8px;"></div>
			<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.82em;opacity:0.8;">
				<span>Select Mesh or Armature blocks to append into Blockbench.</span>
				${hasLocalBlender ? '<button type="button" id="iw-blend-use-headless" style="padding:3px 8px;">Use Installed Blender Fallback</button>' : ''}
			</div>
		</div>
	`;

	const dialog = new Dialog({
		id: 'importawhere_blend_append_browser',
		title: 'Importawhere — Blender Append Browser (.blend)',
		width: 620,
		lines: [shellHtml],
		buttons: ['Append Selected', 'Cancel'],
		confirmIndex: 0,
		cancelIndex: 1,
		onOpen() {
			const root = dialog.object?.querySelector('#iw-blend-browser') as HTMLElement | null;
			if (!root) {
				return;
			}
			const folderBar = root.querySelector('#iw-blend-folders') as HTMLElement;
			const listEl = root.querySelector('#iw-blend-list') as HTMLElement;
			const flatToggle = root.querySelector('#iw-blend-flat-toggle') as HTMLInputElement;

			const render = () => {
				folderBar.style.display = flatView ? 'none' : 'flex';
				folderBar.innerHTML = folders
					.map((folder) => {
						const count = doc.entriesByFolder[folder].length;
						const active = folder === activeFolder;
						return `<button type="button" class="iw-blend-folder-btn" data-folder="${folder}" style="padding:3px 9px;font-size:0.84em;background:${active ? 'var(--color-accent)' : 'var(--color-button)'};color:${active ? 'var(--color-accent_text)' : 'var(--color-text)'};">${folder}/ (${count})</button>`;
					})
					.join('');

				folderBar.querySelectorAll<HTMLButtonElement>('.iw-blend-folder-btn').forEach((btn) => {
					btn.addEventListener('click', () => {
						activeFolder = btn.dataset.folder as BlendVirtualFolder;
						render();
					});
				});

				const visible = flatView ? doc.entries : doc.entriesByFolder[activeFolder];
				listEl.innerHTML = visible.length > 0
					? visible
						.map((entry) => {
							const checked = selectedIds.has(entry.id) ? 'checked' : '';
							const prefix = flatView ? `<span style="opacity:0.65;">${entry.folder}/</span> ` : '';
							return `
								<label style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border-bottom:1px solid var(--color-border);cursor:pointer;">
									<span style="display:flex;align-items:center;gap:8px;">
										<input type="checkbox" class="iw-blend-entry-cb" data-id="${escapeHtml(entry.id)}" ${checked} />
										<span>${prefix}${escapeHtml(entry.name)}</span>
									</span>
									<span style="font-size:0.8em;opacity:0.7;">${escapeHtml(entry.detailLabel)}</span>
								</label>
							`;
						})
						.join('')
					: '<div style="padding:12px;opacity:0.7;">No data-blocks in this virtual folder.</div>';

				listEl.querySelectorAll<HTMLInputElement>('.iw-blend-entry-cb').forEach((cb) => {
					cb.addEventListener('change', () => {
						const id = cb.dataset.id;
						if (!id) {
							return;
						}
						if (cb.checked) {
							selectedIds.add(id);
						} else {
							selectedIds.delete(id);
						}
					});
				});
			};

			flatToggle.addEventListener('change', () => {
				flatView = flatToggle.checked;
				render();
			});

			root.querySelector('#iw-blend-use-headless')?.addEventListener('click', () => {
				dialog.hide();
				void handleNativeHookImport(host, 'blender', ctx);
			});

			render();
		},
		onConfirm() {
			const T = host.THREE;
			const sceneRoot = new T.Group();
			sceneRoot.name = ctx.file.name.replace(/\.blend$/i, '');

			const selectedEntries = doc.entries.filter((e) => selectedIds.has(e.id));
			const bones: THREE.Bone[] = [];

			for (const entry of selectedEntries) {
				if (entry.folder === 'Mesh') {
					const mesh = buildThreeMeshFromBlendEntry(host, doc, entry);
					if (mesh) {
						sceneRoot.add(mesh);
					}
				} else if (entry.folder === 'Armature') {
					const rootBone = buildThreeArmatureFromBlendEntry(host, doc, entry);
					if (rootBone) {
						sceneRoot.add(rootBone);
						bones.push(rootBone);
					}
				}
			}

			sceneRoot.updateMatrixWorld(true);
			const parsed = {
				filename: ctx.file.name,
				format: ctx.format,
				root: sceneRoot,
				animations: [],
				skeleton: bones.length > 0 ? new T.Skeleton(bones) : undefined,
				nodes: ctx.collectNodes(sceneRoot),
			};
			ctx.openSelectiveImport(parsed);
		},
	});

	dialog.show();
}

/**
 * Shows the Legacy Blender (< 2.63) rejection prompt with an optional
 * installed-Blender fallback button when local Blender is detected.
 */
function showLegacyBlendVersionDialog(
	host: ExpansionCardHostApi,
	versionDisplay: string,
	ctx: ExpansionImportContext
): void {
	const hasLocalBlender = Boolean(
		detectInstalledSoftware(host, 'blender', ctx.settings.softwareExecutablePaths)
	);
	const message = `This Blender file is ${versionDisplay} (Legacy). The plugin doesn't support Legacy Blender files — only 2.63 and up.`;

	const dialog = new Dialog({
		id: 'importawhere_legacy_blend_rejected',
		title: 'Importawhere — Legacy Blender File Unsupported',
		width: 460,
		lines: [
			`<p style="font-weight:600;margin-bottom:8px;">${escapeHtml(message)}</p>`,
			hasLocalBlender
				? '<p style="font-size:0.86em;opacity:0.85;">A local installation of Blender was detected. You can attempt converting this legacy file via headless Blender.</p>'
				: '<p style="font-size:0.86em;opacity:0.85;">Re-save the project in Blender 2.63 or newer, or export as .glb/.fbx.</p>',
		],
		buttons: hasLocalBlender ? ['Try Installed Blender Fallback', 'Close'] : ['Close'],
		confirmIndex: 0,
		cancelIndex: hasLocalBlender ? 1 : 0,
		onConfirm() {
			if (hasLocalBlender) {
				void handleNativeHookImport(host, 'blender', ctx);
			}
		},
	});
	dialog.show();
}

/**
 * Main `.blend` import handler registered by the Expansion Card.
 */
export async function handleBlendFileImport(
	host: ExpansionCardHostApi,
	ctx: ExpansionImportContext
): Promise<void> {
	const raw = ctx.file.content;
	let inputBytes: Uint8Array;
	if (raw instanceof Uint8Array) {
		inputBytes = raw;
	} else if (raw instanceof ArrayBuffer) {
		inputBytes = new Uint8Array(raw);
	} else if (ArrayBuffer.isView(raw)) {
		inputBytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
	} else {
		inputBytes = new TextEncoder().encode(String(raw));
	}

	const decompressed = await decompressBlendBytes(host, inputBytes);
	const header = parseBlendHeader(decompressed);

	// Enforce the Version Cutoff Guard immediately after reading the header
	if (header.versionNumber < MIN_BLENDER_VERSION_NUM) {
		showLegacyBlendVersionDialog(host, header.versionDisplay, ctx);
		return;
	}

	const doc = parseBlendDocument(decompressed);
	openBlendVirtualFolderBrowser(host, doc, ctx);
}
