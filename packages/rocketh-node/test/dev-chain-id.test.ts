/**
 * `localDevChainId()` and the `rocketh-dev-chain-id` bin: ONE environment variable, `DEV_CHAIN_ID`,
 * picks the chain id a local dev node starts with (ADR 0020).
 *
 * The variable is read IN-PROCESS by `localDevChainId()`, so its tests stub this process's own
 * `process.env` (and restore it). The bin is a child process, so its tests pass a controlled
 * environment to the child and leave this process's untouched.
 */

import {describe, it, expect, vi, afterEach, beforeAll, afterAll} from 'vitest';
import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isLocalDevChainId} from 'rocketh';
import {localDevChainId, LocalDevChainIdError} from '../src/index.js';

describe('localDevChainId(): the dev node chain id from DEV_CHAIN_ID', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('gives 31337 when DEV_CHAIN_ID is unset, so nothing changes unless a user opts in', () => {
		vi.stubEnv('DEV_CHAIN_ID', undefined);
		expect(localDevChainId()).toBe(31337);
	});

	it('gives 31337 when DEV_CHAIN_ID is empty', () => {
		vi.stubEnv('DEV_CHAIN_ID', '');
		expect(localDevChainId()).toBe(31337);
	});

	it.each([
		['31337', 31337],
		['1337', 1337],
		['313370000000001', 313370000000001],
		[' 313379999999999 ', 313379999999999],
	])('returns %s as the number %d', (value, expected) => {
		vi.stubEnv('DEV_CHAIN_ID', value);
		expect(localDevChainId()).toBe(expected);
	});

	it('gives a new id in the local dev range for "fresh"', () => {
		vi.stubEnv('DEV_CHAIN_ID', 'fresh');
		const id = localDevChainId();
		expect(id).toBeGreaterThan(313370000000000);
		expect(isLocalDevChainId(id)).toBe(true);
	});

	it.each(['1', '11155111', '313380000000000', '313369999999999'])(
		"refuses %s, a real network's id or one outside the range, naming the accepted values",
		(value) => {
			vi.stubEnv('DEV_CHAIN_ID', value);
			expect(() => localDevChainId()).toThrow(LocalDevChainIdError);
			expect(() => localDevChainId()).toThrow(/Accepted: unset or empty \(31337\), 31337, 1337/);
			expect(() => localDevChainId()).toThrow(/allowAnyId/);
		},
	);

	it.each(['abc', '0x7a69', '-1', '0', '1.5', '99999999999999999999'])(
		'refuses %s, which is not a chain id',
		(value) => {
			vi.stubEnv('DEV_CHAIN_ID', value);
			expect(() => localDevChainId()).toThrow(/is not a chain id/);
			expect(() => localDevChainId({allowAnyId: true})).toThrow(/is not a chain id/);
		},
	);

	it('accepts any positive integer when forced in code', () => {
		vi.stubEnv('DEV_CHAIN_ID', '1');
		expect(localDevChainId({allowAnyId: true})).toBe(1);
		vi.stubEnv('DEV_CHAIN_ID', '11155111');
		expect(localDevChainId({allowAnyId: true})).toBe(11155111);
	});
});

describe('the rocketh-dev-chain-id bin', () => {
	/**
	 * The bin compiled from the CURRENT source with the package's emitting config, rather than reused
	 * from `dist/`, so the test never runs a stale build (the pattern of `@rocketh/export`'s CLI
	 * test). It lands inside the package so `rocketh` resolves from it as it does for the real bin.
	 */
	const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	const buildDir = path.join(packageDir, '.dev-chain-id-cli-build-for-test');
	const bin = path.join(buildDir, 'dev-chain-id-cli.js');
	const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');

	beforeAll(() => {
		execFileSync(process.execPath, [TSC, '-p', path.join(packageDir, 'tsconfig.build.json'), '--outDir', buildDir], {
			encoding: 'utf-8',
			stdio: 'pipe',
		});
	}, 120_000);

	afterAll(() => {
		fs.rmSync(buildDir, {recursive: true, force: true});
	});

	function run(env: Record<string, string>, args: string[] = []) {
		const {DEV_CHAIN_ID: _inherited, ...inheritedWithoutTheVariable} = process.env;
		return spawnSync(process.execPath, [bin, ...args], {
			env: {...inheritedWithoutTheVariable, ...env},
			encoding: 'utf8',
			timeout: 20_000,
		});
	}

	it('prints 31337 alone on stdout when DEV_CHAIN_ID is unset', () => {
		const result = run({});
		expect(result.status).toBe(0);
		expect(result.stdout).toBe('31337\n');
	});

	it('prints the id DEV_CHAIN_ID names', () => {
		const result = run({DEV_CHAIN_ID: '313370000000042'});
		expect(result.status).toBe(0);
		expect(result.stdout).toBe('313370000000042\n');
	});

	it('prints a fresh in-range id for "fresh"', () => {
		const result = run({DEV_CHAIN_ID: 'fresh'});
		expect(result.status).toBe(0);
		expect(isLocalDevChainId(Number(result.stdout.trim()))).toBe(true);
	});

	it('exits non-zero with the refusal on stderr and nothing on stdout for a real network id', () => {
		const result = run({DEV_CHAIN_ID: '1'});
		expect(result.status).toBe(1);
		expect(result.stdout).toBe('');
		expect(result.stderr).toMatch(/DEV_CHAIN_ID=1 is not a local dev chain id/);
	});

	it('accepts any id with --allow-any-id', () => {
		const result = run({DEV_CHAIN_ID: '1'}, ['--allow-any-id']);
		expect(result.status).toBe(0);
		expect(result.stdout).toBe('1\n');
	});

	it('refuses an unknown argument', () => {
		const result = run({}, ['--fresh']);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/unknown argument --fresh/);
	});
});
