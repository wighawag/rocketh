/**
 * A run given no provider, on an environment that declares a real network's chain id, whose endpoint serves
 * another chain (ADR 0021): it is refused before an account is read, or anything is sent or saved. The
 * nodes are real HTTP servers.
 */

import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {inspect} from 'node:util';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ExecutionParams, UserConfig} from '@rocketh/core/types';
import {
	configVariable,
	createExecutor,
	describeRpcFailure,
	loadEnvironmentFromStore,
	WrongChainError,
} from '../src/index.js';
import {memoryStore} from './support/anvil.js';

const SEPOLIA = 11155111;
const hex = (id: number) => `0x${id.toString(16)}`;

let node: http.Server;
let url: string;
let asked: string[];
/** What the node answers to `eth_chainId`. */
let chainId: unknown;

beforeEach(async () => {
	asked = [];
	chainId = hex(31337);
	node = http.createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const {id, method} = JSON.parse(body);
			asked.push(method);
			const answers: Record<string, unknown> = {
				eth_chainId: chainId,
				eth_accounts: [],
				eth_feeHistory: {
					oldestBlock: '0x0',
					baseFeePerGas: ['0x1', '0x1'],
					gasUsedRatio: [0],
					reward: [['0x1', '0x1', '0x1']],
				},
				eth_getBlockByNumber: {number: '0x0', hash: `0x${'42'.padStart(64, '0')}`},
				anvil_nodeInfo: {forkConfig: {forkUrl: 'https://forked.example'}},
			};
			response.end(JSON.stringify({id, jsonrpc: '2.0', result: answers[method] ?? null}));
		});
	});
	await new Promise<void>((resolve) => node.listen(0, '127.0.0.1', resolve));
	url = `http://127.0.0.1:${(node.address() as AddressInfo).port}`;
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
	vi.restoreAllMocks();
	node.closeAllConnections();
	await new Promise((resolve) => node.close(resolve));
});

/** Loads an environment that saves, returning what it wrote with what it threw. */
async function load(config: UserConfig, params: ExecutionParams = {}) {
	const store = memoryStore();
	const run = loadEnvironmentFromStore(config, {environment: 'sepolia', ...params}, store);
	const [env, error] = await run.then(
		(env) => [env, undefined] as const,
		(thrown: Error) => [undefined, thrown] as const,
	);
	return {env, error, written: await store.listFiles('deployments', 'sepolia', () => true)};
}

/** The chain has an endpoint too, as `@rocketh/node` gives each chain viem knows: the environment's wins. */
const chains = {[SEPOLIA]: {rpcUrl: 'http://127.0.0.1:1/public'}};
const sepolia = (settings: object): UserConfig => ({
	environments: {sepolia: {chain: SEPOLIA, overrides: settings}},
	chains,
});

describe('an endpoint that serves another chain than the environment declares', () => {
	it('is refused, saying which chains, where it is set and what to do', async () => {
		const {error, written} = await load(sepolia({rpcUrl: url}));

		expect(error).toBeInstanceOf(WrongChainError);
		expect(error?.message).toContain(
			`The node at ${url} is on chain 31337, but environment "sepolia" is on chain 11155111`,
		);
		expect(error?.message).toContain('Nothing was sent or saved');
		expect(error?.message).toContain('`--is-fork`');
		expect(error?.message).toContain('correct the endpoint set in environments.sepolia.overrides.rpcUrl');
		expect(describeRpcFailure(error)).toBe(error?.message);
		expect(asked).toEqual(['eth_chainId']);
		expect(written).toEqual([]);
	});

	it.each([[0n], [0], ['0x0']])('a provider that answers %s, not a chain id, is refused by name', async (answer) => {
		const provider = {request: async () => answer} as never;

		const {error} = await load(sepolia({}), {provider});

		expect(error).toBeInstanceOf(WrongChainError);
		expect(error?.message).toContain('which is not a chain id');
	});

	it('gets no record from a script that finds its contract there and saves it, as one that sends nothing does', async () => {
		const store = memoryStore();
		const executor = createExecutor(store, {
			prompt: async () => ({proceed: true}),
			exit: () => {
				throw new Error('not expected');
			},
		});
		let ran = false;
		const script = async (env: {save(name: string, deployment: object): Promise<unknown>}) => {
			ran = true;
			await env.save('Box', {address: `0x${'ab'.repeat(20)}`, abi: [], bytecode: '0x', argsData: '0x', metadata: '{}'});
		};
		const run = () =>
			executor.resolveConfigAndExecuteDeployScriptModules(
				[{id: 'box', module: script as never}],
				{environments: {sepolia: {chain: SEPOLIA, overrides: {rpcUrl: url}}}, chains},
				{environment: 'sepolia'},
			);

		await expect(run()).rejects.toThrow(WrongChainError);
		expect(ran).toBe(false);
		expect(await store.listFiles('deployments', 'sepolia', () => true)).toEqual([]);

		// the same script, on the chain that is declared
		chainId = hex(SEPOLIA);
		await run();
		expect(await store.listFiles('deployments', 'sepolia', () => true)).toContain('Box.json');
	});

	it('names the chain when the endpoint is its own', async () => {
		const {error} = await load({environments: {sepolia: {chain: SEPOLIA}}, chains: {[SEPOLIA]: {rpcUrl: url}}});

		expect(error?.message).toContain('the endpoint set in chains[11155111]');
	});

	it('is refused before a secret of the accounts is read, and shows nothing of a secret URL', async () => {
		const read: string[] = [];
		const secretUrl = `${url}/v3/a1B2c3D4e5F6g7H8`;
		const config = {
			...sepolia({rpcUrl: configVariable('URL'), localAccounts: {mnemonic: configVariable('MNEMONIC')}}),
			accounts: {deployer: 0},
		};
		const {error} = await load(config, {
			resolveConfigurationVariable: async (name) => {
				read.push(name);
				return name === 'URL' ? secretUrl : 'test test test test test test test test test test test junk';
			},
		});

		expect(error).toBeInstanceOf(WrongChainError);
		expect(error?.message).toContain("The node at configVariable('URL') is on chain 31337");
		expect(inspect(error)).not.toContain('a1B2c3D4e5F6g7H8');
		expect(inspect(error)).not.toContain(new URL(url).host);
		expect(read).toEqual(['URL']);
	});

	it.each([[null], ['soon'], ['0x0'], ['0x'], [{}], [[SEPOLIA]], [true]])(
		'an answer that is not a chain id is refused too: %j',
		async (answer) => {
			chainId = answer;

			const {error, written} = await load(sepolia({rpcUrl: url}));

			expect(error).toBeInstanceOf(WrongChainError);
			expect(error?.message).toContain('which is not a chain id');
			expect(written).toEqual([]);
		},
	);
});

