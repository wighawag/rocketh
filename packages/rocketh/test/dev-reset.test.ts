/**
 * What happens to a dev environment's records when the node behind it changed
 * (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
 *
 * A dev node restarted with a new chain id (`DEV_CHAIN_ID=fresh`) or a new genesis leaves records
 * that describe contracts which no longer exist. They are MOVED ASIDE, to
 * `deployments/<env>/.previous/`, with a console notice, so nobody deletes `deployments/localhost`
 * by hand and an unexpected reset can be undone. On a chain id change that happens only when the
 * run is a dev run AND the records were made on a dev chain too AND
 * `deleteDeploymentsIfDifferentGenesisHash` is on; every other mismatch throws, and the records
 * of a long-lived chain are never touched.
 *
 * Like the other tests in this folder these do NOT use `@rocketh/test-utils` (nx cycle) and build
 * a REAL environment through `loadEnvironmentFromStore`. The store is an in-memory one with an
 * `archive`, as the node and browser stores have; the stores' own `archive` is tested in their
 * packages.
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import {loadEnvironmentFromStore} from '../src/executor/index.js';
import type {ChainInfo, DeploymentStore, UserConfig} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';

const ACCOUNT = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8' as `0x${string}`;
const GENESIS_A = ('0x' + 'a'.repeat(64)) as `0x${string}`;
const GENESIS_B = ('0x' + 'b'.repeat(64)) as `0x${string}`;

/** Two fresh ids in the local dev range, as two restarts with `DEV_CHAIN_ID=fresh` give. */
const FRESH_1 = 313370000000001;
const FRESH_2 = 313370000000002;
/** A long-lived chain nobody described (a private devnet, an L2 viem does not list). */
const LONG_LIVED = 4242;

const chainInfo = (id: number, name: string): ChainInfo => ({
	id,
	name,
	nativeCurrency: {name, symbol: 'ETH', decimals: 18},
	rpcUrls: {default: {http: ['http://127.0.0.1:8545']}},
	chainType: 'default',
});

function config(extra: Partial<UserConfig> = {}): UserConfig {
	return {
		accounts: {deployer: ACCOUNT},
		defaultPollingInterval: 0.001,
		chains: {31337: {info: chainInfo(31337, 'localhost')}, ...extra.chains},
		environments: {localhost: {chain: 31337}, ...extra.environments},
	};
}

function mockProvider(chainId: number, genesisHash: `0x${string}`): EIP1193ProviderWithoutEvents {
	return {
		request: (async (args: {method: string}) => {
			switch (args.method) {
				case 'eth_chainId':
					return `0x${chainId.toString(16)}`;
				case 'eth_accounts':
					return [ACCOUNT];
				case 'eth_getBlockByNumber':
					return {number: '0x0', hash: genesisHash};
				default:
					throw new Error(`mock: ${args.method}`);
			}
		}) as never,
	} as EIP1193ProviderWithoutEvents;
}

/** An in-memory store keyed by `<env>/<name>`; `withArchive: false` models a store without `archive`. */
function memoryStore(withArchive = true) {
	const files = new Map<string, string>();
	const key = (env: string, name: string) => `${env}/${name}`;
	const store: DeploymentStore = {
		async listFiles(_folder, env, filter) {
			const names = [...files.keys()]
				.filter((k) => k.startsWith(`${env}/`))
				.map((k) => k.slice(env.length + 1).split('/')[0]);
			const unique = [...new Set(names)];
			if (unique.length === 0) throw new Error('no folder');
			return filter ? unique.filter(filter) : unique;
		},
		async deleteAll(_folder, env) {
			for (const k of [...files.keys()]) if (k.startsWith(`${env}/`)) files.delete(k);
		},
		async hasFile(_folder, env, name) {
			return files.has(key(env, name));
		},
		async writeFile(_folder, env, name, content) {
			files.set(key(env, name), content);
		},
		async writeFileWithChainInfo(chain, _folder, env, name, content) {
			if (!files.has(key(env, '.chain'))) files.set(key(env, '.chain'), JSON.stringify(chain));
			files.set(key(env, name), content);
		},
		async readFile(_folder, env, name) {
			const value = files.get(key(env, name));
			if (value === undefined) throw new Error(`no file ${name}`);
			return value;
		},
		async deleteFile(_folder, env, name) {
			files.delete(key(env, name));
		},
		...(withArchive && {
			async archive(_folder: string, env: string, archiveName: string) {
				for (const k of [...files.keys()]) if (k.startsWith(`${env}/${archiveName}/`)) files.delete(k);
				for (const [k, content] of [...files.entries()]) {
					if (k.startsWith(`${env}/`)) {
						files.delete(k);
						files.set(`${env}/${archiveName}/${k.slice(env.length + 1)}`, content);
					}
				}
			},
		}),
	};
	return {store, files};
}

