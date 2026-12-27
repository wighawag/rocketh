/**
 * What a project deploys, on the chain a `memory` run gets (ADR 0031): deterministic deployments, every
 * kind of proxy, a diamond, and a step owned by an account nobody holds the key of. The bytecode is
 * solc's (`fixtures/in-process-chain`), and each assertion asks the chain.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {deploy} from '@rocketh/deploy';
import {diamond} from '@rocketh/diamond';
import type {Artifact} from '@rocketh/core/types';
import {deployViaProxy, type PredefinedProxyContract} from '@rocketh/proxy';
import {execute, read} from '@rocketh/read-execute';
import {toEventSelector, toFunctionSelector} from 'viem';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {loadEnvironmentFromFiles} from '../src/executor/index.js';
import {BoxV1, BoxV2, UUPSBoxV1, UUPSBoxV2} from './fixtures/in-process-chain/boxes.js';

const ANVIL_SECOND = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8';
const SAFE = '0x1111111111111111111111111111111111111111';

let project: string;
let originalCwd: string;

beforeEach(() => {
	project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-in-process-contracts-'));
	originalCwd = process.cwd();
	process.chdir(project);
});

afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(project, {recursive: true, force: true});
});

/** An environment on a new in-process chain, with the functions a deploy script gets. */
async function start(chainConfig: Record<string, unknown> = {}, params: {logEvents?: boolean} = {}) {
	const config = {
		accounts: {deployer: {default: 0}, admin: {default: 1}, safe: {default: SAFE}},
		chains: {31337: chainConfig},
	};
	fs.writeFileSync('package.json', '{"type": "module"}');
	fs.writeFileSync('rocketh.js', `export const config = ${JSON.stringify(config)};`);
	const env = await loadEnvironmentFromFiles(params);
	const {deployer, admin} = env.namedAccounts as Record<string, `0x${string}`>;
	return {
		env,
		deployer,
		admin,
		deploy: deploy(env),
		deployViaProxy: deployViaProxy(env),
		diamond: diamond(env),
		execute: execute(env),
		read: read(env),
	};
}

const at = (address: `0x${string}`) => ({address, abi: BoxV1.abi});

