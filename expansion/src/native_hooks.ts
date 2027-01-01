/**
 * Installed-Software Headless Fallback Engine (`expansion/src/native_hooks.ts`)
 *
 * Converts closed proprietary formats, binary project dumps, and unapplied
 * modifiers/procedural nodes into static `.glb` payloads by invoking 3D
 * software the user ALREADY has installed on their machine:
 * - Blender (.blend):           `blender --background --disable-autoexec`
 * - Cinema 4D (.c4d):           `c4dpy`
 * - Houdini (.hip/.hiplc/.hipnc): `hython` / `hbatch`
 * - Autodesk Maya (.ma/.mb):    `mayapy` / `mayabatch`
 * - Autodesk 3ds Max (.max):    `3dsmaxbatch.exe`
 *
 * Security & Policy:
 * - NEVER auto-installs or downloads third-party applications.
 * - Always passes `--disable-autoexec` to Blender so embedded Python drivers
 *   inside untrusted `.blend` files cannot execute automatically.
 */

import type { NativeSoftwareKey } from '../../src/formats';
import type {
	ExpansionCardHostApi,
	ExpansionImportContext,
} from '../../src/expansion/card_loader';

/** Exact prompt wording required when the target 3D application is missing */
export const MISSING_SOFTWARE_PROMPT_MESSAGE =
	"The software for this file doesn't exist on this computer.";

interface SoftwareSpec {
	key: NativeSoftwareKey;
	displayName: string;
	binaryNames: readonly string[];
	standardDirsWin: readonly string[];
	standardDirsMac: readonly string[];
	standardDirsLinux: readonly string[];
}

const SOFTWARE_SPECS: Record<NativeSoftwareKey, SoftwareSpec> = {
	blender: {
		key: 'blender',
		displayName: 'Blender',
		binaryNames: ['blender', 'blender.exe'],
		standardDirsWin: [
			'C:\\Program Files\\Blender Foundation',
			'C:\\Program Files (x86)\\Blender Foundation',
		],
		standardDirsMac: ['/Applications/Blender.app/Contents/MacOS'],
		standardDirsLinux: ['/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/blender'],
	},
	cinema4d: {
		key: 'cinema4d',
		displayName: 'Cinema 4D',
		binaryNames: ['c4dpy', 'c4dpy.exe'],
		standardDirsWin: ['C:\\Program Files\\Maxon Cinema 4D 2025', 'C:\\Program Files\\Maxon Cinema 4D 2024', 'C:\\Program Files\\Maxon Cinema 4D 2023'],
		standardDirsMac: ['/Applications/Maxon Cinema 4D 2025', '/Applications/Maxon Cinema 4D 2024'],
		standardDirsLinux: ['/opt/maxon', '/usr/local/bin'],
	},
	houdini: {
		key: 'houdini',
		displayName: 'SideFX Houdini',
		binaryNames: ['hython', 'hython.exe', 'hbatch', 'hbatch.exe'],
		standardDirsWin: ['C:\\Program Files\\Side Effects Software'],
		standardDirsMac: ['/Applications/Houdini'],
		standardDirsLinux: ['/opt/hfs', '/usr/local/bin'],
	},
	maya: {
		key: 'maya',
		displayName: 'Autodesk Maya',
		binaryNames: ['mayapy', 'mayapy.exe', 'mayabatch', 'mayabatch.exe'],
		standardDirsWin: ['C:\\Program Files\\Autodesk'],
		standardDirsMac: ['/Applications/Autodesk'],
		standardDirsLinux: ['/usr/autodesk', '/usr/local/bin'],
	},
	max: {
		key: 'max',
		displayName: 'Autodesk 3ds Max',
		binaryNames: ['3dsmaxbatch.exe', '3dsmaxbatch'],
		standardDirsWin: ['C:\\Program Files\\Autodesk'],
		standardDirsMac: [],
		standardDirsLinux: [],
	},
};

interface NodeFs {
	existsSync(p: string): boolean;
	readdirSync(p: string): string[];
	readFileSync(p: string): Uint8Array;
	writeFileSync(p: string, data: string | Uint8Array): void;
	mkdtempSync(prefix: string): string;
	rmSync(p: string, opts?: { recursive?: boolean; force?: boolean }): void;
}

