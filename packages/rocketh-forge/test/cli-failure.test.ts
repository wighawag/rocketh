import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {FAKE_ANVIL} from './support/fake-anvil.js';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

let folder: string;
beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-failure-'));
	fs.writeFileSync(path.join(folder, 'package.json'), '{"type": "module"}');
	fs.writeFileSync(path.join(folder, 'foundry.toml'), '[profile.default]\n');
	// what `forge build` makes: without it the command stops before it reads rocketh's config
	fs.mkdirSync(path.join(folder, 'out'));
	// the chain is started before the config is read, and Foundry may not be installed
	fs.writeFileSync(path.join(folder, 'anvil'), FAKE_ANVIL, {mode: 0o755});
});
afterEach(() => {
	fs.rmSync(folder, {recursive: true, force: true});
});

/** `rocketh-forge solidity` in a Foundry project whose rocketh config throws. Neither forge nor the real anvil is run. */
function run(config: string) {
	fs.writeFileSync(path.join(folder, 'rocketh.js'), config);
	return spawnSync(process.execPath, ['--import', TSX, CLI, 'solidity', '--anvil', path.join(folder, 'anvil')], {
		cwd: folder,
		encoding: 'utf-8',
	});
}

describe('rocketh-forge, when something is thrown', () => {
	it('prints what is not an error, a refusal of a node for one, and exits 1', () => {
		const {status, stderr} = run(
			`throw {code: -32005, message: 'daily limit reached for https://rpc.example/v3/hunter2'};`,
		);
		expect(stderr).toBe('daily limit reached for https://rpc.example/<redacted> (code -32005)\n');
		expect(status).toBe(1);
	}, 30_000);

	it('prints the message of an error', () => {
		const {status, stderr} = run(`throw new TypeError('a genuine bug');`);
		expect(stderr).toBe('a genuine bug\n');
		expect(status).toBe(1);
	}, 30_000);
});
