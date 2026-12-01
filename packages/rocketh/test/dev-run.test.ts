/**
 * A DEV RUN follows its node's chain id (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
 *
 * A dev node may start with a fresh chain id (31337 followed by a timestamp) so a browser wallet,
 * which caches nonces per chain id, sees a new chain after a restart. For rocketh that must cost
 * nothing: the run adopts the node's id silently and keeps reading the dev configuration
 * (`chains[31337]` for an in-range id, else the declared id's), whatever the runtime. Everything
 * that is not a dev run keeps today's behaviour: the warning, the node's own bucket, the refusal.
 *
 * Like the other tests in this folder these do NOT use `@rocketh/test-utils` (nx cycle) and build
 * a REAL environment through `loadEnvironmentFromStore`, which is also hardhat-deploy's path. The
 * harness option that models the same thing for extension packages is exercised in
 * `packages/rocketh-test-utils/test/dev-run.integration.test.ts`.
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import {isDevRun, devRunConfigurationChainId} from '../src/index.js';
import {loadEnvironmentFromStore, resolveConfig, resolveExecutionParams} from '../src/executor/index.js';
import type {ChainInfo, ChainUserConfig, DeploymentStore, UserConfig} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';

const ACCOUNT = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8' as `0x${string}`;
const GENESIS_HASH = ('0x' + '0'.repeat(64)) as `0x${string}`;

/** 313370000000001, a fresh id inside the convention range (`0x11d0223888401`). */
const FRESH_ID = 313370000000001;

/** The two notices this file distinguishes. */
const CHAIN_ID_WARNING = /The node reports chainId/;
const PLACEHOLDER_WARNING = /has no public info/;

const chainInfo = (id: number, name: string, symbol: string): ChainInfo => ({
	id,
	name,
	nativeCurrency: {name, symbol, decimals: 18},
	rpcUrls: {default: {http: ['http://127.0.0.1:8545']}},
	chainType: 'default',
});

/** The user's own dev node: tags and `autoMine` are what a dev run must keep. */
const devChain: ChainUserConfig = {
	info: chainInfo(31337, 'localhost', 'DEV'),
	tags: ['local', 'dev-bucket'],
	autoMine: true,
};

/** `declared: null` is an environment that declares no chain id. */
function config(chains: UserConfig['chains'], declared: number | null = 31337): UserConfig {
	return {
		accounts: {deployer: ACCOUNT},
		defaultPollingInterval: 0.001,
		chains,
		environments: declared === null ? {} : {localhost: {chain: declared}},
	};
}

function mockProvider(chainId: number): EIP1193ProviderWithoutEvents {
	return {
		request: (async (args: {method: string}) => {
			switch (args.method) {
				case 'eth_chainId':
					return `0x${chainId.toString(16)}`;
				case 'eth_accounts':
					return [ACCOUNT];
				case 'eth_getBlockByNumber':
					return {number: '0x0', hash: GENESIS_HASH};
				default:
					throw new Error(`mock: ${args.method}`);
			}
		}) as never,
	} as EIP1193ProviderWithoutEvents;
}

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

