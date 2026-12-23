import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {vi} from 'vitest';

/**
 * Hardhat's config folder for a test: a temporary one, holding the keystores of
 * `test/fixtures/hardhat-keystore` when asked. Any run that looks up a configuration variable reads
 * Hardhat's keystore, so a test of one must not run against the developer's own.
 *
 * The fixtures were written by `@nomicfoundation/hardhat-keystore` 3.0.12, through `npx hardhat keystore
 * set [--dev]`. They hold only the public anvil mnemonic, its second key and placeholder text.
 */

/** The password of the fixture's production keystore. */
export const FIXTURE_PASSWORD = 'a test password';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/hardhat-keystore');

/** What Hardhat does not use its keystore with (`isCi` of `@nomicfoundation/hardhat-utils`). */
export const CI_VARIABLES = [
	'GITHUB_ACTIONS',
	'NOW',
	'DEPLOYMENT_ID',
	'CODEBUILD_BUILD_NUMBER',
	'CI',
	'CONTINUOUS_INTEGRATION',
	'BUILD_NUMBER',
	'RUN_ID',
];

/** Written here a second time on purpose: the tests must not follow a mistake in the source. */
function configFolder(): string {
	switch (process.platform) {
		case 'darwin':
			return path.join(os.homedir(), 'Library', 'Preferences', 'hardhat-nodejs');
		case 'win32':
			return path.join(
				process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
				'hardhat-nodejs',
				'Config',
			);
		default:
			return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'hardhat-nodejs');
	}
}

// Worked out when this module loads, before any test changes a variable.
const REAL_FILES = ['keystore.json', 'dev.keystore.json', 'hardhat.checksum'].map((name) =>
	path.join(configFolder(), name),
);

/** The dates and sizes of the developer's own keystore files, which are never opened. */
export function stateOfRealKeystores() {
	return REAL_FILES.map((file) => {
		const stats = fs.statSync(file, {throwIfNoEntry: false});
		return stats && {accessed: stats.atimeMs, modified: stats.mtimeMs, size: stats.size};
	});
}

export type TemporaryHardhatConfig = {
	/** Hardhat's config folder. */
	readonly folder: string;
	/** Puts fixture files in it; all three without a name. */
	install(...names: ('keystore.json' | 'dev.keystore.json' | 'hardhat.checksum')[]): void;
	/** Changes one of its JSON files. */
	edit(name: 'keystore.json' | 'dev.keystore.json', change: (keystore: any) => void): void;
	remove(): void;
};

/** Points Hardhat's config folder at a temporary one, outside CI. Undone by `vi.unstubAllEnvs()` and `remove()`. */
export function useTemporaryHardhatConfig(): TemporaryHardhatConfig {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-hardhat-config-'));
	for (const name of ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME']) {
		vi.stubEnv(name, home);
	}
	for (const name of [...CI_VARIABLES, 'HH_TEST']) {
		vi.stubEnv(name, undefined);
	}
	const folder = configFolder();
	if (!folder.startsWith(home)) {
		throw new Error(`the test would use the developer's own Hardhat folder: ${folder}`);
	}
	return {
		folder,
		install(...names) {
			fs.mkdirSync(folder, {recursive: true});
			for (const name of names.length > 0 ? names : fs.readdirSync(FIXTURES)) {
				fs.copyFileSync(path.join(FIXTURES, name), path.join(folder, name));
			}
		},
		edit(name, change) {
			const file = path.join(folder, name);
			const keystore = JSON.parse(fs.readFileSync(file, 'utf8'));
			change(keystore);
			fs.writeFileSync(file, JSON.stringify(keystore));
		},
		remove: () => fs.rmSync(home, {recursive: true, force: true}),
	};
}
