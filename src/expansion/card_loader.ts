/**
 * Expansion Card Slot & Archive Loader (`src/expansion/card_loader.ts`)
 *
 * Manages loading optional `.card` zip archives (such as `expansion.001.card`)
 * from `<BlockbenchUserData>/importawhere/cards/` on Blockbench Desktop.
 *
 * Architectural notes:
 * - Strictly static: loads installed cards on startup or manual refresh (no file watching).
 * - On Web / Mobile (where Electron/Node APIs do not exist), gracefully disables
 *   local card execution and surfaces an informational status notice.
 * - Validates `manifest.json` (`card_id`, `revision`, `version`, `min_importawhere_version`)
 *   before initializing any card bundle.
 */

import type * as THREE from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { FormatDescriptor, LoaderKey, NativeSoftwareKey } from '../formats';
import type { ParsedSceneResult } from '../loaders/loader_dispatcher';
import type { ImportawhereSettings } from '../settings';
import type { BlockbenchFileResult } from '../types/blockbench_shim';

export const IMPORTER_VERSION = '0.3.0';
export const EXPANSION_CARD_DOWNLOAD_URL = 'https://github.com/Kate-alt-69/Importawhere/releases';

/** Metadata stored in `manifest.json` inside every `.card` zip archive */
export interface ExpansionCardManifest {
	card_id: string;
	revision: string;
	version: string;
	min_importawhere_version: string;
	display_name?: string;
	description?: string;
	entry: string;
	modules: string[];
}

/** Runtime installation status reported to the Settings -> Expansion Card tab */
export interface ExpansionCardStatus {
	state: 'inserted' | 'not_installed' | 'web_disabled' | 'error';
	cardsDirectory: string;
	loadedFileName: string | null;
	manifest: ExpansionCardManifest | null;
	activeModules: string[];
	message: string;
}

/** Context passed into a card-registered file handler when importing a file */
export interface ExpansionImportContext {
	file: BlockbenchFileResult;
	format: FormatDescriptor;
	settings: ImportawhereSettings;
	/** Saves updated settings (for example, after a user locates a native software executable) */
	updateSettings: (mutator: (draft: ImportawhereSettings) => void) => void;
	/** Reuses the base plugin's GLB/glTF parser for headless native-software exports */
	parseGlbBuffer: (fileName: string, buffer: ArrayBuffer) => Promise<ParsedSceneResult>;
	/** Opens the base plugin's selective scene-tree picker + rig/texture prompts */
	openSelectiveImport: (parsed: ParsedSceneResult) => void;
	/** Directly invokes the Three.js node collector for card-built THREE.Groups */
	collectNodes: (root: THREE.Object3D) => ParsedSceneResult['nodes'];
}

/** Handler function registered by an Expansion Card for one or more LoaderKeys */
export type ExpansionFileHandler = (ctx: ExpansionImportContext) => Promise<void>;

/** Optional hook registered by an Expansion Card to attach Draco/Meshopt decoders to GLTFLoader */
export type GltfLoaderEnhancer = (loader: GLTFLoader) => void;

/** Optional hook registered by an Expansion Card to decode extended texture formats to PNG Data URLs */
export type ExtendedTextureDecoder = (
	filename: string,
	bytes: Uint8Array
) => Promise<{ dataUrl: string; width: number; height: number } | null>;

/** Optional hook registered by an Expansion Card to detect installed native 3D applications */
export type SoftwareDetector = (
	software: NativeSoftwareKey,
	customPaths: Record<NativeSoftwareKey, string>
) => string | null;

/** Public API surface handed to an Expansion Card's entry point during registration */
export interface ExpansionCardHostApi {
	pluginVersion: string;
	THREE: typeof THREE;
	registerFileHandler: (loaderKeys: LoaderKey[], handler: ExpansionFileHandler) => void;
	registerGltfEnhancer: (enhancer: GltfLoaderEnhancer) => void;
	registerTextureDecoder: (decoder: ExtendedTextureDecoder) => void;
	registerSoftwareDetector: (detector: SoftwareDetector) => void;
	registerModuleName: (moduleLabel: string) => void;
	requireNode: <T = unknown>(moduleName: string) => T | null;
}

/** Internal Node fs/path/os subset resolved dynamically in Electron Desktop */
interface NodeFsLike {
	existsSync(p: string): boolean;
	readdirSync(p: string): string[];
	readFileSync(p: string): Uint8Array;
}

interface NodePathLike {
	join(...parts: string[]): string;
}

interface NodeOsLike {
	homedir(): string;
	platform(): string;
}

let currentStatus: ExpansionCardStatus = {
	state: 'not_installed',
	cardsDirectory: '',
	loadedFileName: null,
	manifest: null,
	activeModules: [],
	message: 'No Expansion Card detected.',
};

