/**
 * A provider-less DEV run asks its node which chain it is, through the one connection it then uses
 * (`docs/adr/0021-a-provider-less-dev-run-asks-its-node.md`).
 *
 * The `rocketh` CLI passes no provider. Off a fork it used to sign for the DECLARED id without
 * asking, which for a dev node started with a fresh chain id meant every transaction was signed
 * for 31337 and rejected. For a declared dev id (31337, 1337) the endpoint is known without the
 * node's id, from the declared side, so the run asks it, and then connects to that SAME endpoint
 * whatever bucket the answer selects.
 *
 * The node is a real local HTTP JSON-RPC server (Node's `http` module) on an ephemeral port, so
 * every claim about which endpoint was dialled is made about real requests.
 */

import {describe, it, expect, vi, beforeAll, afterAll, afterEach} from 'vitest';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {
	getChainIdForEnvironment,
	loadEnvironmentFromStore,
	resolveConfig,
	resolveDevRunEndpoint,
	resolveExecutionParams,
} from '../src/executor/index.js';
import type {ChainInfo, DeploymentStore, UserConfig} from '@rocketh/core/types';

const ACCOUNT = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8';
const FRESH_ID = 313370000000001;

/** A JSON-RPC node answering `eth_chainId` with `chainId`, recording every method it was asked. */
function startNode(chainId: () => number) {
	const asked: string[] = [];
	const server = http.createServer((req, res) => {
		let body = '';
		req.on('data', (chunk) => (body += chunk));
		req.on('end', () => {
			const {id, method} = JSON.parse(body) as {id: number; method: string};
			asked.push(method);
			const result =
				method === 'eth_chainId'
					? `0x${chainId().toString(16)}`
					: method === 'eth_accounts'
						? [ACCOUNT]
						: method === 'eth_getBlockByNumber'
							? {number: '0x0', hash: `0x${'a'.repeat(64)}`}
							: null;
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({jsonrpc: '2.0', id, result}));
		});
	});
	return {server, asked};
}

let nodeChainId = FRESH_ID;
const node = startNode(() => nodeChainId);
/** A second node, so a run connecting to the wrong endpoint shows. */
const otherNode = startNode(() => 1);
let url = '';
let otherUrl = '';

