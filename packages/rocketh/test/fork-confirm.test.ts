/**
 * A VERIFIED fork run does not ask for confirmation; `whenForked.confirm` overrides.
 *
 * A rehearsal on a fork sends nothing to a live chain and saves nothing (ADR 0023), so asking
 * "do you want to proceed?" there protects nothing, and a project used to pass `--skip-prompts` to
 * get its loop back (losing the question on live deploys, and turning a Safe pause into a throw).
 * So a fork run has its own rule:
 *
 * - a fork run whose NODE confirms it is a fork asks nothing by default, whatever chain id the node
 *   reports (anvil forking sepolia reports sepolia's id, hardhat reports 31337);
 * - the node is asked at the confirmation gate: `anvil_nodeInfo` (anvil reports a `forkConfig`
 *   whose `forkUrl` is set) or `hardhat_metadata` (a Hardhat node or Hardhat's in-process engine
 *   behind `HARDHAT_FORK`, and anvil too, report a `forkedNetwork`). An error or a missing method
 *   is "not confirmed";
 * - a node that confirms neither is not trusted as a fork, since `whenForked.rpcUrl` can point at
 *   a live endpoint by mistake: the run asks both questions, as the live chain does, and prints a
 *   line saying so. `whenForked.confirm: false` does not turn that off;
 * - `environments.<name>.whenForked.confirm` is the only `confirm` a fork run reads: `true` asks,
 *   an object sets each question. `chains[<forked id>].confirm` and the environment's
 *   `overrides.confirm` describe the LIVE chain and never apply, verified or not;
 * - `askBeforeProceeding: false` (`--skip-prompts`) asks nothing, and the node is not even asked.
 *
 * Every case goes through the executor's real gate (`createExecutor(store, prompt)
 * .executeDeployScriptModules`) with a prompt executor that RECORDS which questions it was asked,
 * and a mock provider that answers `anvil_nodeInfo` / `hardhat_metadata` in the shape anvil 1.7.1
 * and Hardhat 3.12 (EDR 0.15) were measured to answer them.
 *
 * A fork run with `--reset` is refused before the gate (`fork-refuses-reset.test.ts`), so the
 * reset decision is pinned on the resolved parameters rather than through a prompt.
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

type Question = 'reset' | 'run';

/**
 * What the node says when asked whether it is a fork.
 *
 * - `anvil`: anvil forking a network. Both methods confirm it (measured on anvil 1.7.1).
 * - `anvil-not-forked`: plain anvil. `forkConfig.forkUrl` and `forkedNetwork` are `null`.
 * - `hardhat`: a Hardhat node / EDR forking a network. `anvil_nodeInfo` is not supported, and
 *   `hardhat_metadata` carries `forkedNetwork` (measured on Hardhat 3.12, EDR 0.15).
 * - `hardhat-not-forked`: plain Hardhat. No `forkedNetwork` key at all.
 * - `neither`: a node supporting neither method (a live RPC, say).
 */
type NodeKind = 'anvil' | 'anvil-not-forked' | 'hardhat' | 'hardhat-not-forked' | 'neither';

function chainInfo(id: number, name: string): ChainInfo {
	return {
		id,
		name,
		nativeCurrency: {name, symbol: 'ETH', decimals: 18},
		rpcUrls: {default: {http: ['http://127.0.0.1:8545']}},
		chainType: 'default',
	};
}