interface NodePath {
	join(...parts: string[]): string;
	basename(p: string): string;
}

interface NodeOs {
	platform(): string;
	tmpdir(): string;
}

interface NodeChildProcess {
	execFileSync(cmd: string, args: string[], opts?: { encoding?: string; timeout?: number }): string;
	execFile(
		cmd: string,
		args: string[],
		opts: { timeout?: number; maxBuffer?: number },
		cb: (err: Error | null, stdout: string, stderr: string) => void
	): void;
}

/**
 * Checks whether a path exists on disk and points to a candidate binary,
 * searching one directory level deep for versioned folders (e.g. `Blender 4.2`, `Maya2025`).
 */
function scanDirectoryForBinary(
	fsMod: NodeFs,
	pathMod: NodePath,
	dir: string,
	binaryNames: readonly string[]
): string | null {
	if (!fsMod.existsSync(dir)) {
		return null;
	}
	for (const bin of binaryNames) {
		const direct = pathMod.join(dir, bin);
		if (fsMod.existsSync(direct)) {
			return direct;
		}
		const binSub = pathMod.join(dir, 'bin', bin);
		if (fsMod.existsSync(binSub)) {
			return binSub;
		}
	}

	// Search versioned subdirectories (e.g. C:\Program Files\Blender Foundation\Blender 4.3\blender.exe)
	try {
		const entries = fsMod.readdirSync(dir).sort((a, b) => b.localeCompare(a));
		for (const entry of entries) {
			const sub = pathMod.join(dir, entry);
			for (const bin of binaryNames) {
				const nested = pathMod.join(sub, bin);
				if (fsMod.existsSync(nested)) {
					return nested;
				}
				const nestedBin = pathMod.join(sub, 'bin', bin);
				if (fsMod.existsSync(nestedBin)) {
					return nestedBin;
				}
			}
		}
	} catch {
		// Ignore unreadable system directories
	}

	return null;
}

/**
 * Detects an installed native 3D application executable in priority order:
 * 1. User-saved custom path in Settings
 * 2. System PATH lookup (`where` on Windows, `which` on macOS/Linux)
 * 3. Standard OS installation directories
 */
export function detectInstalledSoftware(
	host: ExpansionCardHostApi,
	software: NativeSoftwareKey,
	customPaths: Record<NativeSoftwareKey, string>
): string | null {
	const fsMod = host.requireNode<NodeFs>('fs');
	const pathMod = host.requireNode<NodePath>('path');
	const osMod = host.requireNode<NodeOs>('os');
	const cpMod = host.requireNode<NodeChildProcess>('child_process');
	if (!fsMod || !pathMod || !osMod) {
		return customPaths[software] || null;
	}

	// 1. Honor user-saved custom executable path first
	const custom = customPaths[software]?.trim();
	if (custom && fsMod.existsSync(custom)) {
		return custom;
	}

	const spec = SOFTWARE_SPECS[software];
	const platform = osMod.platform();

	// 2. Check system PATH via `where` (Windows) or `which` (POSIX)
	if (cpMod) {
		const lookupTool = platform === 'win32' ? 'where' : 'which';
		for (const bin of spec.binaryNames) {
			try {
				const out = cpMod.execFileSync(lookupTool, [bin], {
					encoding: 'utf8',
					timeout: 1500,
				});
				const firstLine = out.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
				if (firstLine && fsMod.existsSync(firstLine)) {
					return firstLine;
				}
			} catch {
				// Not found on PATH; continue checking standard directories
			}
		}
	}

	// 3. Probe standard OS install directories
	const dirs = platform === 'win32'
		? spec.standardDirsWin
		: platform === 'darwin'
			? spec.standardDirsMac
			: spec.standardDirsLinux;

	for (const dir of dirs) {
		const hit = scanDirectoryForBinary(fsMod, pathMod, dir, spec.binaryNames);
		if (hit) {
			return hit;
		}
	}

	return null;
}

/**
 * Generates the temporary headless export script for each supported 3D application.
 */
