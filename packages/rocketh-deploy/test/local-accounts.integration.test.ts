import {inspect} from 'node:util';
import {afterEach, beforeEach, describe, it, expect, vi, type MockInstance} from 'vitest';
import {createMapDeploymentStore, createMockArtifact, createTestEnvironment} from '@rocketh/test-utils';
import type {ChainUserConfig, UserConfig} from '@rocketh/core/types';
import {recoverTransactionAddress} from 'viem';
import {mnemonicToAccount} from 'viem/accounts';
import {deploy} from '../src/index.js';

/**
 * LOCAL ACCOUNTS: an environment can declare the accounts rocketh signs with, as a mnemonic or a list
 * of private keys (`localAccounts`). An index in a named account (`deployer: 0`) is then one of them,
 * on any chain, whatever the node holds. With nothing declared it is the node's own account.
 *
 * The mnemonic is the public test one anvil and Hardhat start with, so index 0 is `0xf39f...2266`.
 */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const LOCAL_2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const KEY_1 = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const KEY_2 = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';

/** Accounts only the NODE holds: anvil's 8 and 9, in the casing a node answers with. */
const NODE_0 = '0x23618e81e3f5cdf7f54c3d65f7fbc0abf5b21e8f';
const NODE_1 = '0xa0ee7a142d267c1f36714e4a8f75612f20a79720';

const SEPOLIA = 11155111;

type LocalAccounts = ChainUserConfig['localAccounts'];
type Options = NonNullable<Parameters<typeof createTestEnvironment>[0]>;

/** A run on `sepolia`, whose endpoint holds no keys unless told otherwise. */
function onSepolia(localAccounts: LocalAccounts, options: Options = {}) {
	return createTestEnvironment({
		accounts: {deployer: 0},
		chainId: SEPOLIA,
		environmentName: 'sepolia',
		config: {environments: {sepolia: {chain: SEPOLIA, overrides: {localAccounts}}}},
		...options,
	});
}

