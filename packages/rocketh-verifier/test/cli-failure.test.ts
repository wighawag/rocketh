import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

let folder: string;
beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-verify-failure-'));
	fs.writeFileSync(path.join(folder, 'package.json'), '{"type": "module"}');
});
afterEach(() => {
	fs.rmSync(folder, {recursive: true, force: true});
});

/** `rocketh-verify` in a project whose config throws, the first thing the command reads. */
function run(config: string) {
	fs.writeFileSync(path.join(folder, 'rocketh.js'), config);
	return spawnSync(process.execPath, ['--import', TSX, CLI, ...['-e', 'sepolia', 'sourcify']], {
		cwd: folder,
		encoding: 'utf-8',
	});
}

describe('rocketh-verify, when something is thrown', () => {
	it('prints what is not an error, a refusal of a node for one, and exits 1', () => {
		const {status, stderr} = run(
			`throw {code: -32005, message: 'daily limit reached for https://rpc.example/v3/hunter2'};`,
		);
		expect(stderr).toBe('rocketh-verify: daily limit reached for https://rpc.example/<redacted> (code -32005)\n');
		expect(status).toBe(1);
	}, 30_000);

	it('keeps the stack trace of an error', () => {
		const {status, stderr} = run(`throw new TypeError('a genuine bug');`);
		expect(stderr).toMatch(/TypeError: a genuine bug\n\s+at /);
		expect(status).toBe(1);
	}, 30_000);
});
