import {randomInt} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import type {
	ConfigurationVariableResolver,
	ExecutionParams,
	LocalAccountsUserConfig,
	ResolvedUserConfig,
} from '@rocketh/core/types';
import {getEnvironmentName, resolveConfig, resolveLocalAccountKeys} from 'rocketh';
import {createConfigurationVariableResolver} from './environment/configuration-variables.js';
import {createNodePromptExecutor} from './environment/prompt.js';

/**
 * The chain a `memory` run gets when nothing says where to connect: webevm on the evm2 engine, in
 * this process (ADR 0031). Its packages are OPTIONAL peer dependencies, so they are only ever reached
 * from inside `startChain`, and no exported type here may name one of theirs.
 */

type Provider = NonNullable<ExecutionParams['provider']>;

const IN_PROCESS_CHAIN_ID = 31337;

/** What the chain needs, as the module to resolve and the package that provides it. */
const REQUIRED_MODULES = [
	{module: 'webevm', packageName: 'webevm'},
	{module: 'webevm/evm2', packageName: 'webevm'},
	{module: '@webevm/devnode', packageName: '@webevm/devnode'},
	{module: 'evm2-wasm/evm2.wasm', packageName: 'evm2-wasm'},
] as const;

const resolveFromHere = createRequire(import.meta.url).resolve;

/** A package the in-process chain needs is not installed, or is too old for it. */
export class InProcessChainUnavailableError extends Error {
	override readonly name = 'InProcessChainUnavailableError';
	constructor(
		readonly missing: readonly string[],
		readonly outdated: readonly string[],
	) {
		const problems = [
			...(missing.length > 0 ? [`not installed: ${missing.join(', ')}`] : []),
			...(outdated.length > 0 ? [`too old: ${outdated.join(', ')}`] : []),
		];
		const toInstall = [...missing, ...outdated.map((name) => `${name}@latest`)].join(' ');
		super(
			`This run has no provider and no endpoint, so it runs on a chain in this process, which needs packages that ` +
				`@rocketh/node does not install by itself (${problems.join('; ')}).\n` +
				`Install them: npm install --save-dev ${toInstall} (or: pnpm add -D ${toInstall})\n` +
				`Or run against a node: name another environment, or give this one a chain id and an endpoint in ` +
				`the rocketh config (\`environments: {memory: {chain: 31337, overrides: {rpcUrl}}}\`).`,
		);
	}
}

/** Throws when a package of the chain cannot be used. `resolve` is a parameter for the tests. */
export function assertInProcessChainAvailable(resolve: (module: string) => string = resolveFromHere): void {
	const missing = new Set<string>();
	const outdated = new Set<string>();
	for (const {module, packageName} of REQUIRED_MODULES) {
		try {
			resolve(module);
		} catch (err) {
			const code = (err as {code?: unknown}).code;
			if (code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
				outdated.add(packageName);
			} else if (code === 'MODULE_NOT_FOUND') {
				missing.add(packageName);
			} else {
				throw err;
			}
		}
	}
	if (missing.size > 0 || outdated.size > 0) {
		throw new InProcessChainUnavailableError([...missing], [...outdated]);
	}
}

let compiledEngine: Promise<WebAssembly.Module> | undefined;

/** The evm2 wasm, compiled once per process: each chain needs an engine of its own, not a compilation. */
function compileEngine(): Promise<WebAssembly.Module> {
	return (compiledEngine ??= readFile(resolveFromHere('evm2-wasm/evm2.wasm')).then((bytes) =>
		WebAssembly.compile(bytes),
	));
}

const TEN_YEARS_IN_SECONDS = 315_360_000;

/**
 * A genesis timestamp no other chain has, in this process or another. It is all that tells two genesis
 * blocks apart, and it is in seconds: with the current time, two commands run one after the other could
 * share a genesis hash, and the second would take the records the first saved for its own chain's. It is
 * in the past, so that no block is older than its genesis, and `startChain` mines a block over it.
 */
function freshGenesisTimestamp(): bigint {
	return BigInt(Math.floor(Date.now() / 1000) - randomInt(TEN_YEARS_IN_SECONDS));
}

/** One account of a genesis alloc map, as forge's `vm.loadAllocs` reads it. */
export type AllocAccount = {
	balance: `0x${string}`;
	nonce: `0x${string}`;
	code: `0x${string}`;
	storage: Record<`0x${string}`, `0x${string}`>;
};

/** A chain's state. The map holds no block, so the head comes with it, for `vm.roll` and `vm.warp`. */
export type InProcessChainState = {
	/** Every account, by address: written as JSON, it is what `vm.loadAllocs` reads. */
	allocs: Record<`0x${string}`, AllocAccount>;
	blockNumber: bigint;
	timestamp: bigint;
};

