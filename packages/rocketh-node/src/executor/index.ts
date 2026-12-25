import 'tsx';
import fs from 'node:fs';
import path from 'node:path';
import {
	type Environment,
	type ExecutionParams,
	type ResolvedExecutionParams,
	type UnknownDeployments,
	type UnresolvedNetworkSpecificData,
	type UnresolvedUnknownNamedAccounts,
	type DeployScriptModule,
	type EnhancedEnvironment,
	type ResolvedUserConfig,
	type ConfigOverrides,
	type UserConfig,
	type ChainInfo,
	type ChainUserConfig,
	Chains,
} from '@rocketh/core/types';
import {
	resolveConfig,
	resolveExecutionParams,
	getEnvironmentName,
	getChainIdForEnvironment,
	createExecutor,
	loadDeploymentsFromStore,
	loadEnvironmentFromStore,
	askingVariablesOnce,
} from 'rocketh';
import {enhanceEnvIfNeeded} from '@rocketh/core/environment';
import {traverseMultipleDirectory} from '../utils/fs.js';
import {createFSDeploymentStore} from '../environment/deployment-store.js';
import {createNodePromptExecutor} from '../environment/prompt.js';
import {createConfigurationVariableResolver} from '../environment/configuration-variables.js';
import type {NodeExecutionParams} from '../execution-params.js';
import {withInProcessChain} from '../in-process-chain.js';
import {writeCapturedTransactions} from './write-transactions.js';
import {
	reportExportsSkippedAfterFailedRun,
	runExportStep,
	validateConfiguredExports,
	validateRunExportRequests,
} from '../run-export.js';
import {logs} from 'named-logs';
import {chainById} from '../environment/chains.js';

const logger = logs('@rocketh/node');

// used by users
export function setupEnvironmentFromFiles<
	Extensions extends Record<string, (env: Environment<any, any, any>) => any> = {},
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(extensions: Extensions) {
	async function loadAndExecuteDeploymentsWithExtensions<
		Extra extends Record<string, unknown> = Record<string, unknown>,
		ArgumentsType = undefined,
	>(
		// the EXECUTE entry points take the node-local parameters, since only a run that executes
		//  scripts has transactions to write (see `NodeExecutionParams`)
		executionParams: NodeExecutionParams<Extra>,
		args?: ArgumentsType,
	): Promise<EnhancedEnvironment<NamedAccounts, Data, UnknownDeployments, Extensions>> {
		const env = await loadAndExecuteDeploymentsFromFiles<NamedAccounts, Data, ArgumentsType, Extra>(
			executionParams,
			args,
		);
		return enhanceEnvIfNeeded(env, extensions);
	}

	async function loadAndExecuteDeploymentsWithExtensionsWithConfig<
		Extra extends Record<string, unknown> = Record<string, unknown>,
		ArgumentsType = undefined,
	>(
		executionParams: NodeExecutionParams<Extra>,
		config: UserConfig<NamedAccounts, Data>,
		args?: ArgumentsType,
	): Promise<EnhancedEnvironment<NamedAccounts, Data, UnknownDeployments, Extensions>> {
		const env = await loadAndExecuteDeploymentsFromFilesWithSpecificConfig<NamedAccounts, Data, ArgumentsType, Extra>(
			executionParams,
			config,
			args,
		);
		return enhanceEnvIfNeeded(env, extensions);
	}

	async function loadEnvironmentWithExtensions(
		executionParams: ExecutionParams<Extra>,
	): Promise<EnhancedEnvironment<NamedAccounts, Data, UnknownDeployments, Extensions>> {
		const env = await loadEnvironmentFromFiles<NamedAccounts, Data, Extra>(executionParams);
		return enhanceEnvIfNeeded(env, extensions);
	}

	async function loadEnvironmentWithExtensionsWithConfig(
		executionParams: ExecutionParams<Extra>,
		config: UserConfig<NamedAccounts, Data>,
	): Promise<EnhancedEnvironment<NamedAccounts, Data, UnknownDeployments, Extensions>> {
		const env = await loadEnvironmentFromFilesWithSpecificConfig<NamedAccounts, Data, Extra>(executionParams, config);
		return enhanceEnvIfNeeded(env, extensions);
	}

	return {
		loadAndExecuteDeploymentsFromFiles: loadAndExecuteDeploymentsWithExtensions,
		loadEnvironmentFromFiles: loadEnvironmentWithExtensions,
		loadEnvironmentFromFilesWithConfig: loadEnvironmentWithExtensionsWithConfig,
		loadAndExecuteDeploymentsFromFilesWithConfig: loadAndExecuteDeploymentsWithExtensionsWithConfig,
	};
}

