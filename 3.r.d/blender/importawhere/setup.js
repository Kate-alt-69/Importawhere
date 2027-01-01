#!/usr/bin/env node
/**
 * Importawhere Blender 3.0+ Installer (Node.js — Cross-Platform)
 *
 * Copies the `importawhere` add-on folder into every detected Blender 3.x / 4.x / 5.x
 * user add-ons directory without requiring `blender` to be on PATH:
 * - Windows: %APPDATA%\Blender Foundation\Blender\<ver>\scripts\addons\importawhere
 * - macOS:   ~/Library/Application Support/Blender/<ver>/scripts/addons/importawhere
 * - Linux:   ~/.config/blender/<ver>/scripts/addons/importawhere
 *
 * Users can also skip this script and point Blender directly at
 * `blender-importawhere.001.zip` via Edit -> Preferences -> Add-ons -> Install from Disk.
 */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const ADDON_FOLDER_NAME = 'importawhere';
const VERSION_DIR_RE = /^([3-9]|[1-9]\d+)\.\d+$/;

/**
 * Resolves the OS-specific parent folder containing Blender version config directories.
 */
function getBlenderConfigRoot() {
	const platform = os.platform();
	const home = os.homedir();
	if (platform === 'win32') {
		const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
		return path.join(appData, 'Blender Foundation', 'Blender');
	}
	if (platform === 'darwin') {
		return path.join(home, 'Library', 'Application Support', 'Blender');
	}
	const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
	return path.join(xdg, 'blender');
}

/**
 * Discovers all Blender 3.0+ `scripts/addons` directories under `configRoot`.
 */
function discoverBlenderAddonDirs(configRoot) {
	if (!fs.existsSync(configRoot)) {
		return [];
	}
	const results = [];
	for (const entry of fs.readdirSync(configRoot).sort()) {
		const full = path.join(configRoot, entry);
		if (VERSION_DIR_RE.test(entry) && fs.statSync(full).isDirectory()) {
			results.push(path.join(full, 'scripts', 'addons'));
		}
	}
	return results;
}

/**
 * Recursively copies the add-on folder while skipping Python cache files.
 */
function copyAddonDir(srcDir, dstDir) {
	fs.mkdirSync(dstDir, { recursive: true });
	for (const name of fs.readdirSync(srcDir)) {
		if (name === '__pycache__' || name.endsWith('.pyc') || name.endsWith('.pyo')) {
			continue;
		}
		const srcPath = path.join(srcDir, name);
		const dstPath = path.join(dstDir, name);
		if (fs.statSync(srcPath).isDirectory()) {
			copyAddonDir(srcPath, dstPath);
		} else {
			fs.copyFileSync(srcPath, dstPath);
		}
	}
}

function parseArgs(argv) {
	const args = { addonsDir: null, yes: false };
	for (let i = 0; i < argv.length; i++) {
		if (argv[i] === '--blender-addons-dir' && argv[i + 1]) {
			args.addonsDir = argv[++i];
		} else if (argv[i] === '--yes' || argv[i] === '-y') {
			args.yes = true;
		}
	}
	return args;
}

function promptLine(question) {
	return new Promise((resolve) => {
		const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
		rl.question(question, (ans) => {
			rl.close();
			resolve(ans.trim());
		});
	});
}

async function main() {
	console.log('=== Importawhere Blender 3.0+ Add-on Installer (Rev 001) ===');
	const args = parseArgs(process.argv.slice(2));

	const srcFolder = fs.existsSync(path.join(__dirname, '__init__.py')) ? __dirname : null;
	if (!srcFolder) {
		console.error('[Error] Run setup.js from inside the extracted importawhere/ add-on folder.');
		process.exitCode = 1;
		return;
	}

	let targetDirs = [];
	if (args.addonsDir) {
		targetDirs = [path.resolve(args.addonsDir)];
	} else {
		const configRoot = getBlenderConfigRoot();
		targetDirs = discoverBlenderAddonDirs(configRoot);
		if (targetDirs.length === 0) {
			console.log(`[Importawhere] No Blender 3.0+ config folders detected under:\n\t${configRoot}`);
			if (args.yes || !process.stdin.isTTY) {
				console.error('[Error] Pass --blender-addons-dir <path> for custom/portable installs.');
				process.exitCode = 1;
				return;
			}
			const custom = await promptLine('Enter your Blender scripts/addons folder path: ');
			if (!custom) {
				process.exitCode = 1;
				return;
			}
			targetDirs = [path.resolve(custom)];
		}
	}

	for (const addonsDir of targetDirs) {
		const dst = path.join(addonsDir, ADDON_FOLDER_NAME);
		if (fs.existsSync(dst)) {
			fs.rmSync(dst, { recursive: true, force: true });
		}
		copyAddonDir(srcFolder, dst);
		console.log(`[Success] Installed Importawhere to:\n\t${dst}`);
	}

	console.log('Open Blender -> Edit -> Preferences -> Add-ons and enable "Importawhere".');
}

void main();