const fileHandlers = new Map<LoaderKey, ExpansionFileHandler>();
const gltfEnhancers: GltfLoaderEnhancer[] = [];
const textureDecoders: ExtendedTextureDecoder[] = [];
let softwareDetector: SoftwareDetector | null = null;
const registeredModules = new Set<string>();

/**
 * Safely resolves a Node.js built-in module when running inside Blockbench Desktop (Electron).
 * Returns null on Web / Mobile or when Node integration is unavailable.
 */
export function safeRequireNode<T = unknown>(moduleName: string): T | null {
	try {
		if (typeof requireNativeModule === 'function') {
			return requireNativeModule(moduleName) as T;
		}
		const globalObj = globalThis as unknown as {
			require?: (id: string) => unknown;
		};
		if (typeof globalObj.require === 'function') {
			return globalObj.require(moduleName) as T;
		}
	} catch {
		// Expected on Web/PWA or sandboxed contexts
	}
	return null;
}

/**
 * Checks whether the current Blockbench runtime is Desktop (Electron/Node)
 * with filesystem access needed to read local `.card` archives.
 */
export function isDesktopCardEnvironment(): boolean {
	const desktopFlag = typeof isApp !== 'undefined' ? Boolean(isApp) : false;
	const fsMod = safeRequireNode<NodeFsLike>('fs');
	return desktopFlag && fsMod !== null;
}

/**
 * Resolves `<BlockbenchUserData>/importawhere/cards` across Windows, macOS, and Linux.
 * Never creates or mutates files during detection; returns the canonical path string.
 */
export function resolveCardsDirectory(): string {
	const pathMod = safeRequireNode<NodePathLike>('path');
	const osMod = safeRequireNode<NodeOsLike>('os');
	if (!pathMod || !osMod) {
		return '<BlockbenchUserData>/importawhere/cards';
	}

	const platform = osMod.platform();
	const home = osMod.homedir();
	const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } })
		.process?.env ?? {};

	let userDataDir = '';
	if (platform === 'win32') {
		const appData = env.APPDATA || pathMod.join(home, 'AppData', 'Roaming');
		userDataDir = pathMod.join(appData, 'Blockbench');
	} else if (platform === 'darwin') {
		userDataDir = pathMod.join(home, 'Library', 'Application Support', 'Blockbench');
	} else {
		const xdgConfig = env.XDG_CONFIG_HOME || pathMod.join(home, '.config');
		userDataDir = pathMod.join(xdgConfig, 'Blockbench');
	}

	return pathMod.join(userDataDir, 'importawhere', 'cards');
}

/**
 * Compares two `major.minor.patch` SemVer strings.
 * Returns -1 if `a < b`, 0 if equal, 1 if `a > b`.
 */
export function compareSemver(a: string, b: string): number {
	const parse = (v: string): [number, number, number] => {
		const parts = v.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
		return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
	};
	const [aMaj, aMin, aPat] = parse(a);
	const [bMaj, bMin, bPat] = parse(b);
	if (aMaj !== bMaj) {
		return aMaj < bMaj ? -1 : 1;
	}
	if (aMin !== bMin) {
		return aMin < bMin ? -1 : 1;
	}
	if (aPat !== bPat) {
		return aPat < bPat ? -1 : 1;
	}
	return 0;
}

/**
 * Validates that a parsed `manifest.json` contains all required fields and satisfies
 * `min_importawhere_version` against the active base plugin version.
 */
export function validateCardManifest(raw: unknown): { valid: true; manifest: ExpansionCardManifest } | { valid: false; reason: string } {
	if (!raw || typeof raw !== 'object') {
		return { valid: false, reason: 'manifest.json is empty or not an object.' };
	}
	const obj = raw as Record<string, unknown>;
	if (typeof obj.card_id !== 'string' || !obj.card_id.trim()) {
		return { valid: false, reason: 'manifest.json is missing required field "card_id".' };
	}
	if (typeof obj.version !== 'string' || !obj.version.trim()) {
		return { valid: false, reason: 'manifest.json is missing required field "version".' };
	}
	if (typeof obj.min_importawhere_version !== 'string' || !obj.min_importawhere_version.trim()) {
		return { valid: false, reason: 'manifest.json is missing required field "min_importawhere_version".' };
	}
	if (compareSemver(IMPORTER_VERSION, obj.min_importawhere_version) < 0) {
		return {
			valid: false,
			reason: `Card requires Importawhere v${obj.min_importawhere_version}+ (installed: v${IMPORTER_VERSION}).`,
		};
	}

	const revision = typeof obj.revision === 'string' && obj.revision.trim() ? obj.revision.trim() : '001';
	const entry = typeof obj.entry === 'string' && obj.entry.trim() ? obj.entry.trim() : 'card_bundle.js';
	const modules = Array.isArray(obj.modules)
		? obj.modules.filter((m): m is string => typeof m === 'string')
		: [];

	return {
		valid: true,
		manifest: {
			card_id: obj.card_id.trim(),
			revision,
			version: obj.version.trim(),
			min_importawhere_version: obj.min_importawhere_version.trim(),
			display_name: typeof obj.display_name === 'string' ? obj.display_name : undefined,
			description: typeof obj.description === 'string' ? obj.description : undefined,
			entry,
			modules,
		},
	};
}

