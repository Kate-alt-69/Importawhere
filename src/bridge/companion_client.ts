/**
 * Local Companion Bridge Client (Data-Only Protocol)
 *
 * Communicates with the optional user-installed Importawhere Companion server on
 * `http://127.0.0.1:47291` to inspect and selectively extract native 3D software
 * project files (such as `.blend`) into standard `.glb` buffers.
 *
 * Security / Store Compliance Note:
 * This client ONLY exchanges JSON metadata and binary `.glb` mesh buffers.
 * It NEVER downloads, evaluates, or executes external scripts or binaries.
 */

export const COMPANION_DEFAULT_URL = 'http://127.0.0.1:47291';
export const COMPANION_DOWNLOAD_URL = 'https://github.com/Kate-alt-69/Importawhere/releases';

export interface CompanionSceneItem {
	id: string;
	name: string;
	type: 'MESH' | 'ARMATURE' | 'COLLECTION' | 'OTHER';
	parent: string | null;
	triangleCount: number;
}

export interface CompanionInspectResponse {
	fileName: string;
	engine: string;
	items: CompanionSceneItem[];
}

/**
 * Checks whether the optional local companion bridge is running on localhost.
 */
export async function checkCompanionHealth(baseUrl = COMPANION_DEFAULT_URL): Promise<boolean> {
	try {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 1200);
		const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
		clearTimeout(timeout);
		return res.ok;
	} catch {
		return false;
	}
}

/**
 * Sends a local native project path (e.g., `.blend`) to the companion server
 * and receives a pure JSON manifest of collections, meshes, and rigs inside it.
 */
export async function inspectProjectViaCompanion(
	filePath: string,
	baseUrl = COMPANION_DEFAULT_URL
): Promise<CompanionInspectResponse> {
	const res = await fetch(`${baseUrl}/inspect`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ filePath }),
	});

	if (!res.ok) {
		throw new Error(`Companion inspect failed (${res.status}): ${await res.text()}`);
	}
	return (await res.json()) as CompanionInspectResponse;
}

/**
 * Requests only the user-selected object names from a native project file and
 * receives a binary `.glb` ArrayBuffer ready for Three.js GLTFLoader.
 */
export async function extractSelectedViaCompanion(
	filePath: string,
	objectNames: string[],
	baseUrl = COMPANION_DEFAULT_URL
): Promise<ArrayBuffer> {
	const res = await fetch(`${baseUrl}/extract`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ filePath, objectNames }),
	});

	if (!res.ok) {
		throw new Error(`Companion extract failed (${res.status}): ${await res.text()}`);
	}
	return await res.arrayBuffer();
}

/**
 * Shows a helpful redirect dialog pointing users to download the companion app
 * if they attempt to open a native project file (like `.blend`) without it running.
 */
export function showCompanionRequiredDialog(fileName: string): void {
	const dialog = new Dialog({
		id: 'importawhere_companion_required',
		title: 'Importawhere Companion Required',
		lines: [
			`<p><strong>${fileName}</strong> is a native 3D software project file.</p>`,
			`<p>To keep Importawhere lightweight and compliant with the Blockbench Plugin Store, native project files are converted locally via the optional <strong>Importawhere Companion</strong> app (running on <code>${COMPANION_DEFAULT_URL}</code>).</p>`,
			`<p>Download and start the companion app from GitHub Releases, then try importing again.</p>`,
		],
		buttons: ['Open GitHub Releases', 'Close'],
		confirmIndex: 0,
		cancelIndex: 1,
		onConfirm() {
			Blockbench.openLink(COMPANION_DOWNLOAD_URL);
		},
	});
	dialog.show();
}
