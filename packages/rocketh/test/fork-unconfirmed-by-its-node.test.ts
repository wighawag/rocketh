/**
 * A run declared a fork whose NODE does not confirm that it is one is refused, always.
 *
 * `--is-fork`, `HARDHAT_FORK` and `{fork: <name>}` are claims about the node, and
 * `whenForked.rpcUrl` can point at a live endpoint by mistake. A fork run inherits the
 * `localAccounts` of the network it simulates, so on such an endpoint it would sign with the
 * production key and broadcast. So the node is asked (`anvil_nodeInfo`, `hardhat_metadata`) and a
 * node that confirms neither stops the run:
 *
 * - whatever `askBeforeProceeding` (`--skip-prompts`) and `whenForked.confirm` say, and without a
 *   question the user could answer by habit;
 * - BEFORE any account is resolved (no secret looked up, no keystore password asked, no signer
 *   protocol called) and before any transaction;
 * - on every path that hands scripts an environment: the executor, `loadEnvironmentFromStore`
 *   (`@rocketh/node`'s and hardhat-deploy's) and `createEnvironment` itself.
 *
 * A probe that fails (a missing method, an error, another shape) is "not confirmed". What a
 * CONFIRMED fork asks is in `fork-confirm.test.ts`.
 */

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {createEnvironment, UnconfirmedForkError} from '../src/index.js';
import {
	createExecutor,
	getChainIdForEnvironment,
	loadEnvironmentFromStore,
	resolveConfig,
	resolveExecutionParams,
} from '../src/executor/index.js';
import {configVariable} from '../src/environment/config-variable.js';
import type {ChainUserConfig, DeploymentStore, ExecutionParams, PromptExecutor, UserConfig} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';

const SEPOLIA = 11155111;
const GENESIS_HASH = ('0x' + '0'.repeat(63) + '7') as `0x${string}`;
const API_KEY = 'aPiKeyThatMustNotBePrinted0123456789';
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';

type Answers = Record<string, unknown>;

/** Nodes that do not confirm a fork, by what they answer to the two probes (absent: no such method). */
const UNCONFIRMED: Record<string, Answers> = {
	'a live RPC, which has neither method': {},
	'a plain anvil': {
		anvil_nodeInfo: {forkConfig: {forkUrl: null, forkBlockNumber: null, forkRetryBackoff: null}},
		hardhat_metadata: {clientVersion: 'anvil/v1.7.1', forkedNetwork: null},
	},
	'a plain Hardhat node': {hardhat_metadata: {clientVersion: 'edr/0.3.8/revm/38.0.0', chainId: 31337}},
	'an endpoint that answers null to everything': {anvil_nodeInfo: null, hardhat_metadata: null},
	'an endpoint that answers another shape': {anvil_nodeInfo: 'anvil', hardhat_metadata: {forkedNetwork: true}},
};

const CONFIRMED: Record<string, Answers> = {
	'anvil --fork-url': {anvil_nodeInfo: {forkConfig: {forkUrl: 'https://sepolia.example'}}},
	'a Hardhat fork': {hardhat_metadata: {forkedNetwork: {chainId: SEPOLIA, forkBlockNumber: 100}}},
};

function answer(method: string, probes: Answers): unknown {
	const answers: Answers = {
		eth_chainId: '0xaa36a7',
		eth_accounts: [],
		eth_getBlockByNumber: {number: '0x0', hash: GENESIS_HASH},
		eth_feeHistory: {
			oldestBlock: '0x1',
			baseFeePerGas: ['0x1', '0x1'],
			gasUsedRatio: [0.5],
			reward: [['0x1', '0x1', '0x1']],
		},
		...probes,
	};
	if (!(method in answers)) {
		throw new Error(`the method ${method} does not exist/is not available`);
	}
	return answers[method];
}