/**
 * Resets all dynamically registered Expansion Card hooks prior to reloading.
 */
export function clearLoadedExpansionCards(): void {
	fileHandlers.clear();
	gltfEnhancers.length = 0;
	textureDecoders.length = 0;
	softwareDetector = null;
	registeredModules.clear();
}

/**
 * Scans `<BlockbenchUserData>/importawhere/cards/` for `.card` archives,
 * validates `manifest.json`, and initializes the highest-revision compatible card.
 */
export async function loadInstalledExpansionCards(): Promise<ExpansionCardStatus> {
	clearLoadedExpansionCards();

	const cardsDir = resolveCardsDirectory();

	if (!isDesktopCardEnvironment()) {
		currentStatus = {
			state: 'web_disabled',
			cardsDirectory: cardsDir,
			loadedFileName: null,
			manifest: null,
			activeModules: [],
			message: 'Local Expansion Cards require Blockbench Desktop (Electron/Node.js). Built-in static importers and exporters remain fully available on Web/Mobile.',
		};
		return currentStatus;
	}

	const fsMod = safeRequireNode<NodeFsLike>('fs');
	const pathMod = safeRequireNode<NodePathLike>('path');
	if (!fsMod || !pathMod) {
		currentStatus = {
			state: 'web_disabled',
			cardsDirectory: cardsDir,
			loadedFileName: null,
			manifest: null,
			activeModules: [],
			message: 'Node.js filesystem access is unavailable in this environment.',
		};
		return currentStatus;
	}

	if (!fsMod.existsSync(cardsDir)) {
		currentStatus = {
			state: 'not_installed',
			cardsDirectory: cardsDir,
			loadedFileName: null,
			manifest: null,
			activeModules: [],
			message: 'Not Installed — download expansion.001.card from GitHub Releases and run setup.py or setup.js.',
		};
		return currentStatus;
	}

	// Pick the newest `.card` archive by descending lexical revision name (e.g. expansion.001.card)
	const cardFiles = fsMod
		.readdirSync(cardsDir)
		.filter((name) => name.toLowerCase().endsWith('.card'))
		.sort((a, b) => b.localeCompare(a));

	if (cardFiles.length === 0) {
		currentStatus = {
			state: 'not_installed',
			cardsDirectory: cardsDir,
			loadedFileName: null,
			manifest: null,
			activeModules: [],
			message: 'Card slot is empty — no .card archives found in the cards directory.',
		};
		return currentStatus;
	}

	const targetFile = cardFiles[0];
	const fullPath = pathMod.join(cardsDir, targetFile);

	try {
		const rawBytes = fsMod.readFileSync(fullPath);
		const zip = await JSZip.loadAsync(rawBytes);

		const manifestEntry = zip.file('manifest.json');
		if (!manifestEntry) {
			throw new Error(`${targetFile} does not contain a manifest.json file.`);
		}

		const manifestJson = JSON.parse(await manifestEntry.async('string')) as unknown;
		const validation = validateCardManifest(manifestJson);
		if (!validation.valid) {
			throw new Error(validation.reason);
		}

		const manifest = validation.manifest;
		const bundleEntry = zip.file(manifest.entry);
		if (!bundleEntry) {
			throw new Error(`${targetFile} is missing its entry bundle "${manifest.entry}".`);
		}

		const bundleSource = await bundleEntry.async('string');

		// Construct the host API handed to the card module
		const hostApi: ExpansionCardHostApi = {
			pluginVersion: IMPORTER_VERSION,
			THREE: (globalThis as unknown as { THREE: typeof THREE }).THREE,
			registerFileHandler(loaderKeys, handler) {
				for (const key of loaderKeys) {
					fileHandlers.set(key, handler);
				}
			},
			registerGltfEnhancer(enhancer) {
				gltfEnhancers.push(enhancer);
			},
			registerTextureDecoder(decoder) {
				textureDecoders.push(decoder);
			},
			registerSoftwareDetector(detector) {
				softwareDetector = detector;
			},
			registerModuleName(moduleLabel) {
				registeredModules.add(moduleLabel);
			},
			requireNode: safeRequireNode,
		};

		// Evaluate the card's CommonJS/IIFE bundle with a minimal sandboxed module wrapper
		const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
		const runner = new Function('exports', 'module', 'host', bundleSource) as (
			exports: Record<string, unknown>,
			module: { exports: Record<string, unknown> },
			host: ExpansionCardHostApi
		) => void;
		runner(moduleObj.exports, moduleObj, hostApi);

		// Invoke the card's registration entry point if exported
		const registerFn =
			(moduleObj.exports.registerExpansionCard as ((h: ExpansionCardHostApi) => void) | undefined)
			?? (typeof (moduleObj.exports as { default?: unknown }).default === 'function'
				? ((moduleObj.exports as { default: (h: ExpansionCardHostApi) => void }).default)
				: undefined);

		if (typeof registerFn === 'function') {
			registerFn(hostApi);
		}

		// Merge manifest module labels with runtime-registered module names
		const activeModules = Array.from(new Set([...manifest.modules, ...registeredModules]));

		currentStatus = {
			state: 'inserted',
			cardsDirectory: cardsDir,
			loadedFileName: targetFile,
			manifest,
			activeModules,
			message: `Inserted (${targetFile} — rev ${manifest.revision}, v${manifest.version})`,
		};
		return currentStatus;
	} catch (err) {
		console.error('[Importawhere] Failed to load Expansion Card:', err);
		currentStatus = {
			state: 'error',
			cardsDirectory: cardsDir,
			loadedFileName: targetFile,
			manifest: null,
			activeModules: [],
			message: err instanceof Error ? err.message : String(err),
		};
		return currentStatus;
	}
}

