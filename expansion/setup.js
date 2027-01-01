#!/usr/bin/env node
/**
 * Importawhere Expansion Card Installer (Node.js — Cross-Platform)
 *
 * Installs `expansion.001.card` into Blockbench's user data directory under:
 * 	<BlockbenchUserData>/importawhere/cards/expansion.001.card
 *
 * Keeping cards outside Blockbench's managed plugin cache guarantees plugin
 * or Blockbench updates never overwrite or delete installed Expansion Cards.
 *
 * Usage:
 * 	node setup.js
 * 	node setup.js --blockbench-dir "/path/to/portable/Blockbench"
 * 	node setup.js --card "/path/to/expansion.001.card"
 */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const CARD_FILENAME = 'expansion.001.card';

/**
 * Resolves the standard OS-specific Blockbench user data directory:
 * - Windows: %APPDATA%\Blockbench
 * - macOS:   ~/Library/Application Support/Blockbench
 * - Linux:   ~/.config/Blockbench
 */
function getDefaultBlockbenchUserData() {
	const platform = os.platform();
	const home = os.homedir();

	if (platform === 'win32') {
		const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
		return path.join(appData, 'Blockbench');
	}
	if (platform === 'darwin') {
		return path.join(home, 'Library', 'Application Support', 'Blockbench');
	}
	const xdgConfig = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
	return path.join(xdgConfig, 'Blockbench');
}

/**
 * Checks whether Blockbench has the base `importawhere` plugin registered in
 * its plugins directory or settings.json.
 */
function checkImportawherePluginInstalled(bbUserDir) {
	const candidates = [
		path.join(bbUserDir, 'plugins', 'blockbench-importawhere.js'),
		path.join(bbUserDir, 'plugins', 'importawhere', 'blockbench-importawhere.js'),
		path.join(bbUserDir, 'plugins', 'importawhere.bbplugin'),
	];
	if (candidates.some((p) => fs.existsSync(p))) {
		return true;
	}

	const settingsPath = path.join(bbUserDir, 'settings.json');
	if (fs.existsSync(settingsPath)) {
		try {
			const content = fs.readFileSync(settingsPath, 'utf8').toLowerCase();
			if (content.includes('importawhere')) {
				return true;
			}
		} catch {
			// Ignore unreadable settings files
		}
	}
	return false;
}

/**
 * Parses lightweight CLI arguments (`--blockbench-dir`, `--card`, `--yes`).
 */
function parseArgs(argv) {
	const result = { blockbenchDir: null, cardPath: null, yes: false };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--blockbench-dir' && argv[i + 1]) {
			result.blockbenchDir = argv[++i];
		} else if (arg === '--card' && argv[i + 1]) {
			result.cardPath = argv[++i];
		} else if (arg === '--yes' || arg === '-y') {
			result.yes = true;
		}
	}
	return result;
}

/**
 * Locates `expansion.001.card` from an explicit path, next to this script,
 * in `../dist/`, or in the current working directory.
 */
function locateSourceCard(explicitCard) {
	if (explicitCard) {
		const resolved = path.resolve(explicitCard);
		if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
			return resolved;
		}
		throw new Error(`Specified card archive not found: ${resolved}`);
	}

	const searchPaths = [
		path.join(__dirname, CARD_FILENAME),
		path.join(__dirname, '..', 'dist', CARD_FILENAME),
		path.join(process.cwd(), CARD_FILENAME),
	];
	for (const candidate of searchPaths) {
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			return candidate;
		}
	}

	throw new Error(
		`Could not locate ${CARD_FILENAME}. Place setup.js alongside ${CARD_FILENAME} or pass --card <path>.`
	);
}

/**
 * Prompts the user for a custom/portable Blockbench path when the standard
 * user data directory is not found.
 */
function promptLine(question) {
	return new Promise((resolve) => {
		const rl = readline.createInterface({
			input: process.stdin,
			output: process.stdout,
		});
		rl.question(question, (answer) => {
			rl.close();
			resolve(answer.trim());
		});
	});
}

async function resolveBlockbenchDirectory(cliDir, nonInteractive) {
	if (cliDir) {
		return path.resolve(cliDir);
	}

	const defaultDir = getDefaultBlockbenchUserData();
	if (fs.existsSync(defaultDir) && fs.statSync(defaultDir).isDirectory()) {
		return defaultDir;
	}

	console.log(`[Importawhere] Default Blockbench user data directory not found at:\n\t${defaultDir}`);
	if (nonInteractive || !process.stdin.isTTY) {
		console.log('[Importawhere] Proceeding with default path (will be created).');
		return defaultDir;
	}

	const custom = await promptLine(
		'Enter your custom/portable Blockbench user data folder (or press Enter to create default): '
	);
	return custom ? path.resolve(custom) : defaultDir;
}

async function main() {
	console.log('=== Importawhere Expansion Card Installer (Rev 001 / v0.0.1) ===');
	const args = parseArgs(process.argv.slice(2));

	let sourceCard;
	try {
		sourceCard = locateSourceCard(args.cardPath);
	} catch (err) {
		console.error(`[Error] ${err instanceof Error ? err.message : String(err)}`);
		process.exitCode = 1;
		return;
	}

	const bbDir = await resolveBlockbenchDirectory(args.blockbenchDir, args.yes);
	if (!checkImportawherePluginInstalled(bbDir)) {
		console.log(
			'[Notice] The Importawhere base plugin (v0.3.0+) was not detected in Blockbench\'s cache.\n'
			+ '\tYou can still install the Expansion Card now, then drag dist/blockbench-importawhere.js into Blockbench.'
		);
	}

	const cardsDir = path.join(bbDir, 'importawhere', 'cards');
	fs.mkdirSync(cardsDir, { recursive: true });
	const destination = path.join(cardsDir, CARD_FILENAME);

	fs.copyFileSync(sourceCard, destination);
	console.log(`[Success] Installed Expansion Card to:\n\t${destination}`);
	console.log('Restart Blockbench or click "Refresh Card Slot" in Importawhere Settings -> Expansion Card.');
}

void main();