type Mutable<T> = {
	-readonly [K in keyof T]: T[K];
};

async function readConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
>(): Promise<UserConfig<NamedAccounts, Data>> {
	type ConfigFile = UserConfig<NamedAccounts, Data>;
	let configFile: ConfigFile | undefined;

	let tsVersion: string | undefined;
	let jsVersion: string | undefined;

	if (typeof process !== 'undefined') {
		const listOfFileToTryForTS = [
			path.join(process.cwd(), 'rocketh.ts'),
			path.join(process.cwd(), 'rocketh', 'config.ts'),
		];
		for (const filepath of listOfFileToTryForTS) {
			if (fs.existsSync(filepath)) {
				tsVersion = `file://${filepath}`;
				break;
			}
		}
		const listOfFileToTryForJS = [
			path.join(process.cwd(), 'rocketh.js'),
			path.join(process.cwd(), 'rocketh', 'config.js'),
		];
		for (const filepath of listOfFileToTryForJS) {
			if (fs.existsSync(filepath)) {
				jsVersion = `file://${filepath}`;
				break;
			}
		}
	}
	const existingConfigs = [tsVersion, jsVersion].filter(Boolean).length;

	// console.log({tsFilePath, tsVersionExists, existingConfigs});

	// Throw error if multiple config files exist
	if (existingConfigs > 1) {
		throw new Error('Multiple configuration files found. Please use only one of: rocketh.ts, rocketh.js');
	}
	if (tsVersion) {
		const moduleLoaded = await import(tsVersion);
		configFile = moduleLoaded.config;
		// console.log({tsVersionExists: configFile});
		// if ((configFile as any).default) {
		// 	configFile = (configFile as any).default as ConfigFile;
		// 	if ((configFile as any).default) {
		// 		logger.warn(`double default...`);
		// 		configFile = (configFile as any).default as ConfigFile;
		// 	}
		// }
	} else if (jsVersion) {
		const moduleLoaded = await import(jsVersion);
		configFile = moduleLoaded.config;
	}

	// The configured exports (`export`) are refused HERE, when the config is loaded, so a typo in an
	//  extension fails before any run (and before `rocketh-export` or any other reader proceeds on a
	//  config that cannot be honoured), not after the deployment went out.
	validateConfiguredExports(configFile?.export);

	const newChainConfigs: Mutable<Chains> = {};

	const includeDefaultRPCUrlsInChainInfos = configFile?.includeDefaultRPCUrlsInChainInfos === true;

	// The ids to produce an entry for: viem's registry PLUS every id the user declared.
	// The second half is not optional. `chains` is REPLACED by this map below, so an id viem
	// does not know (a private chain, a custom rollup) used to be dropped from the config
	// outright: not just its `info`, but its `rpcUrl`, `tags`, `deterministicDeployment`,
	// `onUnknownSigner`, `confirmationsRequired`, all of it. The run then either fell back to
	// placeholder chain metadata or died with `has no rpc url provided nor any provider to use`,
	// for a chain the user had declared correctly.
	const chainIds = new Set<number>(
		[...Object.keys(chainById), ...Object.keys(configFile?.chains ?? {})]
			.map((v) => parseInt(v))
			.filter((v) => Number.isInteger(v)),
	);
	for (const chainId of chainIds) {
		newChainConfigs[chainId] = mergeChainConfig(
			// TODO what do we do about further info?
			//  for now, we just take the first one
			// `undefined` for a user-declared id viem has never heard of.
			chainById[chainId]?.[0],
			configFile?.chains?.[chainId],
			includeDefaultRPCUrlsInChainInfos,
		);
	}

	// NOTE: environments are NOT auto-populated from viem's chain registry, and deliberately so.
	// Doing it (turning every canonical chain name into a ready-made environment) was tried and
	// abandoned: each injected environment carries viem's PUBLIC default rpc, those endpoints go
	// stale and stop answering, and the url does not stay put: `@rocketh/export` serializes chain
	// info into frontend builds, so a dead public endpoint ended up shipped inside a web app.
	// `includeDefaultRPCUrlsInChainInfos` (default off, see `mergeChainConfig`) is the other half
	// of that same lesson. An environment therefore stays explicit: the user names it and says
	// which chain it is. See `docs/adr/0010-environments-stay-explicit.md`.
	const config: UserConfig<NamedAccounts, Data> = configFile
		? {...configFile, chains: newChainConfigs}
		: {chains: newChainConfigs};

	return config;
}