function buildExportScript(software: NativeSoftwareKey): { filename: string; source: string } {
	switch (software) {
		case 'blender':
			return {
				filename: 'export_blend_to_glb.py',
				source: [
					'import sys, bpy',
					'argv = sys.argv[sys.argv.index("--") + 1:]',
					'out_glb = argv[0]',
					'bpy.ops.export_scene.gltf(filepath=out_glb, export_format="GLB", export_apply=True)',
				].join('\n'),
			};
		case 'cinema4d':
			return {
				filename: 'export_c4d_to_glb.py',
				source: [
					'import sys, c4d',
					'in_file, out_glb = sys.argv[1], sys.argv[2]',
					'doc = c4d.documents.LoadDocument(in_file, c4d.SCENEFILTER_OBJECTS | c4d.SCENEFILTER_MATERIALS)',
					'c4d.documents.SaveDocument(doc, out_glb, c4d.SAVEDOCUMENTFLAGS_DONTADDTORECENTLIST, 1041129)',
				].join('\n'),
			};
		case 'houdini':
			return {
				filename: 'export_hip_to_glb.py',
				source: [
					'import sys, hou',
					'in_file, out_glb = sys.argv[1], sys.argv[2]',
					'hou.hipFile.load(in_file, suppress_save_prompt=True, ignore_load_warnings=True)',
					'rop = hou.node("/out").createNode("gltf")',
					'rop.parm("file").set(out_glb)',
					'rop.render()',
				].join('\n'),
			};
		case 'maya':
			return {
				filename: 'export_maya_to_glb.py',
				source: [
					'import sys, maya.standalone',
					'maya.standalone.initialize(name="python")',
					'import maya.cmds as cmds',
					'in_file, out_glb = sys.argv[1], sys.argv[2]',
					'cmds.file(in_file, open=True, force=True)',
					'cmds.file(out_glb, force=True, options="v=0;", type="OBJexport", exportAll=True)',
				].join('\n'),
			};
		case 'max':
			return {
				filename: 'export_max_to_glb.ms',
				source: [
					'loadMaxFile (sysInfo.currentdir + "\\\\input.max") quiet:true',
					'exportFile (sysInfo.currentdir + "\\\\output.glb") #noPrompt',
				].join('\n'),
			};
	}
}

/**
 * Invokes an already-installed native 3D application in headless mode to convert
 * a proprietary project file into a temporary `.glb` buffer, then cleans up temp files.
 */
export async function convertWithInstalledSoftware(
	host: ExpansionCardHostApi,
	software: NativeSoftwareKey,
	executablePath: string,
	inputFilePath: string
): Promise<ArrayBuffer> {
	const fsMod = host.requireNode<NodeFs>('fs');
	const pathMod = host.requireNode<NodePath>('path');
	const osMod = host.requireNode<NodeOs>('os');
	const cpMod = host.requireNode<NodeChildProcess>('child_process');
	if (!fsMod || !pathMod || !osMod || !cpMod) {
		throw new Error('Headless native software hooks require Blockbench Desktop (Node.js).');
	}

	const tempDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'importawhere_hook_'));
	const scriptInfo = buildExportScript(software);
	const scriptPath = pathMod.join(tempDir, scriptInfo.filename);
	const outputGlbPath = pathMod.join(tempDir, 'output.glb');
	fsMod.writeFileSync(scriptPath, scriptInfo.source);

	let args: string[];
	switch (software) {
		case 'blender':
			// Always enforce `--disable-autoexec` so untrusted .blend scripts cannot run
			args = [
				'--background',
				'--disable-autoexec',
				inputFilePath,
				'--python',
				scriptPath,
				'--',
				outputGlbPath,
			];
			break;
		case 'cinema4d':
		case 'houdini':
		case 'maya':
			args = [scriptPath, inputFilePath, outputGlbPath];
			break;
		case 'max':
			args = ['-sceneFile', inputFilePath, '-script', scriptPath];
			break;
	}

	try {
		await new Promise<void>((resolve, reject) => {
			cpMod.execFile(
				executablePath,
				args,
				{ timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
				(err, _stdout, stderr) => {
					if (err) {
						reject(new Error(`${SOFTWARE_SPECS[software].displayName} headless export failed: ${stderr || err.message}`));
						return;
					}
					resolve();
				}
			);
		});

		if (!fsMod.existsSync(outputGlbPath)) {
			throw new Error(`${SOFTWARE_SPECS[software].displayName} did not produce an output .glb file.`);
		}

		const raw = fsMod.readFileSync(outputGlbPath);
		const outBuffer = new ArrayBuffer(raw.byteLength);
		new Uint8Array(outBuffer).set(raw);
		return outBuffer;
	} finally {
		try {
			fsMod.rmSync(tempDir, { recursive: true, force: true });
		} catch {
			// Best-effort cleanup of temp directory
		}
	}
}

