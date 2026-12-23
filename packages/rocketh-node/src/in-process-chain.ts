import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import type {ConfigurationVariableResolver, ExecutionParams, ResolvedUserConfig} from '@rocketh/core/types';
import {getEnvironmentName, resolveLocalAccountKeys} from 'rocketh';

/**
 * The chain a `memory` run gets when nothing says where to connect: webevm on the evm2 engine, in
 * this process (ADR 0031). Its packages are OPTIONAL peer dependencies, so they are only ever reached
 * from inside `createChain`, and no exported type here may name one of theirs.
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
				`Or run against a node: name another environment, or give this one an endpoint in ` +
				`\`environments.memory.overrides.rpcUrl\` of the rocketh config.`,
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

const usedGenesisTimestamps = new Set<bigint>();

/**
 * A genesis timestamp no other chain of this process has. It is all that tells two genesis blocks
 * apart, and it is in seconds: two chains made within one would share a genesis hash, and records
 * saved from the first would be taken for the second's. It goes back rather than forward, so that no
 * block is older than its genesis.
 */
function freshGenesisTimestamp(): bigint {
	let timestamp = BigInt(Math.floor(Date.now() / 1000));
	while (usedGenesisTimestamps.has(timestamp)) {
		timestamp--;
	}
	usedGenesisTimestamps.add(timestamp);
	return timestamp;
}

async function createChain(options: {chainId: number; privateKeys?: readonly string[]}): Promise<Provider> {
	const [{createDevNode}, {createEvm2Engine}, wasm] = await Promise.all([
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
	return {request: (args: {method: string; params?: unknown}) => node.request(args as never)} as Provider;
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
	const privateKeys = await resolveLocalAccountKeys(
		config,
		{environmentName: name, chainId},
		resolveConfigurationVariable,
	);
	return {...executionParams, resolveConfigurationVariable, provider: await createChain({chainId, privateKeys})};
}