/**
 * Merge viem's default chain info with the user's chain config for one chain.
 *
 * Chain metadata (name, nativeCurrency, multicall3, explorers, ...) is always
 * taken from viem, with the user's `info` layered on top.
 *
 * By default, viem's public default RPC (e.g. https://<id>.rpc.thirdweb.com) is
 * NOT included in the resulting `info.rpcUrls`: such an endpoint is
 * rate-limited, can disappear, and would get baked into serialized chain info
 * (frontend exports, wallet "add network" data). Only an rpc url set explicitly
 * in the config ends up in `info.rpcUrls`; the required `default` entry is kept
 * (empty) to preserve the shape. Pass `includeDefaultRPCUrls = true` to restore
 * the old behavior of including viem's default there.
 *
 * Regardless of that flag, viem's default rpc is still exposed to the deploy
 * path via the top-level `rpcUrl` (unless the user set one), so deploying keeps
 * working with zero config while the default is never serialized into `info`.
 *
 * `defaultInfo` is `undefined` for a chain id viem does not know, which is the
 * only kind of chain the user must describe themselves.
 */
export function mergeChainConfig(
	defaultInfo: ChainInfo | undefined,
	existingConfig: ChainUserConfig | undefined,
	includeDefaultRPCUrls: boolean,
): ChainUserConfig {
	// Nothing from viem to layer under: this chain is one only the user knows about, so their
	// config IS the whole truth and passes through untouched.
	//
	// `info` deliberately stays ABSENT when they did not supply one, instead of becoming `{}`:
	// an empty object is a TRUTHY `info`, which would satisfy the `!chainConfig?.info` check in
	// `getChainConfigFromUserConfig` and defeat its placeholder fallback, yielding chain info
	// with no id, name or nativeCurrency rather than the clearly-labelled 'unknown' placeholder.
	if (!defaultInfo) {
		return existingConfig ?? {};
	}

	const mergedInfo: ChainInfo = {
		...defaultInfo,
		...existingConfig?.info,
	};

	if (!includeDefaultRPCUrls) {
		mergedInfo.rpcUrls = existingConfig?.info?.rpcUrls ?? {default: {http: []}};
	}

	const viemDefaultRpc = defaultInfo?.rpcUrls?.default?.http?.[0];
	const rpcUrl = existingConfig?.rpcUrl ?? viemDefaultRpc;

	return {
		...existingConfig,
		...(rpcUrl ? {rpcUrl} : {}),
		info: mergedInfo,
	};
}

// used by @rocketh/export, @rocketh/verifier, @rocketh/doc
export async function readAndResolveConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
>(overrides?: ConfigOverrides): Promise<ResolvedUserConfig<NamedAccounts, Data>> {
	const configFile = await readConfig();
	return resolveConfig(configFile, overrides);
}

const deploymentStore = createFSDeploymentStore();
// The LAST-RESORT default prompt, built once at import. Both entry points below now put a
// per-call prompt on the run parameters, which wins over this one, so it is reached only by
// a caller that goes straight to `executor.executeDeployScriptModules` with no prompt of its
// own. It is kept rather than removed so that path still has a prompt at all.
const promptExecutor = createNodePromptExecutor();
const executor = createExecutor(deploymentStore, promptExecutor);

/**
 * The run parameters with what the Node runtime can do and core cannot: ask a human, and look up a
 * configuration variable. Whatever the caller supplies wins.
 */
function withNodeCapabilities<P extends ExecutionParams>(executionParams: P): P {
	const promptExecutor = executionParams.promptExecutor ?? createNodePromptExecutor();
	return askingVariablesOnce({
		...executionParams,
		promptExecutor,
		// One per run, since it remembers the password it was given.
		resolveConfigurationVariable:
			executionParams.resolveConfigurationVariable ?? createConfigurationVariableResolver(promptExecutor),
	});
}

