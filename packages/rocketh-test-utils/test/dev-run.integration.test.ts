/**
 * `createTestEnvironment({describedChainId})`: separating what the mock NODE reports from what the
 * config DESCRIBES, so an extension package can test against a dev node with a fresh chain id
 * (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
 *
 * By default the harness injects a `chains` entry under the node's own id, so "a node id nobody
 * describes" cannot occur. With `describedChainId` the entry goes under that id instead, which is
 * what `@rocketh/web` or a programmatic config look like when the node reports a fresh id.
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import {createMapDeploymentStore, createTestEnvironment} from '../src/index.js';

/** 313370000000001: a fresh id in the local dev range (`0x11d0223888401`). */
const FRESH_ID = 313370000000001;

afterEach(() => {
	vi.restoreAllMocks();
});

describe('createTestEnvironment - a dev node with a fresh chain id', () => {
	it("a dev run: the node's id, chains[31337]'s name, tags and autoMine, and no warning", async () => {
		/**
		 * Example: `localhost` declares 31337, the node was started with `DEV_CHAIN_ID=fresh`, and
		 * only `chains[31337]` is described. The environment signs for the node's id and keeps the
		 * dev configuration.
		 */
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const {env} = await createTestEnvironment({
			chainId: FRESH_ID,
			describedChainId: 31337,
			environmentName: 'localhost',
			config: {
				environments: {localhost: {chain: 31337}},
				chains: {31337: {tags: ['local'], autoMine: true}},
			},
		});
		expect(warn).not.toHaveBeenCalled();
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('test');
		expect(env.tags).toEqual({local: true});
	});

	it('leaves the node id undescribed, so an environment declaring nothing gets the placeholder and its warning', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const {env} = await createTestEnvironment({
			chainId: FRESH_ID,
			describedChainId: 31337,
			environmentName: 'localhost',
		});
		expect(warn.mock.calls.map((args) => String(args[0])).some((m) => /has no public info/.test(m))).toBe(true);
		expect(env.network.chain.name).toBe('unknown');
	});

	it('changes nothing for a caller that does not set it: the entry is under the node id', async () => {
		const {env} = await createTestEnvironment({chainId: FRESH_ID});
		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.network.chain.name).toBe('test');
	});

	it("moves a previous dev run's records to .previous when the node restarts with a fresh id", async () => {
		/**
		 * The harness's default store implements `archive`, so a test through `createTestEnvironment`
		 * sees the move (ADR 0020), as with the node and browser stores.
		 */
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const deploymentStore = createMapDeploymentStore();
		await deploymentStore.writeFileWithChainInfo(
			{chainId: '31337', genesisHash: `0x${'0'.repeat(63)}1`},
			'deployments',
			'localhost',
			'Foo.json',
			JSON.stringify({address: `0x${'1'.repeat(40)}`, abi: []}),
		);
		const {env, internal} = await createTestEnvironment({
			chainId: FRESH_ID,
			describedChainId: 31337,
			environmentName: 'localhost',
			deploymentStore,
			config: {environments: {localhost: {chain: 31337}}},
		});
		// what `loadEnvironmentFromStore` and the executor do right after creating the environment
		await internal.loadDeployments();
		expect(Object.keys(env.deployments)).toEqual([]);
		expect(await deploymentStore.hasFile('deployments', 'localhost', '.previous/Foo.json')).toBe(true);
		expect(await deploymentStore.hasFile('deployments', 'localhost', 'Foo.json')).toBe(false);
	});
});