export type InProcessChain = {
	/** Hand it to a run (`{provider, environment}`), and use it afterwards. */
	provider: Provider;
	dumpState(): Promise<InProcessChainState>;
	/** Release the chain. Nothing is left running without it, but its memory stays while it is referenced. */
	close(): Promise<void>;
};

export type InProcessChainOptions = {
	/** Defaults to 31337. */
	chainId?: number;
	/**
	 * The accounts the chain holds and funds, in the shape of the `localAccounts` of an environment: give
	 * it the ones the environment you run declares. Defaults to anvil's ten.
	 */
	localAccounts?: LocalAccountsUserConfig | null;
	/** How a configuration variable in `localAccounts` is read. Defaults to what a run does. */
	resolveConfigurationVariable?: ConfigurationVariableResolver;
};

/**
 * Create the chain a `memory` run gets, to run the deploy scripts of an environment of any name on it,
 * to go on using it after them, or to export its state. It needs the packages `webevm`,
 * `@webevm/devnode` and `evm2-wasm`, and throws `InProcessChainUnavailableError` without them.
 */
export async function createInProcessChain(options: InProcessChainOptions = {}): Promise<InProcessChain> {
	assertInProcessChainAvailable();
	const {chainId = IN_PROCESS_CHAIN_ID, localAccounts} = options;
	const accounts = await resolveLocalAccountKeys(
		resolveConfig({chains: {[chainId]: {localAccounts}}}),
		{environmentName: 'memory', chainId},
		options.resolveConfigurationVariable ?? createConfigurationVariableResolver(createNodePromptExecutor()),
	);
	if (accounts && 'problem' in accounts) {
		throw new Error(`The \`localAccounts\` of the in-process chain cannot be used: ${accounts.problem}.`);
	}
	return startChain({chainId, privateKeys: accounts?.keys});
}

async function startChain(options: {chainId: number; privateKeys?: readonly string[]}): Promise<InProcessChain> {
	const [{createDevNode, toAllocs}, {createEvm2Engine}, wasm] = await Promise.all([
		import('@webevm/devnode'),
		import('webevm/evm2'),
		compileEngine(),
	]);
	const node = await createDevNode({
		chainId: options.chainId,
		engine: await createEvm2Engine({wasm}),
		miningConfig: {type: 'auto'},
		genesisTimestamp: freshGenesisTimestamp(),
		impersonation: true,
		// absent, devnode's own: anvil's ten
		...(options.privateKeys && {accounts: options.privateKeys}),
	});
	// Until a block is mined, `latest` is the genesis: a script computing a deadline from it would get one
	// years in the past.
	await node.mine();
	const provider = {
		request: (args: {method: string; params?: unknown}) => node.request(args as never),
	} as Provider;
	return {
		provider,
		async dumpState() {
			const allocs = toAllocs(await node.dumpState()) as InProcessChainState['allocs'];
			const head = (await provider.request({method: 'eth_getBlockByNumber', params: ['latest', false]}))!;
			return {allocs, blockNumber: BigInt(head.number!), timestamp: BigInt(head.timestamp)};
		},
		close: () => node.dispose(),
	};
}

/**
 * `resolve`, asked once per variable, whatever it answered: the chain and the run read the same secrets,
 * and a keystore may ask the user for a password each time.
 */
function askingOnce(resolve: ConfigurationVariableResolver): ConfigurationVariableResolver {
	const answers = new Map<string, Promise<string | undefined>>();
	return async (name) => {
		const answer = answers.get(name) ?? Promise.resolve(resolve(name));
		answers.set(name, answer);
		return answer;
	};
}

/**
 * The run parameters with a chain of its own as the provider, when the run is `memory` (named so, or
 * with no environment) and nothing says where to connect: no provider, and no endpoint in the
 * `overrides` of that environment. Any other run is returned as it is, a fork of a network called
 * `memory` included.
 *
 * The chain holds the environment's `localAccounts`, funded, else anvil's accounts.
 */
export async function withInProcessChain<P extends ExecutionParams>(
	executionParams: P,
	config: ResolvedUserConfig,
): Promise<P> {
	const {name, fork} = getEnvironmentName(executionParams);
	const environment = config.environments?.[name];
	if (executionParams.provider || fork || name !== 'memory' || environment?.overrides?.rpcUrl) {
		return executionParams;
	}
	// before a secret is read: reading one may ask the user for a password
	assertInProcessChainAvailable();
	const chainId = environment?.chain ?? IN_PROCESS_CHAIN_ID;
	const resolveConfigurationVariable =
		executionParams.resolveConfigurationVariable && askingOnce(executionParams.resolveConfigurationVariable);
	const accounts = await resolveLocalAccountKeys(
		config,
		{environmentName: name, chainId},
		resolveConfigurationVariable,
	);
	const {provider} = await startChain({
		chainId,
		// a declaration that cannot be used is the run's to report
		privateKeys: accounts && 'keys' in accounts ? accounts.keys : undefined,
	});
	return {...executionParams, resolveConfigurationVariable, provider};
}