// used by @rocketh/export, @rocketh/verifier, @rocketh/doc
export function loadDeploymentsFromFiles(
	deploymentsPath: string,
	networkName: string,
	onlyABIAndAddress?: boolean,
	expectedChain?: {chainId: string; genesisHash?: `0x${string}`; deleteDeploymentsIfDifferentGenesisHash?: boolean},
): Promise<{
	deployments: UnknownDeployments;
	migrations: Record<string, number>;
	chainId?: string;
	genesisHash?: `0x${string}`;
}> {
	return loadDeploymentsFromStore(deploymentStore, deploymentsPath, networkName, onlyABIAndAddress, expectedChain);
}

// used by hardhat-deploy
export async function loadEnvironmentFromFiles<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(executionParams: ExecutionParams<Extra>): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	const config = await readConfig<NamedAccounts, Data>();
	return loadEnvironmentFromFilesWithSpecificConfig(executionParams, config);
}

async function loadEnvironmentFromFilesWithSpecificConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(
	executionParams: ExecutionParams<Extra>,
	config: UserConfig<NamedAccounts, Data>,
): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	// This is the path hardhat-deploy takes, and it never goes through the executor — so this
	// is where the Node runtime's prompt has to join the run parameters, or a hardhat user
	// would be pinned to the non-interactive policy forever (ADR 0007). A caller-supplied
	// prompt wins, so a test (or an embedder with its own UI) can substitute one.
	//
	// Built PER CALL rather than reusing the module-level one, so the text ability reflects
	// the stdin of the run being loaded rather than whatever stdin looked like when this
	// module was first imported. `createNodePromptExecutor` supplies that ability only on a
	// TTY, so a hardhat-deploy run in CI arrives with no text capability and the policy
	// degrades to `throw` instead of asking a prompt nobody can answer.
	const params = await withInProcessChain(
		withNodeCapabilities(executionParams),
		resolveConfig(config, executionParams.config),
	);
	return loadEnvironmentFromStore(config, params, deploymentStore);
}

// used by hardhat-deploy
export async function loadAndExecuteDeploymentsFromFiles<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsType = undefined,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(
	executionParams: NodeExecutionParams<Extra>,
	args?: ArgumentsType,
): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	const config = await readConfig<NamedAccounts, Data>();

	return loadAndExecuteDeploymentsFromFilesWithSpecificConfig<NamedAccounts, Data, ArgumentsType, Extra>(
		executionParams,
		config,
		args,
	);
}

async function loadAndExecuteDeploymentsFromFilesWithSpecificConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsType = undefined,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(
	executionParams: NodeExecutionParams<Extra>,
	config: UserConfig<NamedAccounts, Data>,
	args?: ArgumentsType,
): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	// The prompt is built PER CALL here, matching the environment-only loader below, so both
	// entry points into `@rocketh/node` decide the text capability from the stdin of the RUN
	// rather than from stdin at import time. The module-level `promptExecutor` handed to
	// `createExecutor` remains as the last-resort default; a caller-supplied one still wins
	// over both (`ExecutionParams.promptExecutor` beats the executor's default — the ratified
	// precedence in `prompt-capability-on-the-environment`), which is what lets a test inject
	// its own. Before this, the two paths agreed only by coincidence: a process's stdin does
	// not usually become a terminal later, but an embedder that imports this module and runs
	// deployments in-process could observe one capability on the environment path and another
	// on the execute path, for the same stdin.
	executionParams = withNodeCapabilities(executionParams);
	// An export path the writer would refuse is refused NOW, before anything is read or sent, so a
	//  typo in an extension does not surface only after the deployments went out.
	validateRunExportRequests(executionParams.export);
	// Already checked by `readConfig` for a config FILE; checked again for a config passed in directly.
	validateConfiguredExports(config.export);
	const userConfig = await resolveConfig<NamedAccounts, Data>(config, executionParams.config);

	let env: Environment<NamedAccounts, Data, UnknownDeployments>;
	try {
		const params = await withInProcessChain(executionParams, userConfig);
		const {name: environmentName} = getEnvironmentName(params);
		const chainId = await getChainIdForEnvironment(userConfig, environmentName, params);
		const resolvedExecutionParams = resolveExecutionParams(userConfig, params, chainId);

		env = await _executeDeployScriptsFromFiles<NamedAccounts, Data, ArgumentsType>(
			userConfig,
			resolvedExecutionParams,
			args,
		);
	} catch (err) {
		// The run's own error still propagates, unchanged: this only says why no export was written.
		reportExportsSkippedAfterFailedRun(executionParams.export, undefined, {
			configured: userConfig.export,
			notSaving: executionParams.saveDeployments === false,
		});
		throw err;
	}

	// THE FILE SINK, and its whole lifecycle: written ONCE, at the END, only on SUCCESS.
	//
	// Here rather than in the bin script because `cli.ts` does not await the run (it ends with a
	//  bare call), so nothing there ever holds the returned environment. Here rather than deeper in
	//  core because only this package may touch a filesystem (ADR 0002).
	//
	// "Only on success" then costs nothing to enforce: a throw from the scripts propagates PAST
	//  this line, so a failed run writes nothing and leaves any previous file at that path exactly
	//  as it found it. That is the point rather than an accident: on a fork or a memory node
	//  nothing real happened, so a half-finished run has not produced a smaller truth but a
	//  misleading one, and an operator who executes a partial batch sends a subset of the work
	//  believing it is the whole.
	//
	// Note the asymmetry it does NOT resolve: the flag is not gated on the run mode, so on a run
	//  against a REAL network a mid-run throw means transactions really were sent and no file is
	//  written. Recovering from that is what rocketh's pending-transaction records are for.
	if (executionParams.writeTransactions !== undefined) {
		writeCapturedTransactions(executionParams.writeTransactions, env.capturedTransactions);
	}

	// THE EXPORT STEP (the config's `export` entries, then `--export` and `--export-all`), for the same reasons as the sink above: once, at the
	//  end, only on success (a run that threw never gets here, and said so in the `catch` above). Unlike the sink it
	//  IS gated on the run mode: it publishes addresses, and a fork's or an unsaved run's are not
	//  deployments anyone should ship (see `runExportStep`). After the sink, so a failed export never
	//  costs the run its transactions file.
	await runExportStep({config: userConfig, env, requests: executionParams.export});

	return env;
}