/**
 * Displays the required missing-software prompt with a "Locate Executable..." button
 * (plus a "Use Raw .blend Reader" option when the target file is a `.blend` project).
 */
export function showMissingSoftwarePrompt(
	host: ExpansionCardHostApi,
	software: NativeSoftwareKey,
	ctx: ExpansionImportContext,
	onUseRawBlendReader?: () => void
): void {
	const spec = SOFTWARE_SPECS[software];
	const isBlend = ctx.format.extension === 'blend' && typeof onUseRawBlendReader === 'function';

	const buttons = isBlend
		? ['Locate Executable...', 'Use Raw .blend Reader', 'Cancel']
		: ['Locate Executable...', 'Cancel'];

	const dialog = new Dialog({
		id: 'importawhere_missing_software_prompt',
		title: `Importawhere — ${spec.displayName} Not Found`,
		width: 460,
		lines: [
			`<p style="font-size:1.05em;font-weight:600;margin-bottom:8px;">${MISSING_SOFTWARE_PROMPT_MESSAGE}</p>`,
			`<p style="font-size:0.86em;opacity:0.85;">Importawhere could not locate an installed copy of <strong>${spec.displayName}</strong> for <code>${ctx.file.name}</code>. Importawhere never auto-installs third-party applications.</p>`,
		],
		buttons,
		confirmIndex: 0,
		cancelIndex: buttons.length - 1,
		onButton(index) {
			if (index === 0) {
				// Let the user browse to their installed executable and save it to Settings
				Blockbench.import(
					{
						resource_id: `importawhere_locate_${software}`,
						type: `${spec.displayName} Executable`,
						extensions: ['exe', 'app', 'sh', ''],
						readtype: 'none' as unknown as 'text',
						multiple: false,
					},
					(files) => {
						const picked = files?.[0] as unknown as { path?: string } | undefined;
						if (picked?.path) {
							ctx.updateSettings((draft) => {
								draft.softwareExecutablePaths[software] = picked.path!;
							});
							Blockbench.showQuickMessage(`Saved ${spec.displayName} path. Retrying import...`, 2400);
							void handleNativeHookImport(host, software, ctx, onUseRawBlendReader);
						}
					}
				);
			} else if (isBlend && index === 1 && onUseRawBlendReader) {
				onUseRawBlendReader();
			}
		},
	});
	dialog.show();
}

/**
 * Full headless hook import entry point for proprietary project formats.
 */
export async function handleNativeHookImport(
	host: ExpansionCardHostApi,
	software: NativeSoftwareKey,
	ctx: ExpansionImportContext,
	onUseRawBlendReader?: () => void
): Promise<void> {
	const exePath = detectInstalledSoftware(host, software, ctx.settings.softwareExecutablePaths);
	if (!exePath) {
		showMissingSoftwarePrompt(host, software, ctx, onUseRawBlendReader);
		return;
	}

	if (!ctx.file.path) {
		throw new Error('Native software hooks require a local file path on Desktop.');
	}

	Blockbench.showQuickMessage(`Converting ${ctx.file.name} via installed ${SOFTWARE_SPECS[software].displayName}...`, 3000);
	const glbBuffer = await convertWithInstalledSoftware(host, software, exePath, ctx.file.path);
	const parsed = await ctx.parseGlbBuffer(ctx.file.name, glbBuffer);
	ctx.openSelectiveImport(parsed);
}
