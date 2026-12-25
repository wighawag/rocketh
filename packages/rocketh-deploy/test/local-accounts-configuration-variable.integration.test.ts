import {inspect} from 'node:util';
import {afterEach, beforeEach, describe, it, expect, vi} from 'vitest';
import {createMockArtifact, createTestEnvironment} from '@rocketh/test-utils';
import type {ChainUserConfig, ConfigurationVariable, UserConfig} from '@rocketh/core/types';
import {recoverTransactionAddress} from 'viem';
import {deploy} from '../src/index.js';

/**
 * A secret of `localAccounts` can be a CONFIGURATION VARIABLE: a name, looked up when the run needs the
 * account and not when the config module loads. Core only asks; the runtime answers, through
 * `resolveConfigurationVariable` in the run's parameters. Here a fake one plays the runtime
 * (`@rocketh/node` reads the environment variable of that name, else Hardhat's keystore).
 *
 * The mnemonic and keys are the public test ones anvil and Hardhat start with.
 */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const LOCAL_2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const KEY_1 = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const KEY_2 = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';
const NODE_0 = '0x23618e81e3f5cdf7f54c3d65f7fbc0abf5b21e8f';

const SEPOLIA = 11155111;

/**
 * What `configVariable` of `rocketh`, and Hardhat's, return: plain data. A config imports one of them;
 * they are tested in `packages/rocketh/test/config-variable.test.ts` and in hardhat-deploy.
 */
function configVariable(name: string, format?: string): ConfigurationVariable {
	return {_type: 'ConfigurationVariable', name, ...(format === undefined ? {} : {format})};
}

type LocalAccounts = ChainUserConfig['localAccounts'];
type Options = NonNullable<Parameters<typeof createTestEnvironment>[0]>;

/** A runtime that knows `values`, and remembers what it was asked. */
function runtimeWith(values: Record<string, string>) {
	const asked: string[] = [];
	return {
		asked,
		executionParams: {
			resolveConfigurationVariable: async (name: string) => {
				asked.push(name);
				return values[name];
			},
		},
	};
}

/** A run on `sepolia`, whose endpoint holds no keys. */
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

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe('a configuration variable as the secret of local accounts', () => {
	it('signs with the mnemonic the runtime reads', async () => {
		/** Example: `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}`. */
		const {executionParams} = runtimeWith({DEPLOYER_MNEMONIC: TEST_MNEMONIC});
		const {env, provider} = await onSepolia({mnemonic: configVariable('DEPLOYER_MNEMONIC')}, {executionParams});

		await deploy(env)('Registry', {account: 'deployer', artifact: createMockArtifact('Registry'), args: [1n]});

		expect(env.namedAccounts.deployer).toBe(LOCAL_0);
		const raw = provider.getRequests().find(({method}) => method === 'eth_sendRawTransaction')?.params?.[0];
		expect(await recoverTransactionAddress({serializedTransaction: raw as never})).toBe(LOCAL_0);
		expect(inspect(env, {depth: 12, showHidden: true})).not.toContain('test test');
	});

	it('derives with the passphrase the runtime reads', async () => {
		/** Example: `{mnemonic: configVariable('DEPLOYER_MNEMONIC'), passphrase: configVariable('DEPLOYER_PASSPHRASE')}`. */
		const {asked, executionParams} = runtimeWith({DEPLOYER_MNEMONIC: TEST_MNEMONIC, DEPLOYER_PASSPHRASE: 'pp'});
		const {env} = await onSepolia(
			{mnemonic: configVariable('DEPLOYER_MNEMONIC'), passphrase: configVariable('DEPLOYER_PASSPHRASE')},
			{executionParams},
		);
		expect(env.namedAccounts.deployer).toBe('0x0a9B6dB5edaB8B3f19906ACf5b4433ce1eC15d2a');
		expect(asked).toEqual(['DEPLOYER_MNEMONIC', 'DEPLOYER_PASSPHRASE']);
	});

	it('mixes with plain values in a list of keys, and applies `format`', async () => {
		/** Example: Hardhat's format for a key stored without its `0x`. Every `{variable}` is replaced, by the value as it is. */
		const {executionParams} = runtimeWith({BARE_KEY: KEY_2.slice(2), WORD: 'test', DOLLARS: '$&'});
		const {env} = await onSepolia([KEY_1, configVariable('BARE_KEY', '0x{variable}')], {
			accounts: {deployer: 0, admin: 1},
			executionParams,
		});
		expect(env.namedAccounts).toEqual({deployer: LOCAL_1, admin: LOCAL_2});

		const phrase = `${'{variable} '.repeat(11)}junk`;
		const repeated = await onSepolia({mnemonic: configVariable('WORD', phrase)}, {executionParams});
		expect(repeated.env.namedAccounts.deployer).toBe(LOCAL_0);

		const error = await refusal(onSepolia([configVariable('DOLLARS')], {executionParams}));
		expect(error.message).toContain('a value of 2 characters');
	});

	it.each([
		['without its 0x', KEY_1.slice(2)],
		['with blanks around it', ` ${KEY_1}\r\n`],
		['without its 0x and with blanks', `\t${KEY_1.slice(2)} `],
		['in capitals', KEY_1.slice(2).toUpperCase()],
		['with a capital X', KEY_1.replace('0x', '0X')],
	])('takes a key stored %s, as Hardhat does', async (_what, value) => {
		/** Example: pasted from a wallet, which exports it bare, into `keystore set` or a CI secret. */
		const {executionParams} = runtimeWith({DEPLOYER_KEY: value});
		const {env} = await onSepolia([configVariable('DEPLOYER_KEY')], {executionParams});
		expect(env.namedAccounts.deployer).toBe(LOCAL_1);
	});
});

