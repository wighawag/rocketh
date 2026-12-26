/**
 * Solidity's `console.log` on the in-process chain. What is printed, and when, is what Hardhat 3.12 prints
 * for the same calls: one execution the user asked for, one time each line. The contract logs through
 * Hardhat's library and forge-std's (`fixtures/in-process-chain/Logger.sol`).
 */

import {spawnSync} from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {deploy} from '@rocketh/deploy';
import {execute, read} from '@rocketh/read-execute';
import {encodeFunctionData} from 'viem';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {loadEnvironmentFromFiles} from '../src/executor/index.js';
import {createInProcessChain, type InProcessChainOptions} from '../src/in-process-chain.js';
import {Logger} from './fixtures/in-process-chain/logger.js';

const DEPLOYER = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
/** So that node reads the sources, not a build that may be old. */
const TSX = import.meta.resolve('tsx');
const LOCAL_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

let project: string;
let originalCwd: string;
/** What was printed by contracts, on `console.log`. */
let printed: unknown[][];

beforeEach(() => {
	project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-console-log-'));
	originalCwd = process.cwd();
	process.chdir(project);
	fs.writeFileSync('package.json', '{"type": "module"}');
	printed = [];
	vi.spyOn(console, 'log').mockImplementation((...args) => void printed.push(args));
});

afterEach(() => {
	vi.restoreAllMocks();
	process.chdir(originalCwd);
	fs.rmSync(project, {recursive: true, force: true});
});

/** A `memory` run, with the contract deployed and what its functions printed until then dropped. */
async function memoryRun(accounts: object = {deployer: {default: 0}}) {
	fs.writeFileSync('rocketh.js', `export const config = ${JSON.stringify({accounts})};`);
	const env = await loadEnvironmentFromFiles({});
	const logger = await deploy(env)('Logger', {account: DEPLOYER, artifact: Logger});
	printed.length = 0;
	return {env, logger, execute: execute(env), read: read(env)};
}

async function chainWithLogger(options: InProcessChainOptions = {}) {
	const {provider, close} = await createInProcessChain(options);
	const request = (method: string, ...params: unknown[]) => provider.request({method, params} as never) as Promise<any>;
	const hash = await request('eth_sendTransaction', {from: DEPLOYER, data: Logger.bytecode});
	const {contractAddress: to} = await request('eth_getTransactionReceipt', hash);
	const call = (functionName: 'set' | 'refuse' | 'look' | 'refuseToLook', ...args: bigint[]) => ({
		from: DEPLOYER,
		to,
		data: encodeFunctionData({abi: Logger.abi, functionName, args} as never),
	});
	return {request, call, close};
}

const SET_7 = [[`hardhat: set 7 by ${DEPLOYER}`], ['forge-std: set 7 true']];

describe("Solidity's console.log in a `memory` run", () => {
	it.each([
		['of the node', {deployer: {default: 0}}],
		['whose key rocketh holds, which estimates the gas itself', {deployer: {default: LOCAL_KEY}}],
	])('prints each line of a transaction once, of an account %s', async (_, accounts) => {
		const {env, logger, execute} = await memoryRun(accounts);
		const {deployer} = env.namedAccounts as Record<string, string>;
		await env.network.provider.request({
			method: 'hardhat_setBalance',
			params: [deployer, '0xde0b6b3a7640000'],
		} as never);

		await execute(logger, {account: 'deployer', functionName: 'set', args: [7n]});

		expect(printed.map(([line]) => String(line).replace(/0x\w+/, DEPLOYER))).toEqual(SET_7.flat());
	});

	it('prints the lines of a read', async () => {
		const {logger, read} = await memoryRun();

		await read(logger, {functionName: 'look'});

		expect(printed).toEqual([['look']]);
	});

	it.each([
		['refused while its gas is estimated', undefined],
		['mined, which rocketh replays to explain it', 200_000n],
	])('prints the lines of a transaction that reverts once: %s', async (_, gas) => {
		const {logger, execute} = await memoryRun();

		const sent = execute(logger, {account: 'deployer', functionName: 'refuse', args: [7n], gas});

		await expect(sent).rejects.toThrow('reverted with Refused(7)');
		expect(printed).toEqual([['refuse 7']]);
	});

	it('prints the lines of a read that reverts', async () => {
		const {logger, read} = await memoryRun();

		await expect(read(logger, {functionName: 'refuseToLook', args: [7n]})).rejects.toThrow('Refused(7)');

		expect(printed).toEqual([['refuse to look 7']]);
	});
});