/**
 * Returns the latest Expansion Card slot status snapshot.
 */
export function getExpansionCardStatus(): ExpansionCardStatus {
	return currentStatus;
}

/**
 * Looks up a card-registered file handler for the given LoaderKey.
 */
export function getExpansionFileHandler(loaderKey: LoaderKey): ExpansionFileHandler | undefined {
	return fileHandlers.get(loaderKey);
}

/**
 * Applies all card-registered GLTFLoader enhancers (such as Draco and Meshopt decoders).
 */
export function applyCardGltfEnhancers(loader: GLTFLoader): void {
	for (const enhancer of gltfEnhancers) {
		try {
			enhancer(loader);
		} catch (err) {
			console.warn('[Importawhere] GLTFLoader enhancer failed:', err);
		}
	}
}

/**
 * Attempts to decode an extended texture payload (.dds, .tga, .ktx2, .psd, .webp)
 * through any Expansion Card texture decoder.
 */
export async function decodeExtendedTextureViaCard(
	filename: string,
	bytes: Uint8Array
): Promise<{ dataUrl: string; width: number; height: number } | null> {
	for (const decoder of textureDecoders) {
		const decoded = await decoder(filename, bytes);
		if (decoded) {
			return decoded;
		}
	}
	return null;
}

/**
 * Detects an installed native 3D software executable if the Expansion Card is loaded.
 */
export function detectSoftwareExecutableViaCard(
	software: NativeSoftwareKey,
	customPaths: Record<NativeSoftwareKey, string>
): string | null {
	if (!softwareDetector) {
		return customPaths[software] || null;
	}
	return softwareDetector(software, customPaths);
}

/**
 * Displays a helpful modal dialog when the user attempts to import an Expansion Card
 * format while no `.card` archive is installed (or while on Web/Mobile).
 */
export function showExpansionCardRequiredDialog(fileName: string): void {
	const status = getExpansionCardStatus();
	const isWeb = status.state === 'web_disabled';

	const lines = isWeb
		? [
			`<p><strong>${fileName}</strong> requires the <strong>Importawhere Expansion Card</strong>.</p>`,
			'<p>Local Expansion Cards are only available on <strong>Blockbench Desktop</strong> (Windows, macOS, and Linux) because Web/Mobile browsers cannot access local card archives or installed 3D software.</p>',
		]
		: [
			`<p><strong>${fileName}</strong> requires the optional <strong>Importawhere Expansion Card</strong> (<code>expansion.001.card</code>).</p>`,
			`<p>Download <code>expansion.001.card</code> from GitHub Releases and install it into:</p>`,
			`<p><code>${status.cardsDirectory}</code></p>`,
			'<p>You can run the bundled <code>setup.py</code> or <code>setup.js</code> installer to place the card automatically.</p>',
		];

	const dialog = new Dialog({
		id: 'importawhere_expansion_card_required',
		title: 'Importawhere Expansion Card Required',
		lines,
		buttons: isWeb ? ['Close'] : ['Download Expansion Card', 'Close'],
		confirmIndex: 0,
		cancelIndex: isWeb ? 0 : 1,
		onConfirm() {
			if (!isWeb) {
				Blockbench.openLink(EXPANSION_CARD_DOWNLOAD_URL);
			}
		},
	});
	dialog.show();
}