/** Records as a previous run left them: `.chain`, a deployment, a solc input, the migrations. */
function recordsFor(files: Map<string, string>, env: string, chainId: number, genesisHash = GENESIS_A) {
	files.set(`${env}/.chain`, JSON.stringify({chainId: String(chainId), genesisHash}));
	files.set(`${env}/Foo.json`, JSON.stringify({address: '0x' + '1'.repeat(40), abi: []}));
	files.set(`${env}/solcInputs/abc.json`, '{}');
	files.set(`${env}/.migrations.json`, '{}');
}

async function run(
	userConfig: UserConfig,
	store: DeploymentStore,
	nodeChainId: number,
	genesisHash = GENESIS_A,
	environment = 'localhost',
) {
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const env = await loadEnvironmentFromStore(
			userConfig,
			{environment, provider: mockProvider(nodeChainId, genesisHash)},
			store,
		);
		return {env, notices: warn.mock.calls.map((args) => String(args[0]))};
	} finally {
		warn.mockRestore();
	}
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('a dev node restarted with a fresh chain id: the records are moved aside', () => {
	it('moves the 31337 records to .previous with a notice naming both ids and where they went', async () => {
		/**
		 * Example: deployments were made on hardhat's 31337, then the dev node was restarted with
		 * `DEV_CHAIN_ID=fresh`. The run starts clean, and the old records are kept in `.previous`.
		 */
		const {store, files} = memoryStore();
		recordsFor(files, 'localhost', 31337);

		const {env, notices} = await run(config(), store, FRESH_1);

		expect(Object.keys(env.deployments)).toEqual([]);
		expect(
			notices.some((n) => n.includes(`${FRESH_1}`) && n.includes('31337') && n.includes('localhost/.previous')),
		).toBe(true);
		expect(files.get('localhost/.previous/Foo.json')).toBeDefined();
		expect(files.get('localhost/.previous/solcInputs/abc.json')).toBe('{}');
		expect(files.get('localhost/.previous/.chain')).toContain('31337');
		expect(files.has('localhost/Foo.json')).toBe(false);
	});

	it('replaces .previous on a second reset: only the last set is kept, never nested', async () => {
		const {store, files} = memoryStore();
		recordsFor(files, 'localhost', 31337);
		await run(config(), store, FRESH_1);
		// the run after the first restart deploys again, on FRESH_1
		files.set('localhost/.chain', JSON.stringify({chainId: String(FRESH_1), genesisHash: GENESIS_A}));
		files.set('localhost/Bar.json', JSON.stringify({address: '0x' + '2'.repeat(40), abi: []}));

		await run(config(), store, FRESH_2);

		expect(files.get('localhost/.previous/.chain')).toContain(String(FRESH_1));
		expect(files.has('localhost/.previous/Bar.json')).toBe(true);
		expect(files.has('localhost/.previous/Foo.json')).toBe(false);
		expect([...files.keys()].some((k) => k.includes('.previous/.previous'))).toBe(false);
	});

	it('a genesis change on the same id moves them aside too, with a notice (it used to delete silently)', async () => {
		const {store, files} = memoryStore();
		recordsFor(files, 'localhost', 31337, GENESIS_A);

		const {env, notices} = await run(config(), store, 31337, GENESIS_B);

		expect(Object.keys(env.deployments)).toEqual([]);
		expect(notices.some((n) => n.includes(GENESIS_A) && n.includes(GENESIS_B) && n.includes('.previous'))).toBe(true);
		expect(files.has('localhost/.previous/Foo.json')).toBe(true);
	});

	it('a store without archive deletes them, and the notice says nothing was kept', async () => {
		const {store, files} = memoryStore(false);
		recordsFor(files, 'localhost', 31337);

		const {notices} = await run(config(), store, FRESH_1);

		expect([...files.keys()]).toEqual([]);
		expect(notices.some((n) => /deleted \(this deployment store cannot keep a copy\)/.test(n))).toBe(true);
	});
});