describe('when a configuration variable is asked for', () => {
	const values = {OF_THE_CHAIN: KEY_1, OF_OVERRIDES: KEY_1, OF_THE_FORK: KEY_1, OF_MAINNET: KEY_1};
	const config: Partial<UserConfig> = {
		environments: {
			sepolia: {
				chain: SEPOLIA,
				overrides: {localAccounts: [configVariable('OF_OVERRIDES')]},
				whenForked: {localAccounts: [configVariable('OF_THE_FORK')]},
			},
			mainnet: {chain: 1, overrides: {localAccounts: [configVariable('OF_MAINNET')]}},
		},
		chains: {[SEPOLIA]: {localAccounts: [configVariable('OF_THE_CHAIN')]}},
	};

	it("is never another environment's, nor of a layer that lost", async () => {
		const live = runtimeWith(values);
		await onSepolia(undefined, {config, executionParams: live.executionParams});
		expect(live.asked).toEqual(['OF_OVERRIDES']);

		const forked = runtimeWith(values);
		await onSepolia(undefined, {
			config,
			executionParams: {...forked.executionParams, environment: {fork: 'sepolia'}},
		});
		expect(forked.asked).toEqual(['OF_THE_FORK']);
	});

	it('is never when `null` undoes the declaration, or when no account is given by index', async () => {
		const {asked, executionParams} = runtimeWith(values);
		await createTestEnvironment({
			accounts: {deployer: 0},
			nodeAccounts: [NODE_0],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
			config: {
				...config,
				environments: {sepolia: {chain: SEPOLIA, overrides: {localAccounts: null}}},
			},
			executionParams,
		});
		await onSepolia([configVariable('OF_OVERRIDES')], {accounts: {deployer: KEY_2, safe: NODE_0}, executionParams});
		// a declaration that is wrong anyway is refused before a secret is asked for
		await refusal(onSepolia({mnemonic: configVariable('OF_OVERRIDES'), path: 'x'}, {executionParams}));
		expect(asked).toEqual([]);
	});

	it('is once per variable, one at a time, however many accounts or keys use it', async () => {
		/** A runtime may ask for a password, so two questions must never be open together. */
		let open = 0;
		const asked: string[] = [];
		const resolveConfigurationVariable = async (name: string) => {
			asked.push(name);
			expect(++open).toBe(1);
			await new Promise((resolve) => setTimeout(resolve, 1));
			open--;
			return name === 'BARE' ? KEY_1.slice(2) : name === 'MISSING' ? undefined : KEY_2;
		};
		const accounts = {deployer: 0, admin: 1, keeper: 2};
		await onSepolia(
			[configVariable('BARE', '0x{variable}'), configVariable('OTHER'), configVariable('BARE', '0x{variable}')],
			{accounts, executionParams: {resolveConfigurationVariable}},
		);
		expect(asked).toEqual(['BARE', 'OTHER']);

		asked.length = 0;
		await refusal(
			onSepolia({mnemonic: configVariable('MISSING')}, {accounts, executionParams: {resolveConfigurationVariable}}),
		);
		expect(asked).toEqual(['MISSING']);
	});
});