function nodeAnswering(probes: Answers) {
	const methodsAsked: string[] = [];
	const provider = {
		request: async ({method}: {method: string}) => {
			methodsAsked.push(method);
			return answer(method, probes);
		},
	} as unknown as EIP1193ProviderWithoutEvents;
	return {provider, methodsAsked};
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

/** `sepolia`, a live network whose accounts rocketh signs for, and everything a run could ask of the user. */
function rehearsal(whenForked: Omit<ChainUserConfig, 'info'> = {}) {
	const signerProtocol = vi.fn(async () => ({
		type: 'signerOnly',
		signer: {request: async () => ['0x70997970c51812dc3a010c7d01b50e0d17dc79c8']},
	}));
	const resolveConfigurationVariable = vi.fn(async () => TEST_MNEMONIC);
	const prompt = vi.fn(async () => ({proceed: true}));
	const config: UserConfig = {
		accounts: {deployer: 0, admin: 'ledger:0'},
		defaultPollingInterval: 0.001,
		signerProtocols: {ledger: signerProtocol as never},
		chains: {
			[SEPOLIA]: {
				info: {
					id: SEPOLIA,
					name: 'sepolia',
					nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
					rpcUrls: {default: {http: ['https://sepolia.example.invalid']}},
				} as ChainUserConfig['info'],
			},
		},
		environments: {
			sepolia: {
				chain: SEPOLIA,
				overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
				whenForked,
			},
		},
	};
	const promptExecutor = {prompt, promptText: prompt, promptSecret: prompt, exit: vi.fn()} as unknown as PromptExecutor;
	return {config, promptExecutor, prompt, signerProtocol, resolveConfigurationVariable};
}

type Rehearsal = ReturnType<typeof rehearsal>;
type RunOptions = {askBeforeProceeding?: boolean; provider?: EIP1193ProviderWithoutEvents};

function executionParamsOf(run: Rehearsal, options: RunOptions): ExecutionParams {
	return {
		environment: {fork: 'sepolia'},
		provider: options.provider,
		askBeforeProceeding: options.askBeforeProceeding,
		promptExecutor: run.promptExecutor,
		resolveConfigurationVariable: run.resolveConfigurationVariable,
	};
}

async function resolved(run: Rehearsal, options: RunOptions) {
	const config = resolveConfig(run.config);
	const executionParams = executionParamsOf(run, options);
	const chainId = await getChainIdForEnvironment(config, 'sepolia', executionParams);
	return {config, params: resolveExecutionParams(config, executionParams, chainId)};
}

const script = vi.fn(async () => {});

/** Every way an environment reaches a script. */
const PATHS: Record<string, (run: Rehearsal, options: RunOptions) => Promise<unknown>> = {
	'the executor': async (run, options) => {
		const {config, params} = await resolved(run, options);
		return createExecutor(emptyStore, run.promptExecutor).executeDeployScriptModules(
			[{id: '001', module: script as never}],
			config,
			params,
		);
	},
	loadEnvironmentFromStore: (run, options) =>
		loadEnvironmentFromStore(run.config, executionParamsOf(run, options), emptyStore),
	createEnvironment: async (run, options) => {
		const {config, params} = await resolved(run, options);
		return createEnvironment(config, params, emptyStore);
	},
};

async function refusalOf(run: Promise<unknown>): Promise<UnconfirmedForkError> {
	const error = await run.then(
		() => undefined,
		(err: unknown) => err,
	);
	expect(error).toBeInstanceOf(UnconfirmedForkError);
	return error as UnconfirmedForkError;
}

beforeEach(() => {
	script.mockClear();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe.each(Object.entries(PATHS))('%s, on a fork run', (_path, start) => {
	/**
	 * Example: `rocketh -e sepolia --is-fork --skip-prompts`, with `whenForked.rpcUrl` pointing at a
	 * live sepolia RPC by mistake.
	 */
	it.each(Object.entries(UNCONFIRMED))('refuses %s, before touching any account', async (_node, probes) => {
		const run = rehearsal();
		const {provider, methodsAsked} = nodeAnswering(probes);

		await refusalOf(start(run, {provider, askBeforeProceeding: false}));

		// Only what identifies the node was asked: no account listed, nothing signed or sent.
		expect(methodsAsked).toEqual(['eth_chainId', 'anvil_nodeInfo', 'hardhat_metadata']);
		expect(run.resolveConfigurationVariable).not.toHaveBeenCalled();
		expect(run.signerProtocol).not.toHaveBeenCalled();
		expect(run.prompt).not.toHaveBeenCalled();
		expect(script).not.toHaveBeenCalled();
	});

	it.each([true, false, undefined])(
		'refuses without a question, askBeforeProceeding: %s, whatever `whenForked.confirm`',
		async (askBeforeProceeding) => {
			for (const confirm of [undefined, true, false, {run: true, reset: true}]) {
				const run = rehearsal({confirm});
				const {provider} = nodeAnswering({});
				await refusalOf(start(run, {provider, askBeforeProceeding}));
				expect(run.prompt).not.toHaveBeenCalled();
			}
		},
	);

	it.each(Object.entries(CONFIRMED))('goes ahead on %s', async (_node, probes) => {
		const run = rehearsal();
		const {provider} = nodeAnswering(probes);
		await start(run, {provider, askBeforeProceeding: true});
		expect(run.resolveConfigurationVariable).toHaveBeenCalledTimes(1);
		expect(run.signerProtocol).toHaveBeenCalledTimes(1);
		expect(run.prompt).not.toHaveBeenCalled();
	});
});

describe('a run that is not a fork', () => {
	it('does not ask its node whether it is one', async () => {
		const run = rehearsal();
		const {provider, methodsAsked} = nodeAnswering({});
		await loadEnvironmentFromStore(
			run.config,
			{...executionParamsOf(run, {provider}), environment: 'sepolia'},
			emptyStore,
		);
		expect(methodsAsked).not.toContain('anvil_nodeInfo');
		expect(methodsAsked).not.toContain('hardhat_metadata');
	});
});

describe('what the refusal says', () => {
	/** rocketh opened the connection itself, from `whenForked.rpcUrl`, which carries an API key. */
	it('names the network, the endpoint (redacted), the danger and what to check', async () => {
		vi.stubGlobal('fetch', async (_url: string, init: {body: string}) => {
			const {id, method} = JSON.parse(init.body) as {id: number; method: string};
			let body: object;
			try {
				body = {jsonrpc: '2.0', id, result: answer(method, {})};
			} catch (err) {
				body = {jsonrpc: '2.0', id, error: {code: -32601, message: (err as Error).message}};
			}
			return new Response(JSON.stringify(body), {status: 200, headers: {'content-type': 'application/json'}});
		});
		const run = rehearsal({rpcUrl: `https://sepolia.example.invalid/v3/${API_KEY}`});

		const error = await refusalOf(loadEnvironmentFromStore(run.config, executionParamsOf(run, {}), emptyStore));

		expect(error.message).toContain(`Refusing to run as a fork of 'sepolia'`);
		expect(error.message).toContain('https://sepolia.example.invalid/<redacted>');
		expect(error.message).toContain('did not confirm that it is a fork');
		expect(error.message).toContain('may be talking to the live network');
		expect(error.message).toContain('environments.sepolia.whenForked.rpcUrl');
		expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(API_KEY);
		expect(error.data).toEqual({
			forkedNetworkName: 'sepolia',
			endpoint: 'https://sepolia.example.invalid/<redacted>',
		});
	});

	it('names no endpoint for a provider rocketh was handed', async () => {
		const run = rehearsal();
		const {provider} = nodeAnswering({});
		const error = await refusalOf(loadEnvironmentFromStore(run.config, executionParamsOf(run, {provider}), emptyStore));
		expect(error.data).toEqual({forkedNetworkName: 'sepolia'});
	});
});