describe('every other chain id mismatch throws, and nothing is moved', () => {
	function snapshot(files: Map<string, string>) {
		return JSON.stringify([...files.entries()].sort());
	}

	/**
	 * THE SAFETY TEST. `localhost` was pointed at a long-lived chain and deployed there, then
	 * pointed back at a dev node. The dev node's run is a dev run, but the records are not a dev
	 * chain's: they must survive untouched.
	 */
	it.each([
		['undescribed', {}],
		['described in chains', {chains: {[LONG_LIVED]: {info: chainInfo(LONG_LIVED, 'devnet')}}}],
	])(
		"a long-lived chain's records (%s) under localhost, then a dev node: throws, records untouched",
		async (_l, extra) => {
			const {store, files} = memoryStore();
			recordsFor(files, 'localhost', LONG_LIVED);
			const before = snapshot(files);

			await expect(run(config(extra), store, 31337)).rejects.toThrow(
				/moves records aside on a chain id change only for a dev run/,
			);
			expect(snapshot(files)).toBe(before);
		},
	);

	it('an in-range network the user described in chains (story 11), then a dev node: throws, records untouched', async () => {
		const {store, files} = memoryStore();
		recordsFor(files, 'localhost', FRESH_1);
		const before = snapshot(files);

		await expect(run(config({chains: {[FRESH_1]: {info: chainInfo(FRESH_1, 'mine')}}}), store, 31337)).rejects.toThrow(
			/different chainId/,
		);
		expect(snapshot(files)).toBe(before);
	});

	it('records for an in-range id under an environment declaring a real id: throws, nothing moved', async () => {
		const {store, files} = memoryStore();
		recordsFor(files, 'staging', FRESH_1);
		const before = snapshot(files);
		const userConfig = config({
			chains: {11155111: {info: chainInfo(11155111, 'sepolia')}},
			environments: {staging: {chain: 11155111}},
		});

		await expect(run(userConfig, store, 11155111, GENESIS_A, 'staging')).rejects.toThrow(/different chainId/);
		expect(snapshot(files)).toBe(before);
	});

	it('a node reporting an in-range id the config describes (not a dev run), records for 31337: throws', async () => {
		const {store, files} = memoryStore();
		recordsFor(files, 'localhost', 31337);
		const before = snapshot(files);

		await expect(
			run(config({chains: {[FRESH_1]: {info: chainInfo(FRESH_1, 'mine')}}}), store, FRESH_1),
		).rejects.toThrow(/different chainId/);
		expect(snapshot(files)).toBe(before);
	});

	it('a dev run with deleteDeploymentsIfDifferentGenesisHash: false: throws, nothing moved', async () => {
		const {store, files} = memoryStore();
		recordsFor(files, 'localhost', 31337);
		const before = snapshot(files);

		await expect(
			run(
				config({
					chains: {31337: {info: chainInfo(31337, 'localhost'), deleteDeploymentsIfDifferentGenesisHash: false}},
				}),
				store,
				FRESH_1,
			),
		).rejects.toThrow(/different chainId/);
		expect(snapshot(files)).toBe(before);
	});
});