describe('a configuration variable that gives no usable secret', () => {
	it('is reported by name when the runtime does not find it', async () => {
		const {executionParams} = runtimeWith({});
		const error = await refusal(
			onSepolia({mnemonic: configVariable('DEPLOYER_MNEMONIC')}, {accounts: {deployer: 0, admin: 1}, executionParams}),
		);

		expect(error.message).toBe(
			[
				`cannot resolve 2 named accounts ("deployer", "admin") for environment "sepolia" (chain ${SEPOLIA}):`,
				'  - "deployer" is configured as index 0, one of the local accounts declared in `environments.sepolia.overrides.localAccounts`, but its `mnemonic` is the configuration variable "DEPLOYER_MNEMONIC", which was not found.',
				'  - "admin" is configured as index 1, one of the local accounts declared in `environments.sepolia.overrides.localAccounts`, but its `mnemonic` is the configuration variable "DEPLOYER_MNEMONIC", which was not found.',
				'An account given by index in "sepolia" is one of the local accounts it declares. To fix it, set the configuration variable where this run looks it up (for the `rocketh` command, an environment variable of that name or, except on CI, Hardhat\'s keystore, which `rocketh keystore set <name>` fills). To use the node\'s own accounts instead, set `localAccounts: null` in `environments.sepolia.overrides` (or in its `whenForked`, for fork runs only).',
			].join('\n'),
		);
		expect(error.data.accounts).toMatchObject([
			{name: 'deployer', reason: 'configuration-variable-not-found', index: 0},
			{name: 'admin', reason: 'configuration-variable-not-found', index: 1},
		]);
	});

	it('is reported by name when the runtime reads none, as a browser does', async () => {
		const error = await refusal(onSepolia([KEY_1, configVariable('DEPLOYER_KEY')]));

		expect(error.data.accounts).toMatchObject([{name: 'deployer', reason: 'configuration-variable-unreadable'}]);
		expect(error.data.localAccounts).toEqual({
			declaredIn: 'environments.sepolia.overrides.localAccounts',
			problem:
				'its key 1 is the configuration variable "DEPLOYER_KEY", and this run has no way to read one ' +
				'(no `resolveConfigurationVariable` in its parameters)',
		});
	});

	it('is reported with the reason when the runtime fails to read it', async () => {
		/** A store that refuses a password, say. Its message is shown, less anything key-like. */
		const error = await refusal(
			onSepolia([configVariable('DEPLOYER_KEY')], {
				executionParams: {
					resolveConfigurationVariable: async () => {
						throw new Error(`invalid password (${KEY_1}) for https://user:hunter2@vault.example/secret`);
					},
				},
			}),
		);
		expect(error.data.accounts).toMatchObject([{reason: 'configuration-variable-unreadable'}]);
		expect(error.message).toContain(
			'To fix it, make the configuration variable readable to this run (if a password was wrong or missing, run ' +
				'again and give the right one).',
		);
		expect(error.message).toContain(
			'its key 0 is the configuration variable "DEPLOYER_KEY", which could not be read: invalid password (<redacted>)',
		);
		expect(inspect(error, {depth: 10, showHidden: true})).not.toMatch(/hunter2|[0-9a-fA-F]{16}/);
	});

	it.each<[string, string, LocalAccounts, string, RegExp]>([
		[
			'an empty value',
			' ',
			{mnemonic: configVariable('SECRET')},
			'empty-local-account-secret',
			/its `mnemonic` \(the configuration variable "SECRET"\) is empty/,
		],
		[
			'an empty value, whatever the format adds',
			'',
			[configVariable('SECRET', '0x{variable}')],
			'empty-local-account-secret',
			/its key 0 \(the configuration variable "SECRET"\) is empty/,
		],
		[
			'a bad phrase',
			'secretword otherword',
			{mnemonic: configVariable('SECRET')},
			'invalid-local-accounts',
			/its `mnemonic` \(the configuration variable "SECRET"\) is not a phrase of 12/,
		],
		[
			'an empty passphrase, which would be another address',
			'',
			{mnemonic: TEST_MNEMONIC, passphrase: configVariable('SECRET')},
			'empty-local-account-secret',
			/its `passphrase` \(the configuration variable "SECRET"\) is empty/,
		],
		[
			'a phrase with a wrong word',
			`${'test '.repeat(11)}secretword`,
			{mnemonic: configVariable('SECRET')},
			'invalid-local-accounts',
			/the word at position 12 of its `mnemonic` \(the configuration variable "SECRET"\) is not in the English/,
		],
		[
			'a phrase with a wrong checksum',
			'test '.repeat(12),
			{mnemonic: configVariable('SECRET')},
			'invalid-local-accounts',
			/its `mnemonic` \(the configuration variable "SECRET"\) fails the BIP-39 checksum/,
		],
		[
			'a bad key',
			'secretword',
			[configVariable('SECRET')],
			'invalid-local-accounts',
			/its key 0 \(the configuration variable "SECRET"\) is unusable: Private key must be 64 hex digits/,
		],
	])('is reported by name for %s, which is not printed', async (_what, value, localAccounts, reason, problem) => {
		const {executionParams} = runtimeWith({SECRET: value});
		const error = await refusal(onSepolia(localAccounts, {executionParams}));
		expect(error.data.accounts).toMatchObject([{name: 'deployer', reason}]);
		expect(error.message).toMatch(problem);
		expect(inspect(error, {depth: 10, showHidden: true})).not.toMatch(/secretword|otherword|test test/);
	});

	/**
	 * Example: `.env.local` holds `MNEMONIC_sepolia=SECRET`. hardhat-deploy's network helpers read that as
	 * "look up SECRET_MNEMONIC_sepolia", so it worked until the network declared `localAccounts`, for which
	 * a variable that is not set is already looked up in the keystore. The run says how to move.
	 */
	it.each<[string, LocalAccounts, string, string]>([
		[
			'SECRET',
			{mnemonic: configVariable('MNEMONIC_sepolia')},
			'MNEMONIC_sepolia',
			'its `mnemonic` (the configuration variable "MNEMONIC_sepolia") is the word SECRET, with which only ' +
				"hardhat-deploy's network helpers point to the variable SECRET_MNEMONIC_sepolia. Name that variable here, " +
				"with configVariable('SECRET_MNEMONIC_sepolia'), or stop setting MNEMONIC_sepolia and store its value " +
				'under that name (`npx hardhat keystore rename SECRET_MNEMONIC_sepolia MNEMONIC_sepolia`)',
		],
		[
			'SECRET:testnet',
			{mnemonic: configVariable('MNEMONIC_sepolia')},
			'MNEMONIC_sepolia',
			"Name that variable here, with configVariable('SECRET_MNEMONIC_testnet')",
		],
		['SECRET', [configVariable('DEPLOYER_KEY')], 'DEPLOYER_KEY', "with configVariable('SECRET_DEPLOYER_KEY')"],
	])("says how to move from hardhat-deploy's %s", async (value, localAccounts, name, problem) => {
		const {executionParams} = runtimeWith({[name]: value});
		const error = await refusal(onSepolia(localAccounts, {executionParams}));

		expect(error.data.accounts).toMatchObject([{name: 'deployer', reason: 'invalid-local-accounts'}]);
		expect(error.message).toContain(problem);
	});

	it('takes the word SECRET as a passphrase, and does not print what follows SECRET: when it is no name', async () => {
		const {env} = await onSepolia(
			{mnemonic: TEST_MNEMONIC, passphrase: configVariable('PASSPHRASE')},
			runtimeWith({PASSPHRASE: 'SECRET'}),
		);
		expect(env.namedAccounts.deployer).not.toBe(LOCAL_0);

		for (const notAName of ['hunter2 and more', KEY_1.slice(2)]) {
			const {executionParams} = runtimeWith({DEPLOYER_KEY: `SECRET:${notAName}`});
			const error = await refusal(onSepolia([configVariable('DEPLOYER_KEY')], {executionParams}));
			expect(inspect(error, {depth: 10})).not.toContain(notAName);
		}
	});

	it('is reported for a passphrase the runtime does not find, never taken as none', async () => {
		const {executionParams} = runtimeWith({DEPLOYER_MNEMONIC: TEST_MNEMONIC});
		const error = await refusal(
			onSepolia(
				{mnemonic: configVariable('DEPLOYER_MNEMONIC'), passphrase: configVariable('DEPLOYER_PASSPHRASE')},
				{executionParams},
			),
		);
		expect(error.data.accounts).toMatchObject([{name: 'deployer', reason: 'configuration-variable-not-found'}]);
		expect(error.data.localAccounts.problem).toBe(
			'its `passphrase` is the configuration variable "DEPLOYER_PASSPHRASE", which was not found',
		);
	});

	it('refuses a `format` that leaves the variable out, without asking for it or printing it', async () => {
		const {asked, executionParams} = runtimeWith({SECRET: KEY_1});
		const error = await refusal(onSepolia([configVariable('SECRET', 'secretword')], {executionParams}));
		expect(error.data.accounts).toMatchObject([{reason: 'invalid-local-accounts'}]);
		expect(error.message).toContain('"SECRET", whose `format` does not contain {variable}');
		expect(error.message).not.toContain('secretword');
		expect(asked).toEqual([]);
	});

	it('is reported without the rest of a URL that has a key in it', async () => {
		const error = await refusal(
			onSepolia([configVariable('DEPLOYER_KEY')], {
				executionParams: {
					resolveConfigurationVariable: async () => {
						throw new Error(`no answer from https://user:${KEY_1}@vault.example/private?token=hunter2 today`);
					},
				},
			}),
		);
		expect(error.message).toContain(
			'could not be read: no answer from https://<redacted>@vault.example/<redacted>?<redacted> today',
		);
		expect(inspect(error, {depth: 10, showHidden: true})).not.toMatch(/hunter2|private\?|[0-9a-fA-F]{16}/);
	});

	it.each([
		['a key', KEY_1],
		['a key without its 0x', KEY_1.slice(2)],
		['a key without its 0x, starting with a letter', `a${KEY_1.slice(3)}`],
		['a phrase', 'secretword otherword'],
	])('refuses %s given in place of the name, without asking for it or printing it', async (_what, name) => {
		/** A runtime quotes the name it failed on, and cannot know that this one is the secret. */
		const asked: string[] = [];
		const executionParams = {
			resolveConfigurationVariable: async (name: string) => {
				asked.push(name);
				throw new Error(`no secret named "${name}"`);
			},
		};
		for (const localAccounts of [[configVariable(name)], {mnemonic: configVariable(name)}]) {
			const error = await refusal(onSepolia(localAccounts, {executionParams}));
			expect(error.data.accounts).toMatchObject([{name: 'deployer', reason: 'invalid-local-accounts'}]);
			expect(error.message).toContain(
				'is a configuration variable whose name is not shown (it may be the secret itself): a name is at most 64 ' +
					'letters, digits, `_`, `.` or `-`, and starts with a letter or `_`',
			);
			expect(inspect(error, {depth: 10, showHidden: true})).not.toMatch(/secretword|otherword|[0-9a-fA-F]{16}/);
		}
		expect(asked).toEqual([]);
	});

	it('reports every unusable key of a list together', async () => {
		const {executionParams} = runtimeWith({SET: KEY_1});
		const error = await refusal(
			onSepolia([configVariable('A'), undefined, configVariable('SET'), configVariable('B')], {executionParams}),
		);
		expect(error.data.localAccounts.problem).toBe(
			'its key 1 is unset or empty; its key 0 is the configuration variable "A", which was not found; ' +
				'its key 3 is the configuration variable "B", which was not found',
		);
	});
});

