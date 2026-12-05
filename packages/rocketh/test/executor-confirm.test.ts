/**
 * The per-chain `confirm` setting, and a dev chain that does not ask by default.
 *
 * rocketh asks two questions before a run: before `--reset` deletes the environment's records (the
 * RESET question), and before the run itself, after printing the environment, the chain and the
 * gas prices (the RUN question). Both used to be asked on every chain but Hardhat's in-memory one,
 * including a local dev node, where they protect nothing and where a developer deploys most often.
 * That pushed projects to pass `--skip-prompts` on every deploy, which also removed the question
 * from live deploys, where it matters.
 *
 * Now:
 *
 * - a DEV CHAIN (the node reports 31337, 1337 or an undescribed id of the local dev range,
 *   ADR 0020) asks nothing;
 * - every other chain asks both, as before;
 * - `confirm` on the chain (`chains[<id>]`, then the environment's `overrides`) overrides either
 *   default: `false` asks nothing, `true` asks both, `{run?, reset?}` sets each question and a key
 *   left out keeps its default;
 * - `askBeforeProceeding: false` (the CLI's `--skip-prompts`) still asks nothing, whatever `confirm`;
 * - a FORK run is not touched by the chain's `confirm`: it has its own rule, pinned in
 *   `fork-confirm.test.ts` (a fork whose node confirms it asks nothing; `whenForked.confirm`
 *   overrides that).
 *
 * Every case goes through the executor's real gate (`createExecutor(store, prompt)
 * .executeDeployScriptModules`), with a prompt executor that RECORDS which questions it was asked.
 * `@rocketh/test-utils` cannot reach this gate (it calls `createEnvironment` directly), and
 * `rocketh` cannot import it anyway (nx cycle).
 */

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {
	createExecutor,
	resolveConfig,
	getChainIdForEnvironment,
	resolveExecutionParams,
} from '../src/executor/index.js';
import type {
	ChainInfo,
	ChainUserConfig,
	DeploymentStore,
	ExecutionParams,
	PromptExecutor,
	UserConfig,
} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';

const ACCOUNT = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8' as `0x${string}`;
const GENESIS_HASH = ('0x' + '0'.repeat(63) + '7') as `0x${string}`;
const SEPOLIA = 11155111;
/** A fresh id inside the local dev range (ADR 0020). */
const FRESH_ID = 313370000000001;

type Question = 'reset' | 'run';