async function refusal(run: Promise<unknown>): Promise<Error & {data: any}> {
	const error = await run.then(
		() => undefined,
		(err) => err,
	);
	expect(error).toMatchObject({name: 'UnresolvableAccountsError'});
	return error;
}

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
	warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe('an environment that declares its local accounts', () => {
	it('deploys from a mnemonic on a node that holds no keys', async () => {
		/**
		 * Example: `deployer: 0` on a public endpoint, the line that works on a dev node. rocketh signs,
		 * so the transaction leaves raw, and it is captured as locally signed.
		 */
		const {env, provider} = await onSepolia({mnemonic: TEST_MNEMONIC});

		await deploy(env)('Registry', {account: 'deployer', artifact: createMockArtifact('Registry'), args: [1n]});

		expect(env.namedAccounts.deployer).toBe(LOCAL_0);
		expect(env.namedSigners.deployer.type).toBe('signerOnly');
		expect(env.addressSignability[LOCAL_0.toLowerCase() as `0x${string}`]).toBe('local');
		expect(env.capturedTransactions).toMatchObject([
			{type: 'intent', from: LOCAL_0.toLowerCase(), signability: 'local'},
		]);

		const requests = provider.getRequests();
		expect(requests.some(({method}) => method === 'eth_sendTransaction')).toBe(false);
		const raw = requests.find(({method}) => method === 'eth_sendRawTransaction')?.params?.[0];
		expect(await recoverTransactionAddress({serializedTransaction: raw as never})).toBe(LOCAL_0);
	});

	it('deploys from a list of private keys', async () => {
		const {env} = await onSepolia([KEY_1, KEY_2], {accounts: {deployer: 0, admin: 1}});
		expect(env.namedAccounts).toEqual({deployer: LOCAL_1, admin: LOCAL_2});
	});

	it('takes a key without its 0x, or with blanks around it', async () => {
		/** Example: `localAccounts: [process.env.DEPLOYER_KEY]`, with the key as a wallet exports it. */
		const {env} = await onSepolia([KEY_1.slice(2), ` ${KEY_2.slice(2).toUpperCase()}\n`], {
			accounts: {deployer: 0, admin: 1},
		});
		expect(env.namedAccounts).toEqual({deployer: LOCAL_1, admin: LOCAL_2});
	});

	it('reads `initialIndex`, `count` and `path` as Hardhat does', async () => {
		/** Account `i` is at `<path>/<initialIndex + i>`; a trailing slash and outer blanks change nothing. */
		const {env} = await onSepolia(
			{mnemonic: ` ${TEST_MNEMONIC}\n`, initialIndex: 1, count: 2},
			{accounts: {deployer: 0, admin: 1}},
		);
		expect(env.namedAccounts).toEqual({deployer: LOCAL_1, admin: LOCAL_2});

		for (const path of [`m/44'/60'/7'/3`, `m/44'/60'/7'/3/`]) {
			const other = await onSepolia({mnemonic: TEST_MNEMONIC, path}, {accounts: {deployer: 4}});
			expect(other.env.namedAccounts.deployer).toBe(
				mnemonicToAccount(TEST_MNEMONIC, {path: `m/44'/60'/7'/3/4`}).address,
			);
		}

		// ten by default
		const last = await onSepolia({mnemonic: TEST_MNEMONIC}, {accounts: {deployer: 9}});
		expect(last.env.namedAccounts.deployer.toLowerCase()).toBe(NODE_1);
	});

	it('derives with the `passphrase`, as Hardhat does', async () => {
		/** Example: a phrase protected by a "25th word". Every passphrase is another set of accounts. */
		const withPassphrase = await onSepolia({mnemonic: TEST_MNEMONIC, passphrase: 'pp'});
		// what `cast wallet address --mnemonic-passphrase pp` gives
		expect(withPassphrase.env.namedAccounts.deployer).toBe('0x0a9B6dB5edaB8B3f19906ACf5b4433ce1eC15d2a');

		// an explicit empty one is the default: none
		const without = await onSepolia({mnemonic: TEST_MNEMONIC, passphrase: ''});
		expect(without.env.namedAccounts.deployer).toBe(LOCAL_0);
	});

	it('takes a phrase of another language as it is', async () => {
		/**
		 * Only English phrases are checked word by word. The French list shares a hundred words with the
		 * English one (`position` and `danger` here), so a phrase is taken as English when more than half of
		 * its words are.
		 */
		const french = 'aurore mensonge position nitrate casier mélange tournage serrure perplexe déplacer danger laine';
		const {env} = await onSepolia({mnemonic: french});
		expect(env.namedAccounts.deployer).toBe(mnemonicToAccount(french).address);

		// half of the words is not more than half
		const half = `${'test '.repeat(6)}${'mélange '.repeat(6)}`.trim();
		const atHalf = await onSepolia({mnemonic: half});
		expect(atHalf.env.namedAccounts.deployer).toBe(mnemonicToAccount(half).address);
	});

	it('leaves every other kind of definition as it is', async () => {
		/**
		 * Example: a Safe by address and an operator by key, next to an index. `owner` is the
		 * deployer's own address written out: rocketh still signs for it.
		 */
		const safe = '0x1111111111111111111111111111111111111111';
		const {env} = await onSepolia(
			{mnemonic: TEST_MNEMONIC},
			{
				accounts: {
					deployer: 0,
					safe: {default: 1, sepolia: safe},
					operator: KEY_2,
					treasury: 'deployer',
					absent: {default: 1, sepolia: null},
					owner: LOCAL_0,
				},
			},
		);
		expect(env.namedAccounts).toEqual({
			deployer: LOCAL_0,
			safe,
			operator: LOCAL_2,
			treasury: LOCAL_0,
			owner: LOCAL_0,
		});
		expect(env.addressSignability[safe]).toBe('unsignable');
		expect(env.addressSignability[LOCAL_0.toLowerCase() as `0x${string}`]).toBe('local');
	});

	it("means the node's account when nothing is declared", async () => {
		const {env} = await createTestEnvironment({accounts: {deployer: 0}, nodeAccounts: [NODE_0]});
		expect(env.namedAccounts.deployer).toBe(NODE_0);
		expect(env.namedSigners.deployer.type).toBe('remote');
	});
});