describe('deploy scripts on the in-process chain', () => {
	it('deploys, calls and reads a contract', async () => {
		const {deployer, deploy, execute, read} = await start();

		const {address} = await deploy('Box', {account: deployer, artifact: BoxV1});
		await execute(at(address), {account: deployer, functionName: 'set', args: [7n]});

		expect(await read(at(address), {functionName: 'value'})).toBe(7n);
		expect(((await read(at(address), {functionName: 'setter'})) as string).toLowerCase()).toBe(deployer);
	});

	it('traces what it mined, and what would fail', async () => {
		const {env, deployer, deploy, execute} = await start();
		const {address} = await deploy('Box', {account: deployer, artifact: BoxV1});
		const {transactionHash, gasUsed} = await execute(at(address), {
			account: deployer,
			functionName: 'set',
			args: [7n],
		});
		const ask = (method: string, params: unknown[]) =>
			env.network.provider.request({method, params} as never) as Promise<any>;

		const {gas, failed, structLogs} = await ask('debug_traceTransaction', [transactionHash, {}]);
		expect({gas, failed}).toEqual({gas: Number(gasUsed), failed: false});
		expect(structLogs.map((step: {op: string}) => step.op)).toContain('SSTORE');

		// it keeps the state of past blocks for that, so they can be read
		const number = BigInt((await ask('eth_getTransactionReceipt', [transactionHash])).blockNumber);
		const valueAt = (block: bigint) =>
			ask('eth_call', [{to: address, data: toFunctionSelector('value()')}, `0x${block.toString(16)}`]).then(BigInt);
		expect([await valueAt(number - 1n), await valueAt(number)]).toEqual([0n, 7n]);

		const call = {from: deployer, to: address, data: '0xdeadbeef'};
		const [traced, estimated] = await Promise.all([
			ask('debug_traceCall', [call, 'pending', {tracer: 'callTracer'}]),
			ask('eth_estimateGas', [call]).then(
				() => 'fine',
				() => 'failed',
			),
		]);
		expect(estimated).toBe('failed');
		expect(traced).toMatchObject({type: 'CALL', error: 'execution reverted'});
	});

	it.each(['create2', 'create3'] as const)('deploys with %s at the same address on another chain', async (type) => {
		const addresses: string[] = [];
		for (let i = 0; i < 2; i++) {
			const {deployer, deploy, read} = await start();
			// so that the address cannot come from the deployer's nonce
			if (i === 1) await deploy('Other', {account: deployer, artifact: BoxV2});
			const {address} = await deploy(
				'Box',
				{account: deployer, artifact: BoxV1},
				{deterministic: {type, salt: `0x${'5'.padStart(64, '0')}`}},
			);
			expect(await read(at(address), {functionName: 'version'})).toBe(1n);
			addresses.push(address);
		}

		expect(addresses[1]).toBe(addresses[0]);
	});

	it.each<{proxyContract: PredefinedProxyContract; v1: Artifact; v2: Artifact; args: string[]}>([
		{proxyContract: 'ERC173Proxy', v1: BoxV1, v2: BoxV2, args: []},
		{proxyContract: 'ERC173ProxyWithReceive', v1: BoxV1, v2: BoxV2, args: []},
		{proxyContract: 'SharedAdminOpenZeppelinTransparentProxy', v1: BoxV1, v2: BoxV2, args: []},
		{proxyContract: 'SharedAdminOptimizedTransparentProxy', v1: BoxV1, v2: BoxV2, args: []},
		{proxyContract: 'UUPS', v1: UUPSBoxV1, v2: UUPSBoxV2, args: [ANVIL_SECOND]},
	])('upgrades a $proxyContract, which keeps its storage', async ({proxyContract, v1, v2, args}) => {
		const {deployer, admin, deployViaProxy, execute, read} = await start();
		const options = {owner: admin, proxyContract};
		const first = await deployViaProxy('Box', {account: deployer, artifact: v1, args}, options);
		await execute(at(first.address), {account: deployer, functionName: 'set', args: [7n]});
		expect(await read(at(first.address), {functionName: 'version'})).toBe(1n);

		const second = await deployViaProxy('Box', {account: deployer, artifact: v2, args}, options);

		expect(second.address).toBe(first.address);
		expect(await read(at(first.address), {functionName: 'version'})).toBe(2n);
		expect(await read(at(first.address), {functionName: 'value'})).toBe(7n);
	});

	it('cuts a diamond, which keeps its storage', async () => {
		const {deployer, admin, diamond, execute, read} = await start();
		const first = await diamond(
			'Box',
			{account: deployer},
			{facets: [{artifact: BoxV1, name: 'BoxFacet'}], owner: admin},
		);
		await execute(at(first.address), {account: deployer, functionName: 'set', args: [7n]});
		expect(await read(at(first.address), {functionName: 'version'})).toBe(1n);

		await diamond('Box', {account: deployer}, {facets: [{artifact: BoxV2, name: 'BoxFacet'}], owner: admin});

		expect(await read(at(first.address), {functionName: 'version'})).toBe(2n);
		expect(await read(at(first.address), {functionName: 'value'})).toBe(7n);
	});

	it('names the error of a call that reverts, given a gas limit or not', async () => {
		const {deployer, deploy, execute} = await start();
		const abi = [
			{type: 'function', name: 'fail', stateMutability: 'nonpayable', inputs: [], outputs: []},
			{type: 'error', name: 'Nope', inputs: []},
		] as const;
		// reverts with the selector of `Nope()`, whatever it is sent
		const runtime = `63${toFunctionSelector('Nope()').slice(2)}5f526004601cfd`;
		const bytecode = `0x6b${runtime}5f52600c6014f3` as const;
		const failing = await deploy('Failing', {account: deployer, artifact: {abi, bytecode, metadata: '{}'}});

		const call = {account: deployer, functionName: 'fail'} as const;
		await expect(execute(failing, call)).rejects.toThrow('fail on Failing reverted with Nope()');
		await expect(execute(failing, {...call, gas: 100_000n})).rejects.toThrow('It reverted with Nope().');
	});

	it('names the error of another contract further down the call, from its record', async () => {
		const {deployer, deploy, execute} = await start();
		const fail = {type: 'function', name: 'fail', stateMutability: 'nonpayable', inputs: [], outputs: []} as const;
		const nope = {type: 'error', name: 'Nope', inputs: []} as const;
		// what it reverts with is an error it does not declare, as when the one it calls threw it
		const runtime = `63${toFunctionSelector('Nope()').slice(2)}5f526004601cfd`;
		const bytecode = `0x6b${runtime}5f52600c6014f3` as const;
		const outer = await deploy('Outer', {account: deployer, artifact: {abi: [fail], bytecode, metadata: '{}'}});
		const call = {account: deployer, functionName: 'fail'} as const;
		await expect(execute(outer, call)).rejects.toThrow('fail on Outer reverted with an error the ABI does not declare');

		await deploy('Inner', {account: deployer, artifact: {abi: [fail, nope], bytecode, metadata: '{}'}});

		await expect(execute(outer, call)).rejects.toThrow('fail on Outer reverted with Nope()');
		await expect(execute(outer, {...call, gas: 100_000n})).rejects.toThrow('It reverted with Nope().');
	});

	it('names the error of a read that reverts, its own or that of another contract further down', async () => {
		const {deployer, deploy, read} = await start();
		const get = {
			type: 'function',
			name: 'get',
			stateMutability: 'view',
			inputs: [],
			outputs: [{type: 'uint256'}],
		} as const;
		const notATableClone = {type: 'error', name: 'NotATableClone', inputs: []} as const;
		// reverts with the selector of `NotATableClone()`, whatever it is asked
		const runtime = `63${toFunctionSelector('NotATableClone()').slice(2)}5f526004601cfd`;
		const bytecode = `0x6b${runtime}5f52600c6014f3` as const;
		const outer = await deploy('Outer', {account: deployer, artifact: {abi: [get], bytecode, metadata: '{}'}});
		await expect(read(outer, {functionName: 'get'})).rejects.toThrow(
			'get on Outer reverted with an error the ABI does not declare',
		);

		const inner = await deploy('Inner', {
			account: deployer,
			artifact: {abi: [get, notATableClone], bytecode, metadata: '{}'},
		});

		await expect(read(inner, {functionName: 'get'})).rejects.toThrow('get on Inner reverted with NotATableClone()');
		await expect(read(outer, {functionName: 'get'})).rejects.toThrow('get on Outer reverted with NotATableClone()');
	});

	it.each([
		['prints the events of a transaction, a constructor included, with `logEvents`', true],
		['prints none by default', false],
	])('%s', async (_what, logEvents) => {
		const {env, deployer, deploy, execute} = await start({}, {logEvents});
		const shown: string[] = [];
		env.showMessage = (message) => void shown.push(message);
		const abi = [
			{type: 'function', name: 'ping', stateMutability: 'nonpayable', inputs: [], outputs: []},
			{type: 'event', name: 'Ping', inputs: [{name: 'value', type: 'uint256', indexed: false}]},
		] as const;
		const topic = toEventSelector('Ping(uint256)').slice(2);
		const emitPing = (value: string) => `60${value}5f527f${topic}60205fa1`;
		const runtime = `${emitPing('2a')}00`;
		const constructor = emitPing('07');
		const size = (runtime.length / 2).toString(16).padStart(2, '0');
		const offset = (constructor.length / 2 + 9).toString(16).padStart(2, '0');
		// the constructor emits Ping(7), and any call Ping(42)
		const bytecode = `0x${constructor}60${size}8060${offset}5f395ff3${runtime}` as const;

		const pinger = await deploy('Pinger', {
			account: deployer,
			artifact: {abi, bytecode, metadata: '{}'},
			deterministic: true,
		} as never);
		await execute(pinger as never, {account: deployer, functionName: 'ping'} as never);
		// known by address and the caller's ABI alone
		const same = await deploy('Silent', {account: deployer, artifact: {abi: [abi[0]], bytecode, metadata: '{}'}});
		await execute(same, {account: deployer, functionName: 'ping'});

		const events = shown.map((line) => line.trim()).filter((line) => line.includes(' emitted '));
		expect(events).toEqual(
			logEvents
				? [
						'Pinger emitted Ping(value: 7)',
						'Pinger emitted Ping(value: 42)',
						// from the record of the other one, as for a proxy whose own does not declare it
						'Silent emitted Ping(value: 7)',
						'Silent emitted Ping(value: 42)',
					]
				: [],
		);
	});

	it('saves a deployment whose events cannot be named, and one next to a record with no ABI', async () => {
		const {env, deployer, deploy} = await start({}, {logEvents: true});
		const shown: string[] = [];
		env.showMessage = (message) => void shown.push(message);
		await env.save('Odd', {address: SAFE, bytecode: '0x', argsData: '0x', metadata: '{}'} as never);
		// LOG0, then no code
		const bytecode = '0x5f5fa000' as const;

		await deploy('Quiet', {account: deployer, artifact: {abi: [], bytecode, metadata: '{}'}});

		expect(env.getOrNull('Quiet')).not.toBeNull();
		expect(shown.map((line) => line.trim())).toContain(
			'Quiet emitted an event that no known ABI declares (without a topic)',
		);
	});

	it('runs an opcode Osaka added', async () => {
		const {env, deployer, deploy} = await start();
		// returns CLZ(1), the leading zero bits of 1
		const runtime = '0x60011e5f5260205ff3';

		const {address} = await deploy('Clz', {
			account: deployer,
			artifact: {abi: [], bytecode: `0x68${runtime.slice(2)}5f5260096017f3`, metadata: '{}'},
		});

		expect(await env.network.provider.request({method: 'eth_call', params: [{to: address}, 'latest']})).toBe(
			`0x${'ff'.padStart(64, '0')}`,
		);
	});
});

describe('a step owned by an account rocketh holds no key for', () => {
	it('is sent as that account with `autoImpersonate`, its gas paid by `fundImpersonatedAccounts`', async () => {
		const {env, deployer, deploy, execute, read} = await start({autoImpersonate: true, fundImpersonatedAccounts: true});
		const {address} = await deploy('Box', {account: deployer, artifact: BoxV1});

		await execute(at(address), {account: SAFE, functionName: 'set', args: [7n]});

		expect(await read(at(address), {functionName: 'setter'})).toBe(SAFE);
		expect(env.capturedTransactions.at(-1)).toMatchObject({type: 'intent', signability: 'impersonated'});
		expect(BigInt(await env.network.provider.request({method: 'eth_getBalance', params: [SAFE, 'latest']}))).toBe(0n);
	});

	it('cannot be sent without it', async () => {
		const {env, deployer, deploy, execute} = await start();
		const {address} = await deploy('Box', {account: deployer, artifact: BoxV1});

		await expect(execute(at(address), {account: SAFE, functionName: 'set', args: [7n]})).rejects.toThrow(SAFE);

		expect(env.addressSignability[SAFE]).toBe('unsignable');
	});
});