async function run(userConfig: UserConfig, nodeChainId: number) {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	const env = await loadEnvironmentFromStore(
		userConfig,
		{environment: 'localhost', provider: mockProvider(nodeChainId)},
		emptyStore(),
	);
	const warnings = warn.mock.calls.map((args) => String(args[0]));
	return {env, warnings};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('isDevRun: a declared dev id AND a node reporting a dev id', () => {
	it.each([
		['declared 31337, node 31337', 31337, 31337],
		['declared 31337, node 1337 (the other dev id)', 31337, 1337],
		['declared 1337, node 31337', 1337, 31337],
		['declared 31337, node in range, undescribed', 31337, FRESH_ID],
		['declared 1337, node in range, undescribed', 1337, FRESH_ID],
	])('is a dev run: %s', (_label, declared, node) => {
		expect(isDevRun({chains: {}}, declared, node)).toBe(true);
	});

	it.each([
		['declared 31337, node 1 (anvil --fork-url as localhost)', 31337, 1],
		['declared 31337, node 11155111', 31337, 11155111],
		['nothing declared, node 31337', undefined, 31337],
		['nothing declared, node in range', undefined, FRESH_ID],
		['declared 1, node 1', 1, 1],
		['declared in range, node in range', FRESH_ID, FRESH_ID],
	])('is not a dev run: %s', (_label, declared, node) => {
		expect(isDevRun({chains: {}}, declared, node)).toBe(false);
	});

	it('is not a dev run for an in-range id the user describes in chains: that id is a real network', () => {
		expect(isDevRun({chains: {[FRESH_ID]: {info: chainInfo(FRESH_ID, 'mine', 'MINE')}}}, 31337, FRESH_ID)).toBe(false);
	});

	it('keeps a dev run for 31337 or 1337 even when a runtime describes them (viem prefills both in @rocketh/node)', () => {
		const prefilled = {31337: {info: chainInfo(31337, 'hardhat', 'ETH')}, 1337: {info: chainInfo(1337, 'x', 'X')}};
		expect(isDevRun({chains: prefilled}, 31337, 1337)).toBe(true);
		expect(isDevRun({chains: prefilled}, 1337, 31337)).toBe(true);
	});

	it('reads its configuration from chains[31337] for an in-range id, else from the declared id', () => {
		expect(devRunConfigurationChainId(31337, FRESH_ID)).toBe(31337);
		expect(devRunConfigurationChainId(1337, FRESH_ID)).toBe(31337);
		expect(devRunConfigurationChainId(31337, 1337)).toBe(31337);
		expect(devRunConfigurationChainId(1337, 31337)).toBe(1337);
	});
});

describe('a dev run against a node reporting a fresh chain id', () => {
	/**
	 * Example: `localhost` declares 31337 (every template does) and the dev node was started with
	 * `DEV_CHAIN_ID=fresh`. No entry describes the fresh id, as in `@rocketh/web` or a programmatic
	 * config. The run signs for the node's id, keeps `chains[31337]`'s settings, and says nothing.
	 */
	it("adopts the node's id silently and keeps chains[31337]'s info, tags and autoMine", async () => {
		const {env, warnings} = await run(config({31337: devChain}), FRESH_ID);
		expect(warnings.filter((w) => CHAIN_ID_WARNING.test(w) || PLACEHOLDER_WARNING.test(w))).toEqual([]);
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('localhost');
		expect(env.network.chain.nativeCurrency.symbol).toBe('DEV');
		expect(env.tags).toEqual({local: true, 'dev-bucket': true});
	});

	it("resolves chains[31337]'s autoMine and its reset default (on, as for 31337) for an in-range node id", () => {
		const resolved = resolveExecutionParams(
			resolveConfig(config({31337: devChain})),
			{environment: 'localhost', provider: mockProvider(FRESH_ID)},
			FRESH_ID,
		);
		expect(resolved.chain.id).toBe(FRESH_ID);
		expect(resolved.environment.autoMine).toBe(true);
		expect(resolved.environment.deleteDeploymentsIfDifferentGenesisHash).toBe(true);
	});

	it('uses the declared bucket for the other dev id when chains are not prefilled (no placeholder, no warning)', async () => {
		const {env, warnings} = await run(config({31337: devChain}), 1337);
		expect(warnings).toEqual([]);
		expect(env.network.chain.id).toBe(1337);
		expect(env.network.chain.name).toBe('localhost');
	});

	it('reads chains[1337] for an environment declaring 1337 whose node reports 31337', async () => {
		const {env, warnings} = await run(
			config({1337: {info: chainInfo(1337, 'geth-dev', 'GETH'), tags: ['geth']}}, 1337),
			31337,
		);
		expect(warnings).toEqual([]);
		expect(env.network.chain.id).toBe(31337);
		expect(env.network.chain.name).toBe('geth-dev');
		expect(env.tags).toEqual({geth: true});
	});

	it('does the same for an environment declaring 1337: an in-range id reads chains[31337]', async () => {
		const {env, warnings} = await run(
			config({31337: devChain, 1337: {info: chainInfo(1337, 'other', 'OTHER')}}, 1337),
			FRESH_ID,
		);
		expect(warnings.filter((w) => CHAIN_ID_WARNING.test(w))).toEqual([]);
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('localhost');
	});

	/**
	 * `@rocketh/node` fills `chains` with every chain viem knows, 31337 and 1337 included. A dev run
	 * must not behave differently there: the declared id's bucket, not the node's.
	 */
	it("uses the declared bucket for the other dev id, with info.id set to the node's, in a runtime that prefills chains", async () => {
		const prefilled = {31337: devChain, 1337: {info: chainInfo(1337, 'geth-dev', 'GETH'), tags: ['geth']}};
		const {env, warnings} = await run(config(prefilled), 1337);
		expect(warnings.filter((w) => CHAIN_ID_WARNING.test(w))).toEqual([]);
		expect(env.network.chain.id).toBe(1337);
		expect(env.network.chain.name).toBe('localhost');
		expect(env.tags).toEqual({local: true, 'dev-bucket': true});
	});
});

describe("what is NOT a dev run keeps today's behaviour", () => {
	it('an in-range id the config describes: that entry, and the warning', async () => {
		const described = {31337: devChain, [FRESH_ID]: {info: chainInfo(FRESH_ID, 'my-real-net', 'REAL'), tags: ['real']}};
		const {env, warnings} = await run(config(described), FRESH_ID);
		expect(warnings.filter((w) => CHAIN_ID_WARNING.test(w))).toHaveLength(1);
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('my-real-net');
		expect(env.tags).toEqual({real: true});
	});

	it("the anvil --fork-url shape (declared 31337, node 1): the warning, and chains[1]'s bucket", async () => {
		const {env, warnings} = await run(config({31337: devChain, 1: {info: chainInfo(1, 'mainnet', 'ETH')}}), 1);
		expect(warnings.filter((w) => CHAIN_ID_WARNING.test(w))).toHaveLength(1);
		expect(env.network.chain.id).toBe(1);
		expect(env.network.chain.name).toBe('mainnet');
	});

	it('a declared real network against another node id: refused', async () => {
		await expect(
			run(config({11155111: {info: chainInfo(11155111, 'sepolia', 'ETH')}}, 11155111), FRESH_ID),
		).rejects.toThrow(/Refusing to continue/);
	});

	it("an environment declaring nothing: the node's own bucket, with the placeholder warning when undescribed", async () => {
		const {env, warnings} = await run(config({31337: devChain}, null), FRESH_ID);
		expect(warnings.filter((w) => PLACEHOLDER_WARNING.test(w))).toHaveLength(1);
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('unknown');
	});
});