describe('what goes on as before', () => {
	it.each<[string, number, UserConfig, ExecutionParams]>([
		['the declared chain', SEPOLIA, {environments: {sepolia: {chain: SEPOLIA}}}, {}],
		['a dev node on the other dev id', 1337, {environments: {sepolia: {chain: 31337}}}, {}],
		['a dev node with a fresh id', 313370000000001, {environments: {sepolia: {chain: 31337}}}, {}],
		['a dev environment on a node that forks another network', 1, {environments: {sepolia: {chain: 31337}}}, {}],
		[
			'a fork with an id of its own',
			31337,
			{environments: {sepolia: {chain: SEPOLIA}}},
			{environment: {fork: 'sepolia'}},
		],
		[
			'a fork with the id of its network',
			SEPOLIA,
			{environments: {sepolia: {chain: SEPOLIA}}},
			{environment: {fork: 'sepolia'}},
		],
	])('%s', async (_, id, config, params) => {
		chainId = hex(id);
		const settings = {rpcUrl: url};
		const {chain} = config.environments!.sepolia;

		const {env, error} = await load(
			{environments: {sepolia: {chain, overrides: settings, whenForked: settings}}, chains},
			params,
		);

		expect(error).toBeUndefined();
		expect(env?.network.chain.id).toBe(id);
	});

	it('an environment that declares no chain, given a provider', async () => {
		const provider = {
			request: async ({method}: {method: string}) => (method === 'eth_accounts' ? [] : hex(4242)),
		} as never;

		const {env, error} = await load({}, {provider});

		expect(error).toBeUndefined();
		expect(env?.network.chain.id).toBe(4242);
	});
});

describe('records already made from an endpoint of another chain', () => {
	it('are refused by the right endpoint, which says they are not of this network, and are left there', async () => {
		chainId = hex(SEPOLIA);
		const store = memoryStore();
		await store.writeFile('deployments', 'sepolia', '.chain', JSON.stringify({chainId: '31337'}));
		await store.writeFile('deployments', 'sepolia', 'Box.json', '{}');

		const run = loadEnvironmentFromStore(sepolia({rpcUrl: url}), {environment: 'sepolia'}, store);

		await expect(run).rejects.toThrow(
			'The records in deployments/sepolia were made on chain 31337, and the node of this run is on chain 11155111. ' +
				"If 'sepolia' is chain 11155111, they are not its deployments",
		);
		expect(await store.listFiles('deployments', 'sepolia', () => true)).toEqual(['.chain', 'Box.json']);
	});
	it.each([
		['.chainId', `${SEPOLIA}\n`],
		['.chain', `{"chainId": ${SEPOLIA}}`],
		['.chain', '{}'],
	])('are not called wrong when %s holds %j, and load once it is corrected as told', async (file, content) => {
		chainId = hex(SEPOLIA);
		const store = memoryStore();
		const names = async () => (await store.listFiles('deployments', 'sepolia', () => true)).sort();
		await store.writeFile('deployments', 'sepolia', file, content);
		await store.writeFile('deployments', 'sepolia', 'Box.json', '{}');
		const run = () => loadEnvironmentFromStore(sepolia({rpcUrl: url}), {environment: 'sepolia'}, store);

		const {message} = await run().then(
			() => new Error('it was expected to be refused'),
			(thrown: Error) => thrown,
		);

		expect(message).not.toContain('move the folder away');
		expect(await names()).toEqual([file, 'Box.json']);
		const [corrected] = /\{"chainId": "\d+"\}/.exec(message)!;
		await store.writeFile('deployments', 'sepolia', '.chain', corrected);
		expect((await run()).getOrNull('Box')).not.toBeNull();
	});
});
