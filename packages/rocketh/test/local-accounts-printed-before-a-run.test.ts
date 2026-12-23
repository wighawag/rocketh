/**
 * The addresses of the local accounts, printed before a run asks or sends anything.
 *
 * A wrong mnemonic that is still valid (1 in 16 wrong phrases of 12 words passes the BIP-39 checksum)
 * gives other accounts and no error. The addresses are what shows it, so a run prints each named
 * account that is a local account once: before its first question, or before the first script on a run
 * that asks nothing. A dev chain prints none, nor does a run that has no such account.
 *
 * Every case goes through the executor's real gate, which `@rocketh/test-utils` cannot reach.
 */

import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {
	ChainUserConfig,
	DeploymentStore,
	ExecutionParams,
	PromptExecutor,
	UnresolvedUnknownNamedAccounts,
	UserConfig,
} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {
	createExecutor,
	getChainIdForEnvironment,
	resolveConfig,
	resolveExecutionParams,
} from '../src/executor/index.js';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const KEY_2 = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';
const NODE_0 = '0x23618e81e3f5cdf7f54c3d65f7fbc0abf5b21e8f';
const SEPOLIA = 11155111;

const PRINTED = `Local accounts of 'sepolia', which rocketh signs with:\n  deployer: ${LOCAL_0}\n  admin: ${LOCAL_1}`;

/** A node that lists `NODE_0`, and says it is a fork, which only a fork run asks. */
function mockProvider(chainId: number): EIP1193ProviderWithoutEvents {
	const answers: Record<string, unknown> = {
		eth_chainId: `0x${chainId.toString(16)}`,
		eth_accounts: [NODE_0],
		eth_getBlockByNumber: {number: '0x0', hash: `0x${'7'.repeat(64)}`},
		eth_feeHistory: {
			oldestBlock: '0x1',
			baseFeePerGas: ['0x1', '0x1'],
			gasUsedRatio: [0.5],
			reward: [['0x1', '0x1', '0x1']],
		},
		anvil_nodeInfo: {forkConfig: {forkUrl: 'https://sepolia.example'}},
	};
	return {
		request: async ({method}: {method: string}) => {
			if (!(method in answers)) throw new Error(`mock provider: unsupported method ${method}`);
			return answers[method];
		},
	} as unknown as EIP1193ProviderWithoutEvents;
}

const emptyStore = {
	listFiles: async () => [],
	deleteAll: async () => {},
	hasFile: async () => false,
	writeFile: async () => {},
	writeFileWithChainInfo: async () => {},
	readFile: async () => '',
	deleteFile: async () => {},
} as DeploymentStore;

/** What a run did, in order: a line on the console, a question, a script. */
let events: string[];
beforeEach(() => {
	events = [];
	vi.spyOn(console, 'log').mockImplementation((message) => void events.push(String(message)));
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

const prompt: PromptExecutor = {
	async prompt(request: {message: string}) {
		events.push(request.message.includes('delete all deployments') ? '<reset question>' : '<run question>');
		return {proceed: true};
	},
	exit() {},
} as PromptExecutor;

async function run({
	accounts = {deployer: 0, admin: 1},
	localAccounts = {mnemonic: TEST_MNEMONIC},
	nodeChainId = SEPOLIA,
	userConfig = {environments: {sepolia: {chain: SEPOLIA, overrides: {localAccounts}}}},
	...params
}: {
	accounts?: UnresolvedUnknownNamedAccounts;
	localAccounts?: ChainUserConfig['localAccounts'];
	nodeChainId?: number;
	userConfig?: Partial<UserConfig>;
} & ExecutionParams = {}): Promise<string[]> {
	const config = resolveConfig({accounts, defaultPollingInterval: 0.001, ...userConfig});
	const executionParams: ExecutionParams = {
		environment: 'sepolia',
		provider: mockProvider(nodeChainId),
		askBeforeProceeding: true,
		...params,
	};
	const chainId = await getChainIdForEnvironment(config, 'sepolia', executionParams);
	const script = Object.assign(async () => void events.push('<script>'), {tags: ['all']});
	await createExecutor(emptyStore, prompt).executeDeployScriptModules(
		[{id: 'deploy', module: script as never}],
		config,
		resolveExecutionParams(config, executionParams, chainId),
	);
	return events.filter((event) => !event.startsWith('Environment:'));
}

describe('the local accounts of a run', () => {
	it('are printed once, before the question', async () => {
		expect(await run()).toEqual([PRINTED, '<run question>', '<script>']);
	});

	it('are printed as the documentation shows', async () => {
		const page = readFileSync(new URL('../../../documentation/named-accounts/index.md', import.meta.url), 'utf8');
		const [printed] = await run({accounts: {deployer: 0}});
		expect(printed).toContain(LOCAL_0);
		expect(page).toContain(`\n${printed}\n`);
	});

	it('are printed before the question of `--reset`, which comes first', async () => {
		expect(await run({reset: true})).toEqual([PRINTED, '<reset question>', '<run question>', '<script>']);
	});

	it('are printed before the first script when nothing is asked', async () => {
		/** Example: `rocketh -e sepolia --skip-prompts`, on CI. */
		expect(await run({askBeforeProceeding: false})).toEqual([PRINTED, '<script>']);
	});

	it('are only the named accounts that are one of them', async () => {
		/** A name that refers to one is; an address, or an account with a key of its own, is not. */
		const accounts = {deployer: 0, treasury: 'deployer', safe: `0x${'1'.repeat(40)}`, operator: KEY_2} as const;
		expect(await run({accounts})).toEqual([
			`Local accounts of 'sepolia', which rocketh signs with:\n  deployer: ${LOCAL_0}\n  treasury: ${LOCAL_0}`,
			'<run question>',
			'<script>',
		]);
	});

	it.each([SEPOLIA, 31337])('are printed on a fork whose node reports %i', async (nodeChainId) => {
		/**
		 * A rehearsal sends from the accounts of the real run, and is where a wrong phrase costs nothing. It
		 * says that it does not sign, which is the default there.
		 */
		const fork = {environment: {fork: 'sepolia'}, nodeChainId};
		const unsigned = PRINTED.replace('which rocketh signs with:', 'which this fork run sends from without signing:');
		expect(await run(fork)).toEqual([unsigned, '<script>']);

		events = [];
		const userConfig: Partial<UserConfig> = {
			environments: {
				sepolia: {
					chain: SEPOLIA,
					overrides: {localAccounts: {mnemonic: TEST_MNEMONIC}},
					whenForked: {signTransactions: {onRealChainId: 'allow'}},
				},
			},
		};
		expect(await run({...fork, userConfig})).toEqual([PRINTED, '<script>']);
	});
});

describe('no address is printed', () => {
	it('when no local account is declared, or none is used', async () => {
		expect(await run({accounts: {deployer: 0}, localAccounts: null})).toEqual(['<run question>', '<script>']);
		events = [];
		expect(await run({accounts: {operator: KEY_2}})).toEqual(['<run question>', '<script>']);
	});

	it.each([31337, 313370000000001])('on a dev chain (%i)', async (nodeChainId) => {
		const userConfig: Partial<UserConfig> = {
			environments: {sepolia: {chain: 31337}},
			chains: {31337: {localAccounts: {mnemonic: TEST_MNEMONIC}, confirm: {run: true}}},
		};
		expect(await run({userConfig, nodeChainId})).toEqual(['<run question>', '<script>']);
	});
});