describe('where `localAccounts` is read from', () => {
	const onNode = {nodeAccounts: [NODE_0, NODE_1] as `0x${string}`[]};
	const CHAIN: LocalAccounts = [KEY_1];
	const OVERRIDES: LocalAccounts = [KEY_2];
	const FORK: LocalAccounts = {mnemonic: TEST_MNEMONIC};

	/** The deployer of a run on mainnet, or on a fork of it, with each layer setting what is given. */
	async function deployer(
		layers: {chain?: LocalAccounts; overrides?: LocalAccounts; whenForked?: LocalAccounts},
		run: {fork?: boolean; nodeChainId?: number; localhost?: LocalAccounts} = {},
	): Promise<string> {
		const environments: UserConfig['environments'] = {
			mainnet: {
				chain: 1,
				...('overrides' in layers && {overrides: {localAccounts: layers.overrides}}),
				...('whenForked' in layers && {whenForked: {localAccounts: layers.whenForked}}),
			},
		};
		const {env} = await createTestEnvironment({
			accounts: {deployer: 0},
			...onNode,
			chainId: run.nodeChainId ?? 1,
			environmentName: 'mainnet',
			config: {
				environments,
				chains: {
					1: 'chain' in layers ? {localAccounts: layers.chain} : {},
					31337: 'localhost' in run ? {localAccounts: run.localhost} : {},
				},
			},
			executionParams: run.fork ? {environment: {fork: 'mainnet'}} : {},
		});
		return env.namedAccounts.deployer;
	}

	it('takes the most specific layer whole: the chain, then `overrides`, then `whenForked` on a fork', async () => {
		expect(await deployer({chain: CHAIN})).toBe(LOCAL_1);
		expect(await deployer({chain: CHAIN, overrides: OVERRIDES})).toBe(LOCAL_2);
		expect(await deployer({chain: CHAIN, overrides: OVERRIDES, whenForked: FORK}, {fork: true})).toBe(LOCAL_0);
		// and `whenForked` says nothing about a run that is not a fork
		expect(await deployer({chain: CHAIN, overrides: OVERRIDES, whenForked: FORK})).toBe(LOCAL_2);
	});

	it('undoes a broader layer with `null`, at any layer', async () => {
		expect(await deployer({chain: null})).toBe(NODE_0);
		expect(await deployer({chain: CHAIN, overrides: null})).toBe(NODE_0);
		expect(await deployer({chain: CHAIN, overrides: null, whenForked: FORK}, {fork: true})).toBe(LOCAL_0);
	});

	it('leaves a broader layer in place on an explicit `undefined`', async () => {
		expect(await deployer({chain: CHAIN, overrides: undefined})).toBe(LOCAL_1);
		expect(await deployer({chain: CHAIN, overrides: OVERRIDES, whenForked: undefined}, {fork: true})).toBe(LOCAL_2);
		expect(await deployer({chain: undefined})).toBe(NODE_0);
	});

	it.each([1, 31337])('is inherited by a fork whose node reports %i', async (nodeChainId) => {
		/**
		 * A rehearsal deploys from the accounts of the real run. A Hardhat fork reports 31337, and the
		 * accounts of the user's own dev node (`chains[31337]`) have no say in it.
		 */
		const fork = {fork: true, nodeChainId, localhost: OVERRIDES};
		expect(await deployer({chain: CHAIN}, fork)).toBe(LOCAL_1);
		expect(await deployer({overrides: FORK}, fork)).toBe(LOCAL_0);
	});

	it.each([1, 31337])(
		'is opted out of by `whenForked: {localAccounts: null}` (node reporting %i)',
		async (nodeChainId) => {
			/** To rehearse without the production secret, on the node's own accounts. */
			const fork = {fork: true, nodeChainId};
			expect(await deployer({chain: CHAIN, whenForked: null}, fork)).toBe(NODE_0);
			expect(await deployer({overrides: {mnemonic: undefined}, whenForked: null}, fork)).toBe(NODE_0);
		},
	);

	it('is read from the dev configuration on a dev run, whatever id the node started with', async () => {
		const {env} = await createTestEnvironment({
			accounts: {deployer: 0},
			chainId: 313370000000001,
			describedChainId: 31337,
			environmentName: 'localhost',
			config: {environments: {localhost: {chain: 31337}}, chains: {31337: {localAccounts: CHAIN}}},
		});
		expect(env.namedAccounts.deployer).toBe(LOCAL_1);
	});
});