// TODO: remove this function or export it in index.ts
async function executeDeployScriptsFromFiles<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsType = undefined,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(
	userConfig: UserConfig,
	executionParams?: ExecutionParams<Extra>,
	args?: ArgumentsType,
): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	executionParams = executionParams || {};
	const resolveduserConfig = resolveConfig<NamedAccounts, Data>(userConfig, executionParams.config);
	const {name: environmentName, fork} = getEnvironmentName(executionParams);
	const chainId = await getChainIdForEnvironment(resolveduserConfig, environmentName, executionParams);
	const resolvedExecutionParams = resolveExecutionParams(resolveduserConfig, executionParams, chainId);
	return _executeDeployScriptsFromFiles<NamedAccounts, Data, ArgumentsType>(
		resolveduserConfig,
		resolvedExecutionParams,
		args,
	);
}

async function _executeDeployScriptsFromFiles<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsType = undefined,
>(
	userConfig: ResolvedUserConfig<NamedAccounts, Data>,
	resolvedExecutionParams: ResolvedExecutionParams,
	args?: ArgumentsType,
): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	let filepaths;
	filepaths = traverseMultipleDirectory(resolvedExecutionParams.scripts);
	filepaths = filepaths
		.filter((v) => !path.basename(v).startsWith('_'))
		.sort((a: string, b: string) => {
			if (a < b) {
				return -1;
			}
			if (a > b) {
				return 1;
			}
			return 0;
		});

	const moduleObjects: {id: string; module: DeployScriptModule<NamedAccounts, Data, ArgumentsType>}[] = [];
	for (const filepath of filepaths) {
		const scriptFilePath = path.resolve(filepath);
		let scriptModule: DeployScriptModule<NamedAccounts, Data, ArgumentsType>;
		try {
			scriptModule = await import(`file://${scriptFilePath}`);

			// console.log({
			// 	scriptFilePath,
			// 	scriptModule,
			// });
			if ((scriptModule as any).default) {
				scriptModule = (scriptModule as any).default as DeployScriptModule<NamedAccounts, Data, ArgumentsType>;
				if ((scriptModule as any).default) {
					logger.warn(`double default...`);
					scriptModule = (scriptModule as any).default as DeployScriptModule<NamedAccounts, Data, ArgumentsType>;
				}
			}
			moduleObjects.push({id: scriptFilePath, module: scriptModule});
		} catch (e) {
			logger.error(`could not import ${filepath}`);
			throw e;
		}
	}

	return executor.executeDeployScriptModules<NamedAccounts, Data, ArgumentsType>(
		moduleObjects,
		userConfig,
		resolvedExecutionParams,
		args,
	);
}