describe('createInProcessChain', () => {
	it('prints for what the user asks, as Hardhat does: an estimate only when it fails', async () => {
		const {request, call} = await chainWithLogger();
		const after = async (sent: Promise<unknown>) => {
			await sent.catch(() => {});
			return printed.splice(0).flat();
		};
		const [hardhatLine, forgeLine] = SET_7.flat();

		expect(await after(request('eth_estimateGas', call('set', 7n)))).toEqual([]);
		expect(await after(request('eth_call', call('set', 7n), 'latest'))).toEqual([hardhatLine, forgeLine]);
		expect(await after(request('eth_sendTransaction', call('set', 7n)))).toEqual([hardhatLine, forgeLine]);
		expect(await after(request('eth_estimateGas', call('refuse', 7n)))).toEqual(['refuse 7']);
		expect(await after(request('eth_sendTransaction', call('refuse', 7n)))).toEqual(['refuse 7']);
		expect(await after(request('eth_sendTransaction', {...call('refuse', 7n), gas: '0x30d40'}))).toEqual(['refuse 7']);
	});

	it('prints an estimate that runs out of gas, and nothing for a transaction refused after its estimate', async () => {
		const {request, call} = await chainWithLogger();
		const [hardhatLine, forgeLine] = SET_7.flat();
		const unfunded = '0x1111111111111111111111111111111111111111';
		await request('hardhat_impersonateAccount', unfunded);

		await expect(request('eth_estimateGas', {...call('set', 7n), gas: '0x7000'})).rejects.toThrow(
			'gas required exceeds',
		);
		expect(printed.splice(0).flat()).toEqual([hardhatLine, forgeLine]);
		await expect(request('eth_sendTransaction', {...call('set', 7n), from: unfunded})).rejects.toThrow(
			'insufficient funds',
		);
		await expect(request('eth_sendTransaction', {...call('set', 7n), nonce: '0x0'})).rejects.toThrow('nonce too low');
		expect(printed).toEqual([]);
	});

	it('gives the lines to a function instead, those of requests made together kept apart', async () => {
		const lines: string[] = [];
		const {request, call} = await chainWithLogger({consoleLog: (line) => lines.push(line)});

		await Promise.allSettled([
			request('eth_estimateGas', call('set', 1n)),
			request('eth_estimateGas', call('refuse', 2n)),
			request('eth_estimateGas', call('set', 3n)),
			request('eth_estimateGas', call('refuse', 4n)),
		]);

		expect(lines).toEqual(['refuse 2', 'refuse 4']);
		expect(printed).toEqual([]);
	});

	it('prints nothing with `false`', async () => {
		const {request, call} = await chainWithLogger({consoleLog: false});

		await request('eth_sendTransaction', call('set', 7n));

		expect(printed).toEqual([]);
	});

	it.each([
		[
			'throws',
			() => {
				throw new Error('of the function');
			},
		],
		['rejects', async () => Promise.reject(new Error('of the function'))],
	])('goes on, and says so, when the function %s', async (_, consoleLog) => {
		const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
		const {request, call} = await chainWithLogger({consoleLog});

		await expect(request('eth_estimateGas', call('refuse', 7n))).rejects.toMatchObject({code: 3});
		await expect(request('eth_sendTransaction', call('set', 7n))).resolves.toMatch(/^0x/);
		expect(reported).toHaveBeenCalledTimes(3);
	});
});

it("prints under node's own test runner", () => {
	const here = path.dirname(fileURLToPath(import.meta.url));
	const chain = pathToFileURL(path.resolve(here, '../src/in-process-chain.ts')).href;
	const data = encodeFunctionData({abi: Logger.abi, functionName: 'set', args: [7n]});
	fs.writeFileSync(
		'logger.test.js',
		`import {test} from 'node:test';
import {createInProcessChain} from ${JSON.stringify(chain)};
test('logs', async () => {
	const {provider} = await createInProcessChain();
	const send = (tx) => provider.request({method: 'eth_sendTransaction', params: [{from: '${DEPLOYER}', ...tx}]});
	const hash = await send({data: '${Logger.bytecode}'});
	const {contractAddress: to} = await provider.request({method: 'eth_getTransactionReceipt', params: [hash]});
	await send({to, data: '${data}'});
});`,
	);
	const env = {...process.env};
	delete env.NODE_TEST_CONTEXT;

	const {stdout, status} = spawnSync(
		process.execPath,
		['--import', TSX, '--test', '--test-reporter=spec', 'logger.test.js'],
		{
			encoding: 'utf8',
			env,
		},
	);

	expect({status, stdout}).toMatchObject({status: 0});
	expect(stdout.split('\n').filter((line) => line.includes('forge-std: set 7 true'))).toHaveLength(1);
});