describe('local accounts that cannot be used', () => {
	it('reports an unset mnemonic for every account that needs it, never falling back to the node', async () => {
		/** Example: `mnemonic: process.env.MNEMONIC_SEPOLIA`, not set in this shell. */
		const error = await refusal(
			onSepolia(
				{mnemonic: undefined},
				{
					accounts: {deployer: 0, admin: 1, safe: `0x${'1'.repeat(40)}`},
					nodeAccounts: [NODE_0, NODE_1] as `0x${string}`[],
				},
			),
		);

		expect(error.message).toBe(
			[
				`cannot resolve 2 named accounts ("deployer", "admin") for environment "sepolia" (chain ${SEPOLIA}):`,
				'  - "deployer" is configured as index 0, one of the local accounts declared in `environments.sepolia.overrides.localAccounts`, but its `mnemonic` is unset or empty.',
				'  - "admin" is configured as index 1, one of the local accounts declared in `environments.sepolia.overrides.localAccounts`, but its `mnemonic` is unset or empty.',
				'An account given by index in "sepolia" is one of the local accounts it declares. To fix it, set the environment variable it is read from (its value is not shown). To use the node\'s own accounts instead, set `localAccounts: null` in `environments.sepolia.overrides` (or in its `whenForked`, for fork runs only).',
			].join('\n'),
		);
		expect(error.data.accounts).toEqual([
			{name: 'deployer', reason: 'empty-local-account-secret', definition: 'index 0', index: 0},
			{name: 'admin', reason: 'empty-local-account-secret', definition: 'index 1', index: 1},
		]);
	});

	it.each<[string, LocalAccounts, string]>([
		['an empty mnemonic', {mnemonic: ' '}, 'its `mnemonic` is unset or empty'],
		['an unset variable in a template string', {mnemonic: `${undefined}`}, 'its `mnemonic` is unset or empty'],
		['an unset key, even one no account uses', [KEY_1, undefined], 'its key 1 is unset or empty'],
		['an empty key', ['', KEY_1], 'its key 0 is unset or empty'],
		[
			'a passphrase that is there but unset',
			{mnemonic: TEST_MNEMONIC, passphrase: undefined},
			"its `passphrase` is unset or empty (for a mnemonic without one, leave it out or give '')",
		],
		[
			'a passphrase made of an unset variable',
			{mnemonic: TEST_MNEMONIC, passphrase: `${undefined}`},
			"its `passphrase` is unset or empty (for a mnemonic without one, leave it out or give '')",
		],
		[
			'an unset mnemonic next to an unset passphrase',
			{mnemonic: undefined, passphrase: undefined},
			"its `mnemonic` is unset or empty; its `passphrase` is unset or empty (for a mnemonic without one, leave it out or give '')",
		],
	])('reports %s', async (_what, localAccounts, problem) => {
		const error = await refusal(onSepolia(localAccounts));
		expect(error.data.accounts).toMatchObject([{name: 'deployer', reason: 'empty-local-account-secret'}]);
		expect(error.data.localAccounts).toEqual({
			declaredIn: 'environments.sepolia.overrides.localAccounts',
			problem,
		});
	});

	it.each<[string, unknown, RegExp]>([
		['a phrase that is too short', {mnemonic: 'secretword otherword'}, /12, 15, 18, 21 or 24 words/],
		[
			'a key with something else around it',
			[`secretword${KEY_1.slice(2)}`],
			/its key 0 is unusable: Private key must be 64 hex digits, with or without a 0x before them \(got a value of 74 characters; it is not shown\)/,
		],
		['a key with a blank inside', [`0x ${KEY_1.slice(2)}`], /its key 0 is unusable: .* 64 hex digits/],
		['a key with 0x twice', [`0x${KEY_1}`], /its key 0 is unusable: .* 64 hex digits/],
		['a key that is too short', [KEY_1, KEY_2.slice(0, 40)], /its key 1 is unusable: .* 64 hex digits/],
		['a key out of range', [`0x${'f'.repeat(64)}`], /not a valid secp256k1 key/],
		[
			'a phrase given as the path',
			{mnemonic: TEST_MNEMONIC, path: 'secretword otherword'},
			/`path` is not a derivation/,
		],
		['a path index out of range', {mnemonic: TEST_MNEMONIC, path: 'm/2147483648'}, /`path` is not a derivation/],
		['a negative index', {mnemonic: TEST_MNEMONIC, initialIndex: -1}, /non-negative integers/],
		['a count that is not whole', {mnemonic: TEST_MNEMONIC, count: 1.5}, /non-negative integers/],
		['the phrase itself', 'secretword otherword', /neither `\{mnemonic\}` nor a list/],
		['a number for a phrase', {mnemonic: 12345678}, /`mnemonic` is not a string/],
		[
			'a number for a passphrase',
			{mnemonic: TEST_MNEMONIC, passphrase: 12345678},
			/`passphrase` is not a string or a configuration variable/,
		],
		[
			'an option it does not know',
			{mnemonic: TEST_MNEMONIC, passPhrase: 'secretword', accountsBalance: undefined},
			/unknown options `passPhrase`, `accountsBalance` \(the options are `mnemonic`, `passphrase`, `count`, `path`, `initialIndex`\)/,
		],
		[
			'an option whose name may be a secret',
			{mnemonic: TEST_MNEMONIC, 'secretword otherword': 1, [KEY_1]: 1},
			/it has 2 unknown options whose name is not shown \(/,
		],
		[
			'one word that is not English in an English phrase',
			{mnemonic: `${'test '.repeat(11)}secretword`},
			/the word at position 12 of its `mnemonic` is not in the English BIP-39 list/,
		],
		[
			'several of them, and a capital',
			{mnemonic: `Test secretword ${'test '.repeat(8)}otherword junk`},
			/the words at positions 1, 2, 11 of its `mnemonic` are not in the English BIP-39 list/,
		],
		[
			'as many words that are not English as leave just more than half',
			{mnemonic: `${'test '.repeat(7)}${'secretword '.repeat(5)}`},
			/the words at positions 8, 9, 10, 11, 12 of/,
		],
		[
			'an English phrase in capitals',
			{mnemonic: TEST_MNEMONIC.toUpperCase()},
			/positions 1, 2, 3, .* must be lower case/,
		],
		[
			'an English phrase whose checksum is wrong',
			{mnemonic: 'test '.repeat(12)},
			/its `mnemonic` fails the BIP-39 checksum: a word is wrong, or the words are in another order/,
		],
		// derived as if they were spaces (BIP-39 normalises the phrase), so checked as if they were too
		['one with no-break spaces', {mnemonic: 'test\u00a0'.repeat(12)}, /fails the BIP-39 checksum/],
		['a wrong checksum in 24 words', {mnemonic: 'test '.repeat(24)}, /fails the BIP-39 checksum/],
	])('reports %s without printing any of it', async (_what, localAccounts, problem) => {
		const error = await refusal(onSepolia(localAccounts as LocalAccounts));

		expect(error.data.accounts).toMatchObject([{name: 'deployer', reason: 'invalid-local-accounts'}]);
		expect(error.message).toMatch(problem);
		expect(error.message).toContain('"sepolia"');
		expect(error.message).toContain('`environments.sepolia.overrides.localAccounts`');
		// neither the message, its data, nor a cause a caller would log
		const everything = inspect(error, {depth: 10, showHidden: true});
		expect(everything).not.toMatch(/secretword|otherword|test test|12345678|[0-9a-fA-F]{16}/i);
	});

	it('reports an index beyond the declared accounts, next to the other failures', async () => {
		const error = await refusal(
			onSepolia([KEY_1, KEY_2], {
				accounts: {deployer: 0, admin: 2, keeper: 'nobody'},
				nodeAccounts: [NODE_0, NODE_1, LOCAL_0],
			}),
		);
		expect(error.data.accounts).toMatchObject([
			{name: 'admin', reason: 'index-beyond-local-accounts', index: 2},
			{name: 'keeper', reason: 'unknown-reference'},
		]);
		expect(error.message).toContain(
			'"admin" is configured as index 2, but `environments.sepolia.overrides.localAccounts` declares 2 accounts (indexes 0 to 1).',
		);

		const beyondCount = await refusal(onSepolia({mnemonic: TEST_MNEMONIC}, {accounts: {deployer: 10}}));
		expect(beyondCount.message).toContain('declares 10 accounts (indexes 0 to 9)');
		const emptyList = await refusal(onSepolia([]));
		expect(emptyList.message).toContain('declares 0 accounts.');
	});

	it('names the layer the declaration came from, and one where `null` undoes it', async () => {
		const refusedWith = (config: Partial<UserConfig>, executionParams = {}) =>
			refusal(onSepolia(undefined, {config, executionParams}));
		const bad = {localAccounts: {mnemonic: undefined}};
		const fork = {environment: {fork: 'sepolia'}};
		const inOverrides =
			'set `localAccounts: null` in `environments.sepolia.overrides` (or in its `whenForked`, for fork runs only).';

		const chain = await refusedWith({chains: {[SEPOLIA]: bad}});
		expect(chain.data.localAccounts.declaredIn).toBe('chains[11155111].localAccounts');
		expect(chain.message).toContain(inOverrides);

		// a fork that inherits the declaration can still be told about both
		const inherited = await refusedWith({environments: {sepolia: {chain: SEPOLIA, overrides: bad}}}, fork);
		expect(inherited.data.localAccounts.declaredIn).toBe('environments.sepolia.overrides.localAccounts');
		expect(inherited.message).toContain(inOverrides);

		// `overrides` is broader than `whenForked`: `null` there would not help the fork, and would turn off
		//  the accounts of the live run
		const forked = await refusedWith(
			{environments: {sepolia: {chain: SEPOLIA, overrides: {localAccounts: [KEY_1]}, whenForked: bad}}},
			fork,
		);
		expect(forked.data.localAccounts.declaredIn).toBe('environments.sepolia.whenForked.localAccounts');
		expect(forked.message).toContain('set `localAccounts: null` in `environments.sepolia.whenForked`.');
		expect(forked.message).not.toContain('overrides');
	});

	it('asks nothing of a declaration no account needs', async () => {
		const {env} = await onSepolia({mnemonic: undefined}, {accounts: {deployer: KEY_1}, nodeAccounts: [NODE_0]});
		expect(env.namedAccounts.deployer).toBe(LOCAL_1);
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('the notice when the node holds other accounts', () => {
	it('is printed once, saying which accounts an index means', async () => {
		await onSepolia({mnemonic: TEST_MNEMONIC}, {accounts: {deployer: 0, admin: 1}, nodeAccounts: [NODE_0, NODE_1]});

		expect(warn.mock.calls).toEqual([
			[
				"Environment 'sepolia': an account given by index is one of the local accounts declared in " +
					"environments.sepolia.overrides.localAccounts, not one of the node's own accounts, which differ " +
					`(index 0 is ${LOCAL_0}, not ${NODE_0}).`,
			],
		]);
	});

	it("names the accounts the caller's provider lists as the caller does", async () => {
		/** Under Hardhat they are not the node's: they are those the Hardhat network configures. */
		await onSepolia(
			{mnemonic: TEST_MNEMONIC},
			{nodeAccounts: [NODE_0], executionParams: {nodeAccountsName: 'the accounts of the hardhat network "sepolia"'}},
		);
		expect(warn.mock.calls.flat().join()).toContain(
			`not one of the accounts of the hardhat network "sepolia", which differ (index 0 is ${LOCAL_0}, not ${NODE_0}).`,
		);
	});

	it('is not printed when the node lists none, or the same ones', async () => {
		/** Same mnemonic, another number of accounts: no index means two things. */
		await onSepolia({mnemonic: TEST_MNEMONIC});
		await onSepolia({mnemonic: TEST_MNEMONIC}, {nodeAccounts: [LOCAL_0, LOCAL_1.toLowerCase() as `0x${string}`]});
		await onSepolia([KEY_1], {nodeAccounts: [LOCAL_1, LOCAL_2]});
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('the secrets of local accounts', () => {
	it.each<[string, LocalAccounts]>([
		['a mnemonic', {mnemonic: TEST_MNEMONIC, initialIndex: 1}],
		['a list of keys', [KEY_1]],
	])('of %s are readable neither from `env` nor from the records', async (_what, localAccounts) => {
		const deploymentStore = createMapDeploymentStore();
		const {env} = await onSepolia(localAccounts, {deploymentStore});
		await deploy(env)('Registry', {account: 'deployer', artifact: createMockArtifact('Registry'), args: [1n]});

		const files = await deploymentStore.listFiles('deployments', 'sepolia');
		expect(files).toContain('Registry.json');
		const records = await Promise.all(files.map((name) => deploymentStore.readFile('deployments', 'sepolia', name)));
		for (const text of [inspect(env, {depth: 12, showHidden: true}), ...records]) {
			expect(text).not.toContain(KEY_1.slice(2));
			expect(text).not.toContain('test test');
		}
	});
});

/** Compile-time only: `pnpm typecheck` covers the tests, so a directive that is not needed fails it. */
describe('the type of `localAccounts`', () => {
	it('accepts what the environment gives, and refuses another shape', () => {
		const accepted = {
			environments: {
				a: {chain: 1, overrides: {localAccounts: {mnemonic: process.env.MNEMONIC_A, count: 5}}},
				b: {chain: 1, overrides: {localAccounts: [process.env.KEY_B]}, whenForked: {localAccounts: null}},
			},
			chains: {
				1: {localAccounts: {mnemonic: 'a', path: `m/44'/60'/0'/0`, initialIndex: 2}},
				2: {localAccounts: undefined},
				3: {localAccounts: {mnemonic: 'a', passphrase: process.env.PASSPHRASE}},
			},
		} as const satisfies UserConfig;
		expect(accepted).toBeDefined();

		// @ts-expect-error a bare phrase is not a declaration
		const phrase = {chains: {1: {localAccounts: 'test test'}}} as const satisfies UserConfig;
		// @ts-expect-error the mnemonic cannot be left out
		const noMnemonic = {chains: {1: {localAccounts: {count: 3}}}} as const satisfies UserConfig;
		// @ts-expect-error `words` is not a key
		const unknownKey = {chains: {1: {localAccounts: {mnemonic: 'a', words: 1}}}} as const satisfies UserConfig;
		// @ts-expect-error a passphrase is a string
		const passphrase = {chains: {1: {localAccounts: {mnemonic: 'a', passphrase: 1}}}} as const satisfies UserConfig;
		// @ts-expect-error a key is a string
		const numberKey = {chains: {1: {localAccounts: [1]}}} as const satisfies UserConfig;
		// @ts-expect-error `false` is not `null`
		const notNull = {environments: {a: {whenForked: {localAccounts: false}}}} as const satisfies UserConfig;
		expect([phrase, noMnemonic, unknownKey, passphrase, numberKey, notNull]).toHaveLength(6);
	});
});