function mockProvider(chainId: number, node: NodeKind, methodsAsked: string[] = []): EIP1193ProviderWithoutEvents {
	return {
		request: (async (args: {method: string}) => {
			methodsAsked.push(args.method);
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
				case 'anvil_nodeInfo':
					if (node === 'anvil' || node === 'anvil-not-forked') {
						const forked = node === 'anvil';
						return {
							currentBlockNumber: '0x0',
							currentBlockTimestamp: 1,
							currentBlockHash: GENESIS_HASH,
							hardFork: 'Prague',
							transactionOrder: 'fees',
							environment: {baseFee: '0x1', chainId, gasLimit: '0x1c9c380', gasPrice: '0x1'},
							forkConfig: forked
								? {forkUrl: 'https://sepolia.example', forkBlockNumber: 100, forkRetryBackoff: 1000}
								: {forkUrl: null, forkBlockNumber: null, forkRetryBackoff: null},
						};
					}
					throw new Error(`Method ${args.method} is not supported`);
				case 'hardhat_metadata':
					if (node === 'anvil' || node === 'anvil-not-forked') {
						return {
							clientVersion: 'anvil/v1.7.1',
							chainId,
							instanceId: GENESIS_HASH,
							latestBlockNumber: 0,
							latestBlockHash: GENESIS_HASH,
							forkedNetwork:
								node === 'anvil' ? {chainId: SEPOLIA, forkBlockNumber: 100, forkBlockHash: GENESIS_HASH} : null,
							snapshots: {},
						};
					}
					if (node === 'hardhat' || node === 'hardhat-not-forked') {
						return {
							clientVersion: 'edr/0.3.8/revm/38.0.0',
							chainId,
							instanceId: GENESIS_HASH,
							latestBlockNumber: 0,
							latestBlockHash: GENESIS_HASH,
							...(node === 'hardhat' && {
								forkedNetwork: {chainId: SEPOLIA, forkBlockNumber: 100, forkBlockHash: GENESIS_HASH},
							}),
						};
					}
					throw new Error(`the method ${args.method} does not exist/is not available`);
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

/** `sepolia`, a live chain, with whatever its chain entry, `overrides` and `whenForked` say. */
function sepoliaConfig(
	options: {
		sepolia?: ChainUserConfig;
		overrides?: Omit<ChainUserConfig, 'info'>;
		whenForked?: Omit<ChainUserConfig, 'info'>;
		extraChains?: Record<number, ChainUserConfig>;
	} = {},
): UserConfig {
	return {
		accounts: {deployer: ACCOUNT},
		defaultPollingInterval: 0.001,
		chains: {[SEPOLIA]: {info: chainInfo(SEPOLIA, 'sepolia'), ...options.sepolia}, ...options.extraChains},
		environments: {
			sepolia: {
				chain: SEPOLIA,
				...(options.overrides && {overrides: options.overrides}),
				...(options.whenForked && {whenForked: options.whenForked}),
			},
		},
	};
}

function executionParamsFor(options: {
	node: NodeKind;
	nodeChainId?: number;
	askBeforeProceeding?: boolean;
	methodsAsked?: string[];
}): ExecutionParams {
	return {
		environment: {fork: 'sepolia'},
		provider: mockProvider(options.nodeChainId ?? 31337, options.node, options.methodsAsked),
		askBeforeProceeding: options.askBeforeProceeding ?? true,
	};
}

/** Run an empty set of deploy scripts as a fork of sepolia and return the questions asked, in order. */
async function questionsAsked(
	userConfig: UserConfig,
	options: {node: NodeKind; nodeChainId?: number; askBeforeProceeding?: boolean; methodsAsked?: string[]},
): Promise<Question[]> {
	const config = resolveConfig(userConfig);
	const executionParams = executionParamsFor(options);
	const chainId = await getChainIdForEnvironment(config, 'sepolia', executionParams);
	const resolved = resolveExecutionParams(config, executionParams, chainId);
	const prompt = recordingPrompt();
	await createExecutor(emptyStore(), prompt).executeDeployScriptModules([], config, resolved);
	return prompt.asked;
}

async function resolvedFor(userConfig: UserConfig, options: {node: NodeKind; askBeforeProceeding?: boolean}) {
	const config = resolveConfig(userConfig);
	const executionParams = executionParamsFor(options);
	const chainId = await getChainIdForEnvironment(config, 'sepolia', executionParams);
	return resolveExecutionParams(config, executionParams, chainId);
}

let logged: string[];
beforeEach(() => {
	logged = [];
	vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
		logged.push(args.map(String).join(' '));
	});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

const NOT_CONFIRMED_LINE = /--is-fork.*did not confirm.*fork/s;

describe('a verified fork run does not ask', () => {
	/**
	 * Example: `anvil --fork-url <sepolia>` then `rocketh -e sepolia --is-fork`. anvil reports the
	 * forked chain's own id, and confirms the fork through `anvil_nodeInfo`: the run goes ahead.
	 */
	it('asks nothing when `anvil_nodeInfo` confirms the fork, the node reporting the forked id', async () => {
		expect(await questionsAsked(sepoliaConfig(), {node: 'anvil', nodeChainId: SEPOLIA})).toEqual([]);
		expect(logged.join('\n')).not.toMatch(NOT_CONFIRMED_LINE);
	});

	it('asks nothing when `anvil_nodeInfo` confirms the fork, whatever id the node reports', async () => {
		expect(await questionsAsked(sepoliaConfig(), {node: 'anvil', nodeChainId: 31337})).toEqual([]);
	});

	/**
	 * Example: `HARDHAT_FORK=sepolia hardhat deploy`, or `rocketh -e sepolia --is-fork` against a
	 * `hardhat node` forking sepolia. It reports 31337, has no `anvil_nodeInfo`, and confirms the
	 * fork through `hardhat_metadata`'s `forkedNetwork`.
	 */
	it('asks nothing when `hardhat_metadata` reports a `forkedNetwork`', async () => {
		expect(await questionsAsked(sepoliaConfig(), {node: 'hardhat', nodeChainId: 31337})).toEqual([]);
		expect(logged.join('\n')).not.toMatch(NOT_CONFIRMED_LINE);
	});

	it('resolves both questions to "ask unless the node confirms a fork"', async () => {
		const resolved = await resolvedFor(sepoliaConfig(), {node: 'anvil'});
		expect([resolved.askBeforeRun, resolved.askBeforeReset]).toEqual(['unless-verified-fork', 'unless-verified-fork']);
	});
});

describe('a node that does not confirm a fork is not trusted as one', () => {
	/**
	 * Example: `whenForked.rpcUrl` points at a live sepolia RPC by mistake. The node supports
	 * neither method, so the run asks as sepolia itself would, and says why.
	 */
	it('asks, and prints that `--is-fork` was given and the node did not confirm a fork', async () => {
		expect(await questionsAsked(sepoliaConfig(), {node: 'neither', nodeChainId: SEPOLIA})).toEqual(['run']);
		expect(logged.join('\n')).toMatch(NOT_CONFIRMED_LINE);
	});

	it('asks on a plain anvil (`forkConfig.forkUrl` and `forkedNetwork` are null)', async () => {
		expect(await questionsAsked(sepoliaConfig(), {node: 'anvil-not-forked'})).toEqual(['run']);
		expect(logged.join('\n')).toMatch(NOT_CONFIRMED_LINE);
	});

	it('asks on a plain Hardhat node (no `forkedNetwork`)', async () => {
		expect(await questionsAsked(sepoliaConfig(), {node: 'hardhat-not-forked'})).toEqual(['run']);
		expect(logged.join('\n')).toMatch(NOT_CONFIRMED_LINE);
	});

	/**
	 * `whenForked.confirm` only tunes a VERIFIED fork: an unverified one is exactly the case where
	 * the user may be wrong about which node the run talks to, so `false` does not silence it.
	 */
	it('asks even with `whenForked.confirm: false`', async () => {
		expect(await questionsAsked(sepoliaConfig({whenForked: {confirm: false}}), {node: 'neither'})).toEqual(['run']);
		expect(
			await questionsAsked(sepoliaConfig({whenForked: {confirm: {run: false, reset: false}}}), {node: 'neither'}),
		).toEqual(['run']);
	});
});

describe('`whenForked.confirm` overrides the fork default', () => {
	/** Example: a long-lived shared fork whose state you care about. */
	it('`whenForked.confirm: true` asks on a verified fork', async () => {
		const userConfig = sepoliaConfig({whenForked: {confirm: true}});
		expect(await questionsAsked(userConfig, {node: 'anvil'})).toEqual(['run']);
		expect(await questionsAsked(userConfig, {node: 'hardhat'})).toEqual(['run']);
		const resolved = await resolvedFor(userConfig, {node: 'anvil'});
		expect([resolved.askBeforeRun, resolved.askBeforeReset]).toEqual([true, true]);
	});

	/** An object sets each question; a key it leaves out keeps the fork default. */
	it('an object sets each question', async () => {
		const runOnly = sepoliaConfig({whenForked: {confirm: {run: true}}});
		expect(await questionsAsked(runOnly, {node: 'anvil'})).toEqual(['run']);
		const runOnlyResolved = await resolvedFor(runOnly, {node: 'anvil'});
		expect([runOnlyResolved.askBeforeRun, runOnlyResolved.askBeforeReset]).toEqual([true, 'unless-verified-fork']);

		const resetOnly = sepoliaConfig({whenForked: {confirm: {reset: true}}});
		expect(await questionsAsked(resetOnly, {node: 'anvil'})).toEqual([]);
		const resetOnlyResolved = await resolvedFor(resetOnly, {node: 'anvil'});
		expect([resetOnlyResolved.askBeforeRun, resetOnlyResolved.askBeforeReset]).toEqual(['unless-verified-fork', true]);
	});
});

describe("the live chain's `confirm` does not apply to a fork run", () => {
	/**
	 * A fork's chain configuration merges `chains[<forked id>]`, `overrides` and `whenForked`, but
	 * `confirm` is read from `whenForked` ALONE: the other two describe the live network.
	 */
	it('`chains[<forked id>].confirm: true` and `overrides.confirm: true` do not make a verified fork ask', async () => {
		expect(await questionsAsked(sepoliaConfig({sepolia: {confirm: true}}), {node: 'anvil'})).toEqual([]);
		expect(await questionsAsked(sepoliaConfig({overrides: {confirm: true}}), {node: 'anvil'})).toEqual([]);
	});

	it('`chains[<forked id>].confirm: false` and `overrides.confirm: false` do not silence an unverified fork', async () => {
		expect(await questionsAsked(sepoliaConfig({sepolia: {confirm: false}}), {node: 'neither'})).toEqual(['run']);
		expect(await questionsAsked(sepoliaConfig({overrides: {confirm: false}}), {node: 'neither'})).toEqual(['run']);
	});

	/** Nor does the local node's bucket, `chains[31337]`, although a hardhat fork reports 31337. */
	it('`chains[31337].confirm` does not apply either', async () => {
		const userConfig = sepoliaConfig({extraChains: {31337: {info: chainInfo(31337, 'localhost'), confirm: true}}});
		expect(await questionsAsked(userConfig, {node: 'hardhat', nodeChainId: 31337})).toEqual([]);
		const silenced = sepoliaConfig({extraChains: {31337: {info: chainInfo(31337, 'localhost'), confirm: false}}});
		expect(await questionsAsked(silenced, {node: 'neither', nodeChainId: 31337})).toEqual(['run']);
	});
});

describe('`askBeforeProceeding: false` (`--skip-prompts`) asks nothing on a fork', () => {
	it('asks nothing, verified or not, whatever `whenForked.confirm`, and does not ask the node', async () => {
		for (const node of ['anvil', 'neither'] as const) {
			const methodsAsked: string[] = [];
			expect(
				await questionsAsked(sepoliaConfig({whenForked: {confirm: true}}), {
					node,
					askBeforeProceeding: false,
					methodsAsked,
				}),
			).toEqual([]);
			expect(methodsAsked).not.toContain('anvil_nodeInfo');
			expect(methodsAsked).not.toContain('hardhat_metadata');
		}
		expect(logged.join('\n')).not.toMatch(NOT_CONFIRMED_LINE);
	});

	it('resolves both questions to false', async () => {
		const resolved = await resolvedFor(sepoliaConfig({whenForked: {confirm: true}}), {
			node: 'anvil',
			askBeforeProceeding: false,
		});
		expect([resolved.askBeforeRun, resolved.askBeforeReset]).toEqual([false, false]);
	});
});

describe('`whenForked.confirm` never changes the unknown-signer policy', () => {
	it('leaves the resolved policy as it was', async () => {
		const plain = await resolvedFor(sepoliaConfig(), {node: 'anvil'});
		const asking = await resolvedFor(sepoliaConfig({whenForked: {confirm: true}}), {node: 'anvil'});
		expect(plain.environment.onUnknownSigner).toBe('auto');
		expect(asking.environment.onUnknownSigner).toBe('auto');
	});
});