/**
 * `accounts: {deployer: configVariable('DEPLOYER_KEY')}` type-checks, since the object could be a
 * per-network map. It is an easy mistake: Hardhat's network `accounts` takes one.
 */
describe('a configuration variable given as a named account', () => {
	it('is reported as one, with `localAccounts` as the fix, and is not looked up', async () => {
		const {asked, executionParams} = runtimeWith({DEPLOYER_KEY: KEY_1, ADMIN_KEY: KEY_2});
		const error = await refusal(
			onSepolia(undefined, {
				accounts: {
					deployer: configVariable('DEPLOYER_KEY'),
					admin: {default: 1, sepolia: configVariable('ADMIN_KEY', '0x{variable}')},
				} as never,
				executionParams,
			}),
		);
		expect(error.message).toBe(
			[
				`cannot resolve 2 named accounts ("deployer", "admin") for environment "sepolia" (chain ${SEPOLIA}):`,
				'  - "deployer" is configured as the configuration variable "DEPLOYER_KEY", which only `localAccounts` takes.',
				'  - "admin" is configured as the configuration variable "ADMIN_KEY", which only `localAccounts` takes.',
				'A configuration variable is the secret of local accounts, and a named account is one of them by its index. To fix it, in `environments.sepolia`:',
				"    overrides: {localAccounts: [configVariable('<name>')]},",
				"(`{mnemonic: configVariable('<name>')}` for a mnemonic). Then, in `accounts`, give each of these accounts the index of its own, such as `deployer: 0`.",
			].join('\n'),
		);
		expect(error.data.accounts).toEqual([
			{
				name: 'deployer',
				reason: 'configuration-variable-as-account',
				definition: 'the configuration variable "DEPLOYER_KEY"',
			},
			{
				name: 'admin',
				reason: 'configuration-variable-as-account',
				definition: 'the configuration variable "ADMIN_KEY"',
			},
		]);
		expect(asked).toEqual([]);
	});

	it('does not print a name that may be the secret itself', async () => {
		const accounts = {deployer: configVariable(`a${KEY_1.slice(3)}`)} as never;
		const error = await refusal(onSepolia(undefined, {accounts}));
		expect(error.message).toContain('"deployer" is configured as a configuration variable whose name is not shown,');
		expect(inspect(error, {depth: 10, showHidden: true})).not.toMatch(/[0-9a-fA-F]{16}/);
	});

	it('changes nothing for a run on another network of the map', async () => {
		const {env} = await onSepolia(undefined, {
			accounts: {deployer: {sepolia: KEY_1, mainnet: configVariable('MAINNET_KEY')}} as never,
		});
		expect(env.namedAccounts.deployer).toBe(LOCAL_1);
	});
});

/** Compile-time only: `pnpm typecheck` covers the tests, so a directive that is not needed fails it. */
describe('the type of a configuration variable', () => {
	it('is accepted as a mnemonic, as a key and as an endpoint, and nowhere else', () => {
		const accepted = {
			chains: {
				1: {localAccounts: {mnemonic: configVariable('A'), passphrase: configVariable('P'), count: 2}},
				2: {localAccounts: [configVariable('B', '0x{variable}'), process.env.KEY], rpcUrl: configVariable('U')},
			},
			environments: {a: {overrides: {rpcUrl: configVariable('U')}, whenForked: {rpcUrl: configVariable('U')}}},
		} as const satisfies UserConfig;
		// @ts-expect-error it is a secret, not a whole declaration
		const whole = {chains: {1: {localAccounts: configVariable('A')}}} as const satisfies UserConfig;
		// @ts-expect-error another `_type`
		const other = {chains: {1: {localAccounts: [{_type: 'Other', name: 'A'}]}}} as const satisfies UserConfig;
		expect([accepted, whole, other]).toHaveLength(3);
	});
});