function chainInfo(id: number, name: string): ChainInfo {
	return {
		id,
		name,
		nativeCurrency: {name, symbol: 'ETH', decimals: 18},
		rpcUrls: {default: {http: ['http://127.0.0.1:8545']}},
		chainType: 'default',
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
				case 'eth_feeHistory':
					return {
						oldestBlock: '0x1',
						baseFeePerGas: ['0x1', '0x1'],
						gasUsedRatio: [0.5],
						reward: [['0x1', '0x1', '0x1']],
					};
				default:
					throw new Error(`mock provider: unsupported method ${args.method}`);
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

/** A prompt executor that answers yes to everything and records WHICH question it was asked. */
function recordingPrompt(): PromptExecutor & {asked: Question[]} {
	const asked: Question[] = [];
	return {
		asked,
		async prompt(request: {message: string}) {
			asked.push(request.message.includes('delete all deployments') ? 'reset' : 'run');
			return {proceed: true};
		},
		exit() {
			throw new Error('the recording prompt always confirms, so exit() must not be called');
		},
	} as PromptExecutor & {asked: Question[]};
}

/**
 * Run an empty set of deploy scripts on `environment`, against a node reporting `nodeChainId`, and
 * return the questions the gate asked, in order.
 */
async function questionsAsked(options: {
	userConfig: UserConfig;
	environment: ExecutionParams['environment'];
	nodeChainId: number;
	askBeforeProceeding?: boolean;
	reset?: boolean;
}): Promise<Question[]> {
	const config = resolveConfig(options.userConfig);
	const executionParams: ExecutionParams = {
		environment: options.environment,
		provider: mockProvider(options.nodeChainId),
		saveDeployments: typeof options.environment === 'object' ? undefined : false,
		askBeforeProceeding: options.askBeforeProceeding ?? true,
		reset: options.reset,
	};
	const {name} =
		typeof options.environment === 'object' ? {name: options.environment.fork} : {name: options.environment!};
	const chainId = await getChainIdForEnvironment(config, name, executionParams);
	const resolved = resolveExecutionParams(config, executionParams, chainId);
	const prompt = recordingPrompt();
	await createExecutor(emptyStore(), prompt).executeDeployScriptModules([], config, resolved);
	return prompt.asked;
}

/** `localhost` declaring 31337 (as every template does), plus whatever `chains` a case needs. */
function localhostConfig(chains: Record<number, ChainUserConfig> = {}, declared = 31337): UserConfig {
	return {
		accounts: {deployer: ACCOUNT},
		defaultPollingInterval: 0.001,
		chains: {31337: {info: chainInfo(31337, 'localhost')}, ...chains},
		environments: {localhost: {chain: declared}},
	};
}

/** `sepolia`, a live chain. */
function sepoliaConfig(
	sepolia: ChainUserConfig = {},
	overrides?: Omit<ChainUserConfig, 'info'>,
	extraChains: Record<number, ChainUserConfig> = {},
): UserConfig {
	return {
		accounts: {deployer: ACCOUNT},
		defaultPollingInterval: 0.001,
		chains: {[SEPOLIA]: {info: chainInfo(SEPOLIA, 'sepolia'), ...sepolia}, ...extraChains},
		environments: {sepolia: {chain: SEPOLIA, ...(overrides && {overrides})}},
	};
}

beforeEach(() => {
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe('a dev chain does not ask by default', () => {
	/**
	 * Example: `rocketh -e localhost --reset` against `hardhat node` or anvil. Neither the reset
	 * nor the run is confirmed: the node is your own machine.
	 */
	it('asks nothing on a node reporting 31337, before a run or before --reset', async () => {
		expect(await questionsAsked({userConfig: localhostConfig(), environment: 'localhost', nodeChainId: 31337})).toEqual(
			[],
		);
		expect(
			await questionsAsked({userConfig: localhostConfig(), environment: 'localhost', nodeChainId: 31337, reset: true}),
		).toEqual([]);
	});

	it('asks nothing on a node reporting 1337', async () => {
		expect(
			await questionsAsked({
				userConfig: localhostConfig({1337: {info: chainInfo(1337, 'dev')}}, 1337),
				environment: 'localhost',
				nodeChainId: 1337,
				reset: true,
			}),
		).toEqual([]);
	});

	/** A dev node started with `DEV_CHAIN_ID=fresh` (ADR 0020) is a dev chain too. */
	it('asks nothing on a node reporting a fresh id of the local dev range', async () => {
		expect(
			await questionsAsked({
				userConfig: localhostConfig(),
				environment: 'localhost',
				nodeChainId: FRESH_ID,
				reset: true,
			}),
		).toEqual([]);
	});

	/** The default follows the id the NODE reports, not the environment: `memory` declares none. */
	it('asks nothing on an environment that declares no chain, when its node reports 31337', async () => {
		expect(
			await questionsAsked({userConfig: localhostConfig(), environment: 'memory', nodeChainId: 31337, reset: true}),
		).toEqual([]);
	});
});

describe('`confirm` on the chain restores the questions', () => {
	/** Example: a long-running dev node whose state you care about. */
	it('`chains[31337].confirm: true` asks both questions again', async () => {
		const userConfig = localhostConfig({31337: {info: chainInfo(31337, 'localhost'), confirm: true}});
		expect(await questionsAsked({userConfig, environment: 'localhost', nodeChainId: 31337, reset: true})).toEqual([
			'reset',
			'run',
		]);
	});

	/** A dev run on a fresh id reads its configuration from `chains[31337]` (ADR 0020), `confirm` included. */
	it('`chains[31337].confirm: true` also governs a fresh dev id during a dev run', async () => {
		const userConfig = localhostConfig({31337: {info: chainInfo(31337, 'localhost'), confirm: true}});
		expect(await questionsAsked({userConfig, environment: 'localhost', nodeChainId: FRESH_ID, reset: true})).toEqual([
			'reset',
			'run',
		]);
	});

	/** Only the destructive question back: `--reset` asks, an ordinary run does not. */
	it('`{reset: true}` restores only the reset question', async () => {
		const userConfig = localhostConfig({31337: {info: chainInfo(31337, 'localhost'), confirm: {reset: true}}});
		expect(await questionsAsked({userConfig, environment: 'localhost', nodeChainId: 31337, reset: true})).toEqual([
			'reset',
		]);
		expect(await questionsAsked({userConfig, environment: 'localhost', nodeChainId: 31337})).toEqual([]);
	});

	/** `overrides` sits on top of `chains[<id>]`, as for every chain setting. */
	it('reads `confirm` from the environment `overrides` too', async () => {
		const userConfig: UserConfig = {
			...localhostConfig(),
			environments: {localhost: {chain: 31337, overrides: {confirm: true}}},
		};
		expect(await questionsAsked({userConfig, environment: 'localhost', nodeChainId: 31337})).toEqual(['run']);
	});
});

describe('every other chain asks, as before', () => {
	/** An id of the range that you describe in `chains` is a real network of yours (ADR 0020). */
	it('asks on an id of the local dev range that is described in `chains`', async () => {
		const userConfig: UserConfig = {
			accounts: {deployer: ACCOUNT},
			defaultPollingInterval: 0.001,
			chains: {[FRESH_ID]: {info: chainInfo(FRESH_ID, 'my-devnet')}},
			environments: {devnet: {chain: FRESH_ID}},
		};
		expect(await questionsAsked({userConfig, environment: 'devnet', nodeChainId: FRESH_ID, reset: true})).toEqual([
			'reset',
			'run',
		]);
	});

	it('asks both questions on a live chain', async () => {
		expect(
			await questionsAsked({userConfig: sepoliaConfig(), environment: 'sepolia', nodeChainId: SEPOLIA, reset: true}),
		).toEqual(['reset', 'run']);
	});

	/** Example: a testnet you redeploy to all day. */
	it('asks nothing on a live chain with `confirm: false`', async () => {
		expect(
			await questionsAsked({
				userConfig: sepoliaConfig({confirm: false}),
				environment: 'sepolia',
				nodeChainId: SEPOLIA,
				reset: true,
			}),
		).toEqual([]);
	});

	/** A key the object leaves out keeps its default, which is "ask" on a live chain. */
	it('`{run: false}` on a live chain still asks before a reset', async () => {
		expect(
			await questionsAsked({
				userConfig: sepoliaConfig({confirm: {run: false}}),
				environment: 'sepolia',
				nodeChainId: SEPOLIA,
				reset: true,
			}),
		).toEqual(['reset']);
	});

	it("the environment's `overrides.confirm` wins over the chain's", async () => {
		expect(
			await questionsAsked({
				userConfig: sepoliaConfig({confirm: false}, {confirm: true}),
				environment: 'sepolia',
				nodeChainId: SEPOLIA,
			}),
		).toEqual(['run']);
	});
});

describe('`askBeforeProceeding: false` (`--skip-prompts`) asks nothing, whatever `confirm`', () => {
	it('asks nothing on a dev chain with `confirm: true`', async () => {
		const userConfig = localhostConfig({31337: {info: chainInfo(31337, 'localhost'), confirm: true}});
		expect(
			await questionsAsked({
				userConfig,
				environment: 'localhost',
				nodeChainId: 31337,
				reset: true,
				askBeforeProceeding: false,
			}),
		).toEqual([]);
	});

	it('asks nothing on a live chain', async () => {
		expect(
			await questionsAsked({
				userConfig: sepoliaConfig({confirm: true}),
				environment: 'sepolia',
				nodeChainId: SEPOLIA,
				reset: true,
				askBeforeProceeding: false,
			}),
		).toEqual([]);
	});
});

describe("a fork run is unchanged by the chain's `confirm`", () => {
	/**
	 * `rocketh -e sepolia --is-fork` against a node that does not confirm it is a fork (this mock
	 * answers neither `anvil_nodeInfo` nor `hardhat_metadata`), reporting 31337. It asks, even
	 * though the node reports a dev id, and `confirm` on the forked chain (which describes the LIVE
	 * chain) or on the local node's bucket does not change that. A node that DOES confirm a fork is
	 * covered in `fork-confirm.test.ts`.
	 */
	it('asks before the run, whatever `chains[<forked id>].confirm` or `chains[31337].confirm`', async () => {
		const userConfig = sepoliaConfig({confirm: false}, undefined, {
			31337: {info: chainInfo(31337, 'localhost'), confirm: false},
		});
		expect(await questionsAsked({userConfig, environment: {fork: 'sepolia'}, nodeChainId: 31337})).toEqual(['run']);
		expect(
			await questionsAsked({userConfig: sepoliaConfig(), environment: {fork: 'sepolia'}, nodeChainId: 31337}),
		).toEqual(['run']);
	});

	it('asks nothing with `askBeforeProceeding: false`', async () => {
		expect(
			await questionsAsked({
				userConfig: sepoliaConfig({confirm: true}),
				environment: {fork: 'sepolia'},
				nodeChainId: 31337,
				askBeforeProceeding: false,
			}),
		).toEqual([]);
	});
});

describe('`confirm` never changes the unknown-signer policy', () => {
	async function resolvedPolicy(userConfig: UserConfig, environment: string, nodeChainId: number) {
		const config = resolveConfig(userConfig);
		const executionParams: ExecutionParams = {
			environment,
			provider: mockProvider(nodeChainId),
			saveDeployments: false,
			askBeforeProceeding: true,
		};
		const chainId = await getChainIdForEnvironment(config, environment, executionParams);
		return resolveExecutionParams(config, executionParams, chainId).environment.onUnknownSigner;
	}

	/**
	 * A dev chain that does not ask still pauses for a Safe when a terminal is attached: not asking
	 * the confirmation is not "ask nothing" (`--skip-prompts`, which forces `throw`).
	 */
	it('`confirm: false` leaves the resolved policy as it was', async () => {
		expect(await resolvedPolicy(sepoliaConfig({confirm: false}), 'sepolia', SEPOLIA)).toBe(
			await resolvedPolicy(sepoliaConfig(), 'sepolia', SEPOLIA),
		);
		expect(await resolvedPolicy(sepoliaConfig({confirm: false}), 'sepolia', SEPOLIA)).toBe('auto');
		expect(await resolvedPolicy(localhostConfig(), 'localhost', 31337)).toBe('auto');
	});
});