beforeAll(async () => {
	for (const n of [node, otherNode]) {
		await new Promise<void>((resolve) => n.server.listen(0, '127.0.0.1', resolve));
	}
	url = `http://127.0.0.1:${(node.server.address() as AddressInfo).port}`;
	otherUrl = `http://127.0.0.1:${(otherNode.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	for (const n of [node, otherNode]) {
		await new Promise<void>((resolve) => n.server.close(() => resolve()));
	}
});

afterEach(() => {
	nodeChainId = FRESH_ID;
	node.asked.length = 0;
	otherNode.asked.length = 0;
	vi.restoreAllMocks();
});

const chainInfo = (id: number, name: string, rpcUrl: string): ChainInfo => ({
	id,
	name,
	nativeCurrency: {name, symbol: 'ETH', decimals: 18},
	rpcUrls: {default: {http: [rpcUrl]}},
	chainType: 'default',
});

function emptyStore(): DeploymentStore {
	return {
		listFiles: async () => [],
		deleteAll: async () => {},
		hasFile: async () => false,
		writeFile: async () => {},
		writeFileWithChainInfo: async () => {},
		readFile: async () => '',
		deleteFile: async () => {},
	};
}

describe('resolveDevRunEndpoint: the one place a provider-less dev run connects', () => {
	it('is overrides.rpcUrl, else chains[declared].rpcUrl, else the info default url', () => {
		const base = {chains: {31337: {rpcUrl: 'http://a:1', info: chainInfo(31337, 'l', 'http://b:2')}}};
		expect(
			resolveDevRunEndpoint(
				resolveConfig({...base, environments: {localhost: {chain: 31337, overrides: {rpcUrl: 'http://o:3'}}}}),
				'localhost',
			),
		).toBe('http://o:3');
		expect(
			resolveDevRunEndpoint(resolveConfig({...base, environments: {localhost: {chain: 31337}}}), 'localhost'),
		).toBe('http://a:1');
		expect(
			resolveDevRunEndpoint(
				resolveConfig({
					chains: {31337: {info: chainInfo(31337, 'l', 'http://b:2')}},
					environments: {localhost: {chain: 31337}},
				}),
				'localhost',
			),
		).toBe('http://b:2');
	});

	it('lets an empty rpcUrl fall through to the info url, as the chain config does', () => {
		const resolved = resolveConfig({
			chains: {31337: {rpcUrl: '', info: chainInfo(31337, 'l', 'http://b:2')}},
			environments: {localhost: {chain: 31337}},
		});
		expect(resolveDevRunEndpoint(resolved, 'localhost')).toBe('http://b:2');
	});

	it('is undefined unless the environment declares a dev id', () => {
		const chains = {1: {rpcUrl: 'http://a:1'}, 31337: {rpcUrl: 'http://a:1'}};
		expect(
			resolveDevRunEndpoint(resolveConfig({chains, environments: {mainnet: {chain: 1}}}), 'mainnet'),
		).toBeUndefined();
		expect(resolveDevRunEndpoint(resolveConfig({chains}), 'localhost')).toBeUndefined();
	});
});

describe('a provider-less dev run asks its node', () => {
	/**
	 * Example: `rocketh -e localhost` against a dev node started with `DEV_CHAIN_ID=fresh`. The run
	 * signs for the node's id, keeps the dev configuration, and talks to the node it asked.
	 */
	it("adopts the node's id and connects to the endpoint it asked", async () => {
		const config: UserConfig = {
			accounts: {deployer: ACCOUNT},
			chains: {31337: {rpcUrl: url, info: chainInfo(31337, 'localhost', url), tags: ['local']}},
			environments: {localhost: {chain: 31337}},
		};
		const warn = vi.spyOn(console, 'warn');
		const env = await loadEnvironmentFromStore(config, {environment: 'localhost'}, emptyStore());
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('localhost');
		expect(env.tags).toEqual({local: true});
		expect(warn).not.toHaveBeenCalled();
		expect(node.asked).toContain('eth_chainId');
		expect(node.asked).toContain('eth_getBlockByNumber');
	});

	it('honours overrides.rpcUrl, a non-default port, for both the question and the connection', async () => {
		const resolved = resolveConfig({
			chains: {31337: {rpcUrl: otherUrl, info: chainInfo(31337, 'localhost', otherUrl)}},
			environments: {localhost: {chain: 31337, overrides: {rpcUrl: url}}},
		});
		const chainId = await getChainIdForEnvironment(resolved, 'localhost', {environment: 'localhost'});
		const params = resolveExecutionParams(resolved, {environment: 'localhost'}, chainId);
		expect(chainId).toBe(FRESH_ID);
		await params.provider.request({method: 'eth_blockNumber'} as never);
		expect(node.asked).toEqual(['eth_chainId', 'eth_blockNumber']);
		expect(otherNode.asked).toEqual([]);
	});

	it('connects to the asked endpoint for a declared 1337 whose node reports an in-range id (bucket chains[31337])', async () => {
		const resolved = resolveConfig({
			chains: {
				31337: {rpcUrl: otherUrl, info: chainInfo(31337, 'hardhat', otherUrl)},
				1337: {rpcUrl: url, info: chainInfo(1337, 'geth-dev', url)},
			},
			environments: {localhost: {chain: 1337}},
		});
		const chainId = await getChainIdForEnvironment(resolved, 'localhost', {environment: 'localhost'});
		const params = resolveExecutionParams(resolved, {environment: 'localhost'}, chainId);
		expect(params.chain.name).toBe('hardhat');
		await params.provider.request({method: 'eth_blockNumber'} as never);
		expect(otherNode.asked).toEqual([]);
	});

	/**
	 * `localhost` pointed at a node that answers 1 (an `anvil --fork-url` of mainnet): today's
	 * warning, `chains[1]`'s configuration, and NEVER `chains[1]`'s public endpoint.
	 */
	it("a node answering 1: the warning, chains[1]'s info, and still the endpoint it asked", async () => {
		nodeChainId = 1;
		const resolved = resolveConfig({
			chains: {
				31337: {rpcUrl: url, info: chainInfo(31337, 'localhost', url)},
				1: {rpcUrl: otherUrl, info: chainInfo(1, 'mainnet', otherUrl)},
			},
			environments: {localhost: {chain: 31337}},
		});
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const chainId = await getChainIdForEnvironment(resolved, 'localhost', {environment: 'localhost'});
		const params = resolveExecutionParams(resolved, {environment: 'localhost'}, chainId);
		expect(chainId).toBe(1);
		expect(warn.mock.calls.some((args) => /The node reports chainId 1/.test(String(args[0])))).toBe(true);
		expect(params.chain.name).toBe('mainnet');
		await params.provider.request({method: 'eth_blockNumber'} as never);
		expect(otherNode.asked).toEqual([]);
	});

	it('throws naming the endpoint when the node is down', async () => {
		const down = 'http://127.0.0.1:1';
		const resolved = resolveConfig({
			chains: {31337: {rpcUrl: down, info: chainInfo(31337, 'localhost', down)}},
			environments: {localhost: {chain: 31337}},
		});
		await expect(getChainIdForEnvironment(resolved, 'localhost', {environment: 'localhost'})).rejects.toThrow(
			/Could not reach the node at http:\/\/127\.0\.0\.1:1/,
		);
	});
});

describe('everything else is unchanged', () => {
	it('a provider-less run declaring a non-dev id does not ask: the declared id', async () => {
		const resolved = resolveConfig({
			chains: {11155111: {rpcUrl: url, info: chainInfo(11155111, 'sepolia', url)}},
			environments: {sepolia: {chain: 11155111}},
		});
		expect(await getChainIdForEnvironment(resolved, 'sepolia', {environment: 'sepolia'})).toBe(11155111);
		expect(node.asked).toEqual([]);
	});

	it('a provider-less run declaring nothing still throws the old error', async () => {
		await expect(getChainIdForEnvironment(resolveConfig({}), 'localhost', {environment: 'localhost'})).rejects.toThrow(
			/Could not find chainId for environment named "localhost"/,
		);
	});

	it('a run that supplies a provider asks that provider and nothing else', async () => {
		const resolved = resolveConfig({
			chains: {31337: {rpcUrl: url, info: chainInfo(31337, 'localhost', url)}},
			environments: {localhost: {chain: 31337}},
		});
		const provider = {request: vi.fn(async () => '0x7a69')};
		expect(
			await getChainIdForEnvironment(resolved, 'localhost', {environment: 'localhost', provider: provider as never}),
		).toBe(31337);
		expect(node.asked).toEqual([]);
	});
});
