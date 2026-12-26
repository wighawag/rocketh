/**
 * When the in-process chain looks for the Solidity lines of a failure, and that it never gets in the way of the
 * failure itself. The lines are tested in `@rocketh/forge`, which this package cannot depend on: a module that
 * stands for it is put where it is looked for.
 */
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {failureTraceOf} from '@rocketh/core';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {createInProcessChain, type InProcessChainOptions} from '../src/in-process-chain.js';

let root: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'rocketh-solidity-trace-'));
	writeFileSync(join(root, 'foundry.toml'), '');
});
afterEach(() => {
	rmSync(root, {recursive: true, force: true});
	vi.doUnmock('webevm/trace-failures');
	vi.resetModules();
});

const reads = () => (globalThis as {buildReads?: number}).buildReads ?? 0;
function installReader(body: string, exports: object = {'./solidity-build': './reader.js'}) {
	(globalThis as {buildReads?: number}).buildReads = 0;
	const folder = join(root, 'node_modules', '@rocketh', 'forge');
	mkdirSync(folder, {recursive: true});
	writeFileSync(join(folder, 'package.json'), JSON.stringify({name: '@rocketh/forge', type: 'module', exports}));
	writeFileSync(join(folder, 'reader.js'), `export function readSolidityBuild() { globalThis.buildReads++; ${body} }`);
}
const EMPTY_BUILD = 'return {candidates: () => []};';

/** The failure of a contract that does `REVERT(0, 0)`, and a call that succeeds before it. */
async function failure(options: InProcessChainOptions = {solidityTrace: {root}}, create = createInProcessChain) {
	const {provider, close} = await create(options);
	const request = (method: string, params: unknown[]) => provider.request({method, params} as never) as Promise<any>;
	const [from] = await request('eth_accounts', []);
	const deploy = async (code: string) => {
		const data = `0x60${(code.length / 2).toString(16).padStart(2, '0')}600a5f3960${(code.length / 2).toString(16).padStart(2, '0')}5ff3${code}`;
		const hash = await request('eth_sendTransaction', [{from, data}]);
		return (await request('eth_getTransactionReceipt', [hash])).contractAddress as string;
	};
	const to = await deploy('5f5ffd');
	const before = reads();
	const error: Error = await request('eth_call', [{from, to}, 'latest']).then(
		() => expect.unreachable(),
		(e) => e,
	);
	await close();
	return {error, to, before};
}

it('reads the build at the first failure, not before', async () => {
	installReader(EMPTY_BUILD);
	const {error, before} = await failure();
	expect(before).toBe(0);
	expect(reads()).toBe(1);
	expect(failureTraceOf(error)).toBeDefined();
	// a test runner would print it
	expect(Object.getOwnPropertyNames(error)).not.toContain('trace');
});

it('leaves the error as it was when the build cannot be read', async () => {
	installReader(`throw new Error('unreadable');`);
	const {error} = await failure();
	expect(reads()).toBe(1);
	expect(error.message).not.toMatch(/unreadable|Reason:/);
	expect(error).not.toHaveProperty('solidityTrace');
});

it('does nothing when it is off, or @rocketh/forge is too old for it', async () => {
	installReader(EMPTY_BUILD, {});
	const {error: old} = await failure();
	expect(failureTraceOf(old)).toBeUndefined();
	installReader(EMPTY_BUILD);
	const {error: off} = await failure({solidityTrace: false});
	expect(failureTraceOf(off)).toBeUndefined();
	expect(reads()).toBe(0);
});

it('does nothing with a webevm that cannot trace', async () => {
	installReader(EMPTY_BUILD);
	vi.resetModules();
	vi.doMock('webevm/trace-failures', () => {
		throw Object.assign(new Error('not exported'), {code: 'ERR_PACKAGE_PATH_NOT_EXPORTED'});
	});
	const {createInProcessChain: create} = await import('../src/in-process-chain.js');
	const {error} = await failure(undefined, create);
	expect(error).toBeInstanceOf(Error);
	expect(failureTraceOf(error)).toBeUndefined();
	expect(reads()).toBe(0);
});
