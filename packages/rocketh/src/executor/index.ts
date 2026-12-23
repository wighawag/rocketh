import type {EIP1193CoreProvider} from 'eip-1193';

import type {
	Environment,
	ExecutionParams,
	ResolvedExecutionParams,
	UnknownDeployments,
	UnresolvedNetworkSpecificData,
	UnresolvedUnknownNamedAccounts,
	DeployScriptModule,
	EnhancedDeployScriptFunction,
	EnhancedEnvironment,
	ResolvedUserConfig,
	ConfigOverrides,
	ForkDescriptor,
	UserConfig,
	PromptExecutor,
	DeploymentStore,
	ModuleObject,
	ChainInfo,
	ChainUserConfig,
	ConfirmationDecision,
	ResolvedRetryConfig,
} from '@rocketh/core/types';
import {withEnvironment} from '@rocketh/core/environment';

import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import {createEnvironment} from '../environment/index.js';
import {formatEther, getRoughGasPriceEstimate} from '../utils/eth.js';
import {logger, spin} from '../internal/logging.js';
import {rememberEndpoint} from '../internal/endpoints.js';
import {getChainConfigFromUserConfig, getChainSemanticsFromUserConfig} from '../environment/chains.js';
import {resolveLocalAccountsDeclaration} from '../environment/localAccounts.js';
import {DECLARED_LOCAL_DEV_CHAIN_IDS} from '../environment/dev-chain-id.js';
import {devRunConfigurationChainId, isDevNodeChainId, isDevRun} from '../environment/dev-run.js';

/**
 * Setup function that creates the execute function for deploy scripts. It allow to specify a set of functions that will be available in the environment.
 *
 * @param functions - An object of utility functions that expect Environment as their first parameter
 * @returns An execute function that provides an enhanced environment with curried functions
 *
 * @example
 * ```typescript
 * const functions = {
 *   deploy: (env: Environment) => ((contractName: string, args: any[]) => Promise<void>),
 *   verify: (env: Environment) => ((address: string) => Promise<boolean>)
 * };
 *
 * const {deployScript} = setup(functions);
 *
 * export default deployScript(async (env, args) => {
 *   // env now includes both the original environment AND the curried functions
 *   await env.deploy('MyContract', []); // No need to pass env
 *   await env.verify('0x123...'); // No need to pass env
 *
 *   // Original environment properties are still available
 *   console.log(env.name);
 *   const deployment = env.get('MyContract');
 * }, { tags: ['deploy'] });
 * ```
 */
export function setupDeployScripts<
	Extensions extends Record<string, (env: Environment<any, any, any>) => any> = {},
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(
	extensions: Extensions,
): {
	deployScript<ArgumentsType = undefined>(
		callback: EnhancedDeployScriptFunction<NamedAccounts, Data, ArgumentsType, Deployments, Extensions>,
		options: {tags?: string[]; dependencies?: string[]; id?: string; runAtTheEnd?: boolean},
	): DeployScriptModule<NamedAccounts, Data, ArgumentsType, Deployments, Extra>;
} {
	function enhancedExecute<ArgumentsType = undefined>(
		callback: EnhancedDeployScriptFunction<NamedAccounts, Data, ArgumentsType, Deployments, Extensions>,
		options: {tags?: string[]; dependencies?: string[]; id?: string; runAtTheEnd?: boolean},
	): DeployScriptModule<NamedAccounts, Data, ArgumentsType, Deployments, Extra> {
		const scriptModule: DeployScriptModule<NamedAccounts, Data, ArgumentsType, Deployments, Extra> = (
			env: Environment<NamedAccounts, Data, Deployments, Extra>,
			args?: ArgumentsType,
		) => {
			// Create the enhanced environment by combining the original environment with extensions
			const curriedFunctions = withEnvironment(env, extensions);
			const enhancedEnv = Object.assign(
				Object.create(Object.getPrototypeOf(env)),
				env,
				curriedFunctions,
			) as EnhancedEnvironment<NamedAccounts, Data, Deployments, Extensions, Extra>;

			return callback(enhancedEnv, args);
		};

		scriptModule.tags = options.tags;
		scriptModule.dependencies = options.dependencies;
		scriptModule.id = options.id;
		scriptModule.runAtTheEnd = options.runAtTheEnd;

		return scriptModule;
	}

	return {
		deployScript: enhancedExecute,
	};
}

export function resolveConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
>(configFile: UserConfig, overrides?: ConfigOverrides): ResolvedUserConfig<NamedAccounts, Data> {
	const {retry: _retry, ...configWithoutRetry} = configFile as UserConfig<NamedAccounts, Data>;
	const config: ResolvedUserConfig<NamedAccounts, Data> = {
		deployments: 'deployments',
		defaultPollingInterval: 1,
		retry: {...{maxRetries: 3, delay: 1000}, ...(_retry || {})} as ResolvedRetryConfig,
		...configWithoutRetry,
		scripts: configFile?.scripts
			? typeof configFile.scripts === 'string'
				? [configFile.scripts]
				: configFile.scripts.length == 0
					? ['deploy']
					: configFile.scripts
			: ['deploy'],
	};

	if (overrides) {
		for (const key of Object.keys(overrides)) {
			if ((overrides as any)[key] !== undefined) {
				(config as any)[key] = (overrides as any)[key];
			}
		}
	}

	return config;
}

/**
 * Where a local node listens when nobody said otherwise: the address anvil and `hardhat node`
 * both default to. It is the endpoint a FORK run dials with no fork configuration at all, which
 * is what keeps the zero-configuration case working, and it is a stated default here rather than
 * the coincidence it used to be (it arrived through viem's `hardhat` chain entry in
 * `chains[31337]`, a bucket that describes the user's own dev node rather than their fork).
 *
 * Named for the LOCAL NODE, not the fork: `fork` in a name is ambiguous across three parts of
 * speech, and a `FORK_RPC_URL` would read as the url to fork FROM, which is the one thing this
 * is not (see the naming section of ADR 0014).
 */
export const CONVENTIONAL_LOCAL_RPC_URL = 'http://127.0.0.1:8545';

/**
 * Where a FORK RUN connects, answered in ONE place because two callers need it.
 *
 * `resolveExecutionParams` uses it to build the run's provider, and `getChainIdForEnvironment`
 * uses it to ask that same node which chain it is. Computed independently the two could drift,
 * and the run would ask one node for its identity and then send transactions to another, which
 * stays invisible until it signs for the wrong chain.
 *
 * Two sources and no more, both of which are known WITHOUT a chain id (that is what makes the
 * discovery in `getChainIdForEnvironment` possible at all): the fork's own layer, else the
 * conventional local endpoint. `chains[<forked id>].rpcUrl` and `environments[<name>].overrides
 * .rpcUrl` are deliberately WITHHELD, the first because it describes the user's own dev node and
 * the second because it is the REAL network's endpoint, which a rehearsal must never dial
 * (ADR 0014 and its endpoint refinement).
 *
 * Named for the fork RUN rather than for the fork: a `getForkRpcUrl` would read as the url to
 * fork FROM, which is the one thing it is not.
 */
export function resolveForkRunEndpoint(config: ResolvedUserConfig, forkedNetworkName: string): string {
	return config?.environments?.[forkedNetworkName]?.whenForked?.rpcUrl ?? CONVENTIONAL_LOCAL_RPC_URL;
}

/**
 * Where a provider-less DEV run connects (ADR 0021), answered in ONE place because two callers
 * need it: `getChainIdForEnvironment` asks this endpoint which chain it is, and
 * `resolveExecutionParams` connects to it, whatever `chains` bucket the answer selects. Computed
 * independently, the two could drift, and a node that answered 1 would be followed by a connection
 * to `chains[1]`'s public endpoint.
 *
 * The non-fork counterpart of {@link resolveForkRunEndpoint}, and like it, known WITHOUT the node's
 * id: it is resolved from the DECLARED id, which must be a dev id (31337 or 1337), so the question
 * is not circular. In order: `environments[<name>].overrides.rpcUrl`, else
 * `chains[<declared>].rpcUrl` (where `@rocketh/node` puts the url viem knows for 31337 and 1337),
 * else `chains[<declared>].info`'s default url. `undefined` when the environment declares no dev
 * id, or when nothing names an endpoint. Falsy values fall through, as in
 * `getChainConfigFromUserConfig`, so an empty `rpcUrl` does not stop the lookup.
 */
export function resolveDevRunEndpoint(config: ResolvedUserConfig, environmentName: string): string | undefined {
	const environmentConfig = config?.environments?.[environmentName];
	const declaredChainId = environmentConfig?.chain;
	if (declaredChainId === undefined || !DECLARED_LOCAL_DEV_CHAIN_IDS.has(declaredChainId)) {
		return undefined;
	}
	const declaredChain = config.chains?.[declaredChainId];
	return (
		environmentConfig?.overrides?.rpcUrl ||
		declaredChain?.rpcUrl ||
		declaredChain?.info?.rpcUrls.default.http[0] ||
		undefined
	);
}

/**
 * Ask a provider-less DEV run's node which chain it is (ADR 0021). Throws naming the endpoint
 * rather than falling back to the declared id, for the reason the fork discovery below gives:
 * falling back is what signed a fresh dev chain's transactions for 31337.
 */
async function askDevNodeForItsChainId(endpoint: string, environmentName: string): Promise<number> {
	let answer: unknown;
	try {
		answer = await new JSONRPCHTTPProvider(endpoint).request({method: 'eth_chainId'});
	} catch (err) {
		throw new Error(
			`Could not reach the node at ${endpoint} to ask which chain environment "${environmentName}" is on. ` +
				`Start the dev node, or name its endpoint in environments.${environmentName}.overrides.rpcUrl or in the ` +
				`rpcUrl of the chain "${environmentName}" declares.`,
			{cause: err},
		);
	}
	const chainId = Number(answer);
	if (!Number.isInteger(chainId) || chainId <= 0) {
		throw new Error(
			`The node at ${endpoint} answered ${JSON.stringify(answer)} when asked which chain environment ` +
				`"${environmentName}" is on, which is not a chain id.`,
		);
	}
	return chainId;
}

/**
 * Ask the node a FORK run attaches to which chain it is, when nobody handed us a provider.
 *
 * For a FORK only: this dials an endpoint resolved WITHOUT a chain id. Off a fork the endpoint
 * comes from `chains[<id>]`, so asking the node first would require already knowing the answer,
 * with one exception, a declared DEV id, whose endpoint comes from the declared side and is asked
 * by `askDevNodeForItsChainId` (ADR 0021).
 *
 * It THROWS rather than falling back to anything when the node does not answer usefully. The only
 * fallback available is `environments[<name>].chain`, and on a fork that value routinely names
 * the SIMULATED network (the docs tell a hardhat user to declare `chain: 1`), so falling back
 * would hand the connected identity a simulated id and every transaction would be signed for a
 * chain the node rejects. A fork run that cannot reach its node can do nothing useful anyway, so
 * the honest outcome is to stop, naming the endpoint that was tried.
 */
async function askForkNodeForItsChainId(endpoint: string, environmentName: string): Promise<number> {
	let answer: unknown;
	try {
		answer = await new JSONRPCHTTPProvider(endpoint).request({method: 'eth_chainId'});
	} catch (err) {
		throw new Error(
			`Could not reach the node at ${endpoint} to ask which chain the fork of "${environmentName}" is connected to. ` +
				`Start the fork node, or name its endpoint in environments.${environmentName}.whenForked.rpcUrl.`,
			{cause: err},
		);
	}
	const chainId = Number(answer);
	if (!Number.isInteger(chainId) || chainId <= 0) {
		throw new Error(
			`The node at ${endpoint} answered ${JSON.stringify(answer)} when asked which chain the fork of ` +
				`"${environmentName}" is connected to, which is not a chain id.`,
		);
	}
	return chainId;
}

// Declaring one of `DECLARED_LOCAL_DEV_CHAIN_IDS` (31337, 1337) says the node is on the operator's
// own machine, which is what lets a chain id mismatch there be a warning instead of a refusal.

/**
 * The chain id the run adopts: the CONNECTED one, the chain the node itself reports.
 *
 * Two things happen here and they are separate. The identity CHECK compares what the environment
 * declares with what the node answers and warns when they disagree. The ADOPTION then picks the
 * node's id whenever a node answered, because that id reaches `env.network.chain.id` and from
 * there the `chainId` field of every transaction rocketh builds, which a node rejects when it is
 * not its own.
 *
 * On a FORK the check is skipped, since a fork is exactly the situation where the two legitimately
 * differ (ADR 0014); the adoption rule is unchanged there, which is the whole point. A node can be
 * asked with NO provider supplied only when its endpoint is known without a chain id: on a fork,
 * and for an environment declaring a dev id (ADR 0021).
 */
export async function getChainIdForEnvironment(
	config: ResolvedUserConfig,
	environmentName: string,
	executionParams: ExecutionParams,
) {
	const provider = executionParams.provider;
	// Derived here rather than taken as a parameter, so every caller (`@rocketh/node`,
	// `@rocketh/web`, `@rocketh/test-utils`, hardhat-deploy) gets the fork-awareness below without
	// changing its call, and none of them can forget to pass it.
	const {fork} = getEnvironmentName(executionParams);

	let declaredChainId: number | undefined;

	if (config?.environments?.[environmentName]?.chain) {
		declaredChainId = config.environments[environmentName].chain;
	}

	// Three ways to reach the node. With a provider the caller already holds the connection
	// (hardhat-deploy always does). Without one, a run can ask only when its endpoint is known
	// WITHOUT the node's chain id, since the endpoint is otherwise read from `chains[<id>]` and the
	// question would be circular. Two such cases, each with ONE function that both asks and then
	// connects: a FORK (`resolveForkRunEndpoint`, ADR 0014), and an environment DECLARING a dev id
	// (`resolveDevRunEndpoint`, ADR 0021: the endpoint comes from the declared side). Any other
	// provider-less run signs for its declared id without asking, as before.
	const devRunEndpoint = !provider && !fork ? resolveDevRunEndpoint(config, environmentName) : undefined;
	const chainIdFromNode = provider
		? Number(await provider.request({method: 'eth_chainId'}))
		: fork
			? await askForkNodeForItsChainId(resolveForkRunEndpoint(config, environmentName), environmentName)
			: devRunEndpoint
				? await askDevNodeForItsChainId(devRunEndpoint, environmentName)
				: undefined;

	// The check asks "is this node the one this environment describes?", and on a FORK that question
	// has no wrong answer: the declared id belongs to the network being SIMULATED while the node
	// reports whichever engine is running. Measured rather than assumed
	// (`work/notes/findings/fork-node-chain-identity-behaviour.md`): anvil forking mainnet reports 1,
	// hardhat reports 31337. Neither is a misconfiguration, so neither earns a notice.
	//
	// The leniency stops at forks, and off one the disagreement is REFUSED, not warned about. The
	// adoption below signs for the node's id, so a warning let a node that lies about its chain
	// (a hostile or merely wrong RPC for a testnet environment answering `1`) collect
	// transactions signed for that chain, valid wherever it is, on keys that are commonly shared
	// across networks. A console warning is also easy to miss in CI.
	//
	// One exception, and it is about WHERE the node is, not about the ids: an environment that
	// declares a local development chain (`DECLARED_LOCAL_DEV_CHAIN_IDS`) is talking to a node on
	// the operator's own machine, and a hostile node there is out of scope (SECURITY.md: anything
	// that presupposes control of the operator's machine). The common case is `anvil --fork-url`
	// used as `localhost`: anvil keeps the FORKED chain's id (the finding above), while the
	// environment, like the project template's, declares 31337. Refusing that protected nothing and
	// broke a routine workflow, so it keeps the old behaviour: say so, then adopt the node's id.
	//
	// A DEV RUN (ADR 0020) is the one disagreement that is not even worth a notice: a dev node may
	// start with a fresh chain id on purpose (`DEV_CHAIN_ID=fresh`), so a browser wallet sees a new
	// chain after a restart, and the run adopting that id is the whole point of the option.
	if (
		!fork &&
		declaredChainId &&
		chainIdFromNode &&
		chainIdFromNode != declaredChainId &&
		!isDevRun(config, declaredChainId, chainIdFromNode)
	) {
		if (DECLARED_LOCAL_DEV_CHAIN_IDS.has(declaredChainId)) {
			// No "declare the other id to silence this" advice, deliberately: declaring `chain: 1` on a
			// local environment would key it to `chains[1]`, public rpcUrl included, which is how a
			// `localhost` run ends up talking to mainnet.
			console.warn(
				`The node reports chainId ${chainIdFromNode}, but environment "${environmentName}" declares the local ` +
					`development chain ${declaredChainId}. Continuing with chain ${chainIdFromNode}: a local node that forks ` +
					`another network (\`anvil --fork-url\`) reports that network's id. If you did not expect this, check ` +
					`which node "${environmentName}" is connected to.`,
			);
		} else {
			throw new Error(
				`The node reports chainId ${chainIdFromNode}, but environment "${environmentName}" declares chain ` +
					`${declaredChainId}. Refusing to continue: every transaction would be signed for chain ` +
					`${chainIdFromNode}.\n` +
					`- If this node is a fork of "${environmentName}", run it as a fork (\`--is-fork\` on the rocketh ` +
					`CLI, \`environment: {fork: '${environmentName}'}\` programmatically, \`HARDHAT_FORK\` with hardhat-deploy).\n` +
					`- Otherwise the endpoint or the declaration is wrong: point "${environmentName}" at a node for chain ` +
					`${declaredChainId}, or, if ${declaredChainId} is not this network's id, correct ` +
					`\`environments.${environmentName}.chain\`.`,
			);
		}
	}

	// The adoption, stated rather than left to whichever value happened to be truthy: the node's id
	// wins whenever a node answered, because it is the only id a transaction can be signed for. The
	// declared id is the fallback for a run with no node to ask at all, which after the discovery
	// above means a NON-fork run with no provider whose environment does not declare a dev id. `||` rather than `??` is load-bearing: it also
	// rejects the `0`/`NaN` a node answering nonsense produces, so that run fails on the error below
	// instead of carrying a meaningless id.
	//
	// The order is the crux on a fork, and it is easy to get backwards: the declared id is routinely
	// the SIMULATED network's (the docs tell a hardhat user to declare `chain: 1` so mainnet's
	// settings are found), so preferring it would put 1 into the `chainId` of every transaction sent
	// to a node reporting 31337.
	const chainIdToReturn = chainIdFromNode || declaredChainId;

	if (chainIdToReturn === undefined) {
		throw new Error(
			`Could not find chainId for environment named "${environmentName}" ${provider ? `` : '(no provider)'}`,
		);
	}

	return chainIdToReturn;
}

export async function getChainIdForExecutionParams(
	config: ResolvedUserConfig,
	executionParams: ExecutionParams,
): Promise<number> {
	const {name: environmentName} = getEnvironmentName(executionParams);

	return getChainIdForEnvironment(config, environmentName, executionParams);
}

/**
 * The environment NAME the run uses (which is the forked network's name on a fork, since a fork
 * reads that network's deployment records), plus the fork DESCRIPTOR when there is one.
 *
 * A run is a fork because of HOW IT WAS INVOKED, so the descriptor exists exactly when the caller
 * passed a `ForkInput`. It used to be `typeof environmentProvided !== 'string'`, which made the
 * default in-memory run (no environment at all) claim to be a fork of nothing.
 *
 * The descriptor built here knows only what the INPUT carried; the chain id declared for the
 * forked network is layered on by `resolveForkDescriptor`, which has the config.
 */
export function getEnvironmentName(executionParams: ExecutionParams): {name: string; fork?: ForkDescriptor} {
	// `network` was an undocumented alias for `environment`, readable only through a cast because it
	// appears in no type. It is REFUSED rather than quietly ignored: ignoring it would turn
	// `{network: 'mainnet'}` into the default in-memory run, so a caller who meant mainnet would get
	// a run that deploys nowhere and says nothing, which is precisely the silent-misbehaviour class
	// the option boundary in `@rocketh/node` was just rebuilt to end. An alias nobody can see in the
	// types is not worth keeping; an actionable error costs one branch.
	if ((executionParams as {network?: unknown}).network !== undefined) {
		throw new Error(
			'`network` is not an execution parameter: use `environment`. It was an undocumented alias for it and has been removed.',
		);
	}
	const environmentProvided = executionParams.environment;
	let environmentName = 'memory';
	let fork: ForkDescriptor | undefined;
	if (environmentProvided) {
		if (typeof environmentProvided === 'string') {
			environmentName = environmentProvided;
		} else if ('fork' in environmentProvided) {
			environmentName = environmentProvided.fork;
			fork =
				environmentProvided.chainId === undefined
					? {networkName: environmentProvided.fork}
					: {networkName: environmentProvided.fork, chainId: environmentProvided.chainId};
		}
	}
	return {name: environmentName, fork};
}

/**
 * The full descriptor for a run: what it simulates, and that network's chain id when it is KNOWN.
 *
 * Two honest sources, in order: supplied with the fork input (the caller has the forked network's
 * own configuration), then declared as `environments[<name>].chain`. There is deliberately no
 * third: the id the run computed from the provider is the CONNECTED chain's, and under hardhat
 * that is the local engine's 31337 while the run simulates mainnet, so adopting it here would
 * make the descriptor assert something nobody established (ADR 0014). Whoever needs a lookup key
 * may fall back to the computed id itself; the descriptor may not claim it.
 */
export function resolveForkDescriptor(
	config: ResolvedUserConfig,
	executionParams: ExecutionParams,
): ForkDescriptor | undefined {
	const {fork} = getEnvironmentName(executionParams);
	if (!fork || fork.chainId !== undefined) {
		return fork;
	}
	const declaredChainId = config?.environments?.[fork.networkName]?.chain;
	return declaredChainId === undefined ? fork : {...fork, chainId: declaredChainId};
}

const RUN_FEE_FIELDS = ['gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas'] as const;

/**
 * The run-level fee defaults (`ExecutionParams.gasPrice` / `maxFeePerGas` / `maxPriorityFeePerGas`),
 * validated, or a throw naming what is wrong. Called by `resolveExecutionParams`, so a bad value
 * stops the run at STARTUP, before any script runs or any transaction is sent, rather than at the
 * first call that would have used it.
 *
 * Refused: a value that is not a non-negative integer (`bigint`; a JavaScript caller can pass
 * anything), and a `gasPrice` together with an EIP-1559 value. The latter is the per-call rule
 * of `resolveTransactionFees` applied to the run: hardhat-deploy v1 silently preferred
 * `--gasprice` over `--maxfee` / `--priorityfee`, rocketh refuses rather than picking one.
 *
 * Exported so a CLI can refuse at its own boundary, before reading config or compiling, with the
 * very same message (the `rocketh` CLI and hardhat-deploy's `deploy` task both do). Only the keys
 * that were set are returned.
 */
export function resolveRunFeeDefaults(executionParameters: Pick<ExecutionParams, (typeof RUN_FEE_FIELDS)[number]>): {
	gasPrice?: bigint;
	maxFeePerGas?: bigint;
	maxPriorityFeePerGas?: bigint;
} {
	for (const field of RUN_FEE_FIELDS) {
		const value: unknown = executionParameters[field];
		if (value !== undefined && (typeof value !== 'bigint' || value < 0n)) {
			throw new Error(
				`run-level fee "${field}" must be a non-negative integer amount in wei (a bigint), got ${typeof value === 'string' ? JSON.stringify(value) : String(value)}.`,
			);
		}
	}
	const {gasPrice, maxFeePerGas, maxPriorityFeePerGas} = executionParameters;
	const eip1559Fields = [
		...(maxFeePerGas !== undefined ? ['"maxFeePerGas"'] : []),
		...(maxPriorityFeePerGas !== undefined ? ['"maxPriorityFeePerGas"'] : []),
	];
	if (gasPrice !== undefined && eip1559Fields.length > 0) {
		throw new Error(
			`run-level fees: "gasPrice" cannot be combined with ${eip1559Fields.join(' and ')}: "gasPrice" prices legacy (type 0) transactions and ${eip1559Fields.join(' and ')} EIP-1559 (type 2) ones. Set one or the other.`,
		);
	}
	return {
		...(gasPrice !== undefined && {gasPrice}),
		...(maxFeePerGas !== undefined && {maxFeePerGas}),
		...(maxPriorityFeePerGas !== undefined && {maxPriorityFeePerGas}),
	};
}

/**
 * REFUSES a fork run that was explicitly asked to save (ADR 0023), or returns nothing.
 *
 * A fork run's environment NAME is the forked network's, because that is the folder it READS
 * (ADR 0014), so saving would write the rehearsal (addresses only the fork node knows, executions
 * only the fork saw) into the live network's own records, where the next real run, an export and a
 * frontend trust them. The fork DEFAULT (`false`, in `resolveExecutionParams`) already keeps an
 * unasked run from doing that; this closes the explicit `saveDeployments: true` that ADR 0014 kept
 * as an escape hatch. The wish behind the hatch (keep a long-lived fork's deployments) is served by
 * declaring that fork as an environment of its own, which is what the message says.
 *
 * Only an explicit `true` is refused: `undefined` (the fork default applies) and `false` pass. A
 * run is a fork exactly when its `environment` is a `ForkInput`, whichever entry point built it.
 *
 * Called by `resolveExecutionParams`, so every caller gets it before any script runs. Exported so
 * an entry point can refuse at its own boundary, before reading config, dialing the node or
 * compiling, with the very same message (the `rocketh` CLI and hardhat-deploy's `deploy` task both
 * do), exactly as `resolveRunFeeDefaults` is.
 */
export function refuseSavingAForkRun(
	executionParameters: Pick<ExecutionParams, 'environment' | 'saveDeployments'>,
): void {
	if (executionParameters.saveDeployments !== true) {
		return;
	}
	const {fork} = getEnvironmentName(executionParameters);
	if (!fork) {
		return;
	}
	const forkedNetworkName = fork.networkName;
	throw new Error(
		`Refusing to save on a fork run: saving was asked for, and this run is a fork of '${forkedNetworkName}', so it ` +
			`would write its rehearsal into the deployment records of '${forkedNetworkName}', the network being simulated.\n` +
			`A fork run never saves: what it deploys exists only on the fork node, and the next real run, an export or a ` +
			`frontend would take it for '${forkedNetworkName}' deployments.\n` +
			`To keep the deployments of a long-lived fork, declare that fork as an environment of its own (for example ` +
			`'${forkedNetworkName}-fork', with the forked chain's id and the fork node's endpoint) and deploy to it as an ` +
			`ordinary run, not as a fork (no --is-fork, no HARDHAT_FORK): its records then live in ` +
			`deployments/${forkedNetworkName}-fork. Otherwise, do not ask a fork run to save.`,
	);
}

/**
 * The run-level fee defaults as a line for the "do you want to proceed" prompt, or `''` when the run
 * set none, so that prompt reads exactly as it did before for such a run.
 */
function describeRunFees(params: Pick<ResolvedExecutionParams, 'gasPrice' | 'maxFeePerGas' | 'maxPriorityFeePerGas'>) {
	const set = RUN_FEE_FIELDS.filter((field) => params[field] !== undefined).map(
		(field) => `${field}: ${formatEther(params[field] as bigint, 'gwei')} gwei`,
	);
	return set.length > 0 ? `run-level fees for every transaction whose call sets none: ${set.join(', ')}\n\n` : '';
}

/**
 * Whether the node a FORK run talks to confirms that it is a fork, asked at the confirmation gate.
 *
 * Core cannot tell `HARDHAT_FORK` from `--is-fork` (both arrive as `{fork: <name>}`), and
 * `whenForked.rpcUrl` can point at a live endpoint by mistake, so a fork is not trusted as one
 * until its node says so. Two methods, either suffices:
 *
 * - `anvil_nodeInfo`: anvil answers a `forkConfig` whose `forkUrl` is the url it forks, and `null`
 *   when it forks nothing (measured on anvil 1.7.1).
 * - `hardhat_metadata`: a Hardhat node, and Hardhat's in-process engine (EDR) behind
 *   `HARDHAT_FORK`, answer a `forkedNetwork` object when forking and leave the key out otherwise
 *   (measured on Hardhat 3.12, EDR 0.15); anvil answers it too, with `null` when not forking.
 *
 * An error, a missing method or any other shape is "not confirmed". Neither method is part of any
 * EIP, so the provider is called through a widened `request`, as `evm_mine` and
 * `hardhat_impersonateAccount` are.
 */
async function nodeConfirmsAFork(provider: EIP1193CoreProvider): Promise<boolean> {
	const request = provider.request as unknown as (args: {method: string; params?: unknown[]}) => Promise<unknown>;
	try {
		const nodeInfo = (await request.call(provider, {method: 'anvil_nodeInfo', params: []})) as {
			forkConfig?: {forkUrl?: unknown} | null;
		} | null;
		const forkUrl = nodeInfo?.forkConfig?.forkUrl;
		if (typeof forkUrl === 'string' && forkUrl !== '') {
			return true;
		}
	} catch (err) {
		logger.debug(`anvil_nodeInfo failed, so it does not confirm a fork: ${err}`);
	}
	try {
		const metadata = (await request.call(provider, {method: 'hardhat_metadata', params: []})) as {
			forkedNetwork?: unknown;
		} | null;
		const forkedNetwork = metadata?.forkedNetwork;
		if (typeof forkedNetwork === 'object' && forkedNetwork !== null) {
			return true;
		}
	} catch (err) {
		logger.debug(`hardhat_metadata failed, so it does not confirm a fork: ${err}`);
	}
	return false;
}

/**
 * The two confirmations a run asks before it starts (before the run, before a reset), from the
 * run's `askBeforeProceeding`, the chain's `confirm` and the defaults.
 *
 * - `askBeforeProceeding` not true (`--skip-prompts`, or a programmatic run that sets nothing):
 *   neither, whatever `confirm` says.
 * - A FORK run: decided by the fork. `environments.<name>.whenForked.confirm` is the ONLY
 *   `confirm` read, taken from `whenForked` directly rather than from the merged chain config:
 *   `chains[<forked id>]` and `overrides` describe the LIVE chain, and `chains[31337]` the local
 *   dev node, none of which is what a fork rehearses. A question it sets to `true` is asked;
 *   every other one resolves to `'unless-verified-fork'`, decided at the gate by asking the node
 *   (`nodeConfirmsAFork`): a node that confirms a fork is not asked anything, one that does not is
 *   asked both, whatever `whenForked.confirm` says, because that is exactly the case where the
 *   user may be wrong about which node the run talks to.
 * - Otherwise `confirm` from the run's configuration bucket (`chains[<bucket>]`, then the
 *   environment's `overrides`, the latter replacing the former as every chain key does), over the
 *   DEFAULT: neither on a dev chain (`isDevNodeChainId` of the id the NODE reports, ADR 0020), both
 *   anywhere else. A key an object leaves out keeps that default.
 *
 * It decides the questions only: the unknown-signer policy is resolved on its own and is never read
 * or changed here.
 */
function resolveConfirmations(
	config: ResolvedUserConfig,
	options: {
		askBeforeProceeding: boolean;
		fork: boolean;
		nodeChainId: number;
		configurationChainId: number;
		overrides: {readonly confirm?: ChainUserConfig['confirm']} | undefined;
		whenForked: {readonly confirm?: ChainUserConfig['confirm']} | undefined;
	},
): {askBeforeRun: ConfirmationDecision; askBeforeReset: ConfirmationDecision} {
	if (!options.askBeforeProceeding) {
		return {askBeforeRun: false, askBeforeReset: false};
	}
	if (options.fork) {
		const whenForkedConfirm = options.whenForked?.confirm;
		const forkDecision = (asked: boolean | undefined): ConfirmationDecision =>
			asked === true ? true : 'unless-verified-fork';
		return typeof whenForkedConfirm === 'boolean'
			? {askBeforeRun: forkDecision(whenForkedConfirm), askBeforeReset: forkDecision(whenForkedConfirm)}
			: {askBeforeRun: forkDecision(whenForkedConfirm?.run), askBeforeReset: forkDecision(whenForkedConfirm?.reset)};
	}
	const askByDefault = !isDevNodeChainId(config, options.nodeChainId);
	const confirm = options.overrides?.confirm ?? config.chains?.[options.configurationChainId]?.confirm;
	if (typeof confirm === 'boolean') {
		return {askBeforeRun: confirm, askBeforeReset: confirm};
	}
	return {
		askBeforeRun: confirm?.run ?? askByDefault,
		askBeforeReset: confirm?.reset ?? askByDefault,
	};
}

export function resolveExecutionParams<Extra extends Record<string, unknown> = Record<string, unknown>>(
	config: ResolvedUserConfig,
	executionParameters: ExecutionParams<Extra>,
	chainId: number,
): ResolvedExecutionParams<Extra> {
	// FIRST, so a bad run-level fee stops the run before anything else is decided or sent.
	const runFees = resolveRunFeeDefaults(executionParameters);
	// Also FIRST: a fork run asked to save is a contradiction between two run parameters, known in
	//  full before anything is decided, and refused before any script runs (ADR 0023).
	refuseSavingAForkRun(executionParameters);
	const {name: environmentName} = getEnvironmentName(executionParameters);
	const fork = resolveForkDescriptor(config, executionParameters);
	const environmentConfig = config?.environments?.[environmentName];

	// The fork's OWN layer, and the whole of the mode-switch discipline in one line: it is read
	// only when `fork` is set, which happens because of how the run was INVOKED. Declaring
	// `whenForked` says what differs ONCE a run is a fork; it never makes one (ADR 0014).
	const whenForkedOverrides = fork ? environmentConfig?.whenForked : undefined;

	// A fork run SIMULATES one chain and TALKS TO another (ADR 0014), and this one lookup used to
	// answer both questions from the connected side. It SPLITS rather than swaps.
	//
	// The CONNECTED chain is the node this run actually talks to, which on a fork is the LOCAL fork
	// node, hence 31337. This half must not move: the connection is what points a fork run at the
	// fork instead of at production, so sending the whole lookup to the forked network would connect
	// it to the real one. This bucket also stays the source of `chainInfo`, because
	// `env.network.chain.id` is what `execute` and `tx` put in a transaction's `chainId` field and a
	// node rejects an id it does not recognise as its own.
	//
	// A DEV RUN (ADR 0020) is the other case where the bucket is not the node's id: a dev node may
	// report an id nobody configured (a fresh one, or the other dev id), and the run must keep the
	// user's DEV configuration whatever the runtime prefilled in `chains`. Its configuration comes
	// from `chains[31337]` for an in-range id, else from the declared id's bucket; the node's id
	// still reaches `chainInfo.id` below, exactly as on a fork.
	const declaredChainId = environmentConfig?.chain;
	const devRunChainId =
		!fork && isDevRun(config, declaredChainId, chainId)
			? devRunConfigurationChainId(declaredChainId as number, chainId)
			: undefined;
	const connectedChainId = fork ? 31337 : (devRunChainId ?? chainId);

	// ... but the ENDPOINT of that connection is no longer read from the bucket. `chains[31337]` is
	// where a user describes their own dev node, so its url is the port THAT node listens on, not
	// the port a fork of another network does. A fork therefore starts from the endpoint its own
	// configuration names, which the `whenForked` layer applied below then re-states identically.
	//
	// Read through the SAME function `getChainIdForEnvironment` asks when it discovers the connected
	// chain id, so a provider-less fork cannot interrogate one node and then talk to another.
	//
	// A provider-less run of an environment declaring a dev id connects to the endpoint
	// `getChainIdForEnvironment` ASKED (ADR 0021), whatever bucket the answer selected: a node
	// that answered 1 must never be followed by a connection to `chains[1]`'s public endpoint, and
	// a declared 1337 whose node reports an in-range id reads `chains[31337]`'s settings but not
	// its endpoint.
	const connectedChainConfig = getChainConfigFromUserConfig(
		config,
		connectedChainId,
		executionParameters.provider,
		fork
			? resolveForkRunEndpoint(config, environmentName)
			: !executionParameters.provider
				? resolveDevRunEndpoint(config, environmentName)
				: undefined,
	);

	// The SIMULATED chain is the network being forked, and its configuration is what the run
	// REHEARSES: deployment semantics, policy and TAGS (deploy scripts branch on those, so the
	// local node's `local` tag used to make a script take the local shortcut during a mainnet
	// rehearsal). The key is the descriptor's chain id when one was ESTABLISHED, else the id the
	// run computed from the provider, and that fallback is not a degraded mode: anvil forking
	// mainnet reports 1 because it IS forking mainnet, so `chains[1]` is found with nothing
	// declared at all, while hardhat's 31337 lands on exactly the previous behaviour.
	// For a non-fork run the two ids are the same one and nothing changes.
	const simulatedChainId = fork?.chainId ?? devRunChainId ?? chainId;

	// Read through the semantics function even when the two ids coincide, although the connected
	// config carries the very same fields for that id: it is the SEMANTICS shape that keeps
	// `autoImpersonate` undefaulted, and reusing the connected config here would re-inject its
	// `false` and quietly outrank the fork-aware default below on the commonest fork of all (a
	// hardhat node, which reports 31337 for both ids).
	const simulatedChainSemantics = getChainSemanticsFromUserConfig(config, simulatedChainId);

	// `env.network.chain` describes what the run is CONNECTED to, and its `id` is the one thing a
	// fork run may not read off the local bucket: `execute`, `tx` and `deploy` hex-encode it into a
	// transaction's `chainId` field, a locally signed transaction COMMITS to that value, and the
	// node rejects an id it does not recognise as its own. So the id is always the one the node
	// reported (`chainId`, adopted by `getChainIdForEnvironment`), while every OTHER field keeps
	// describing the connection, above all `rpcUrls`, which must stay the local node's: a fork run
	// pointed at the forked network's public endpoint is the worst outcome this file can produce.
	//
	// Off a fork the two are the same value, since the bucket was keyed by this very id; the only
	// other case this touches is a chain entry whose declared `info.id` contradicts its own key.
	let chainInfo =
		connectedChainConfig.info.id === chainId ? connectedChainConfig.info : {...connectedChainConfig.info, id: chainId};
	// The environment-level override layer already ran on fork runs, since the environment NAME is
	// the forked network's. It sits ON TOP of both buckets, so a user's overrides keep winning.
	//
	// ...with ONE field withheld on a fork, and it is the dangerous one. `overrides` belongs to the
	// environment of a REAL network, so its `rpcUrl` is that network's own endpoint: the single
	// address a rehearsal must never dial. Inheriting it would point a fork run at production while
	// the user believed they were on their fork, which is the worst outcome this file can produce,
	// and it would do so silently. Withholding it is not an exception to the layering but the same
	// rule that already governs it: connection from the LOCAL side, everything else from the network
	// being simulated (ADR 0014). `chains[<forked id>]` does not supply the connection either.
	// Where the fork listens is said by `whenForked.rpcUrl` below, else the conventional local
	// endpoint. Every other override still crosses, so this costs a fork nothing it should inherit.
	const connectionOverrides =
		fork && environmentConfig?.overrides
			? (({rpcUrl: _theRealNetworksEndpoint, ...rest}) => rest)(environmentConfig.overrides)
			: environmentConfig?.overrides;

	const overriddenChainConfig = connectionOverrides
		? {
				...connectedChainConfig,
				...connectionOverrides,
				properties: {
					...connectedChainConfig?.properties,
					...connectionOverrides.properties,
				},
			}
		: connectedChainConfig;
	// And the fork's own layer sits on top of THAT, most specific last: the forked network's chain
	// config, then this environment's overrides, then what is true of the fork alone. It is the
	// same override bag rather than a new kind of thing, so it reaches the connection (an endpoint,
	// properties) and the semantics (tags, impersonation, ...) exactly as `overrides` does.
	const actualChainConfig = whenForkedOverrides
		? {
				...overriddenChainConfig,
				...whenForkedOverrides,
				properties: {
					...overriddenChainConfig?.properties,
					...whenForkedOverrides.properties,
				},
			}
		: overriddenChainConfig;
	const overriddenChainSemantics = environmentConfig?.overrides
		? {...simulatedChainSemantics, ...environmentConfig.overrides}
		: simulatedChainSemantics;
	const actualChainSemantics = whenForkedOverrides
		? {...overriddenChainSemantics, ...whenForkedOverrides}
		: overriddenChainSemantics;

	if (actualChainConfig?.properties) {
		chainInfo = {...chainInfo, properties: actualChainConfig.properties};
	}

	// let environmentTags: string[] = actualChainSemantics.tags.concat(environmentConfig?.tags); // TODO
	const environmentTags = actualChainSemantics.tags;

	let scripts = ['deploy'];
	if (config.scripts) {
		if (typeof config.scripts === 'string') {
			scripts = [config.scripts];
		} else {
			scripts = [...config.scripts];
		}
	}

	if (environmentConfig?.scripts) {
		if (typeof environmentConfig.scripts === 'string') {
			scripts = [environmentConfig.scripts];
		} else {
			scripts = [...environmentConfig.scripts];
		}
	}

	let provider: EIP1193CoreProvider;
	if ('provider' in actualChainConfig) {
		provider = actualChainConfig.provider;
	} else {
		provider = new JSONRPCHTTPProvider(actualChainConfig.rpcUrl) as EIP1193CoreProvider;
		// So an account that cannot be resolved can be reported against the endpoint it was asked
		//  of (redacted when shown). See `../internal/endpoints.ts`.
		rememberEndpoint(provider, actualChainConfig.rpcUrl);
	}

	// Where a run's records go, and the ONE place the fork rule lives.
	//
	// A fork run's environment NAME is the forked network's, because that is the folder it READS,
	// and reading those records is the entire point of forking (ADR 0014). Saving is the other half
	// and the name is exactly the wrong answer there: defaulting on the name alone makes a rehearsal
	// of mainnet write into `deployments/mainnet`. So a fork defaults to NOT saving, and it says so
	// here rather than in every caller that learns to fork: the knowledge used to live in
	// hardhat-deploy, which paired its fork input with `saveDeployments: false` itself, and a second
	// caller forgetting that second argument got production-record corruption with no warning.
	// Prefer making the mistake unrepresentable over documenting the pairing.
	//
	// Note this does NOT send a fork's records somewhere else, and a fork run never saves: an
	// explicit `saveDeployments: true` on a fork was refused above (`refuseSavingAForkRun`,
	// ADR 0023), so on a fork the value here is `undefined` (this default) or an explicit `false`.
	let saveDeployments = executionParameters.saveDeployments;

	if (saveDeployments === undefined) {
		// ABOVE both branches below, deliberately. The no-provider short-circuit answers `true` before
		// the environment name is ever looked at, and a fork driven WITHOUT a provider is precisely
		// the `--is-fork` case (attach to an anvil fork by rpc url), so a fork term added only to the
		// named-environment branch would leave the hazard live on the very path this exists to
		// protect. An explicit `true` cannot reach here on a fork: it was refused above.
		if (fork) {
			saveDeployments = false;
		} else if (!executionParameters.provider) {
			saveDeployments = true;
		} else {
			if (environmentName === 'memory' || environmentName === 'hardhat' || environmentName === 'default') {
				// networkTags['memory'] = true;
				saveDeployments = false;
			} else {
				saveDeployments = true;
			}
		}
	}

	// Resolve the auto-impersonation CAPABILITY (priority: params > chain config of the SIMULATED
	// network > on for a fork, off otherwise).
	//
	// The last term is the only one that is fork-aware, and it is a default rather than a rule:
	// impersonation is what makes an account rocketh cannot sign for executable on a node that
	// supports it, so it is the only reason a Safe-owned step runs at all during a rehearsal, and a
	// fork with it off stops at the first privileged call (ADR 0014). An explicit `false` at either
	// level therefore still WINS, because turning it off is the supported way to exercise the
	// unknown-signer deferral path on a fork and the `@rocketh/unknown-signer` scenarios are built
	// on exactly that.
	//
	// This stays strictly on the CAPABILITY side of ADR 0006: `autoImpersonate` is resolved BEFORE
	// the unknown-signer seam, `onUnknownSigner` is the policy afterwards, and giving the capability
	// a fork-aware default gives the policy no new value and does not touch the seam.
	let autoImpersonate = executionParameters.autoImpersonate;
	if (autoImpersonate === undefined && actualChainSemantics.autoImpersonate !== undefined) {
		autoImpersonate = actualChainSemantics.autoImpersonate;
	}
	if (autoImpersonate === undefined) {
		autoImpersonate = fork !== undefined;
	}

	// Resolve the unknown-signer policy (priority: params > chain config > top-level config >
	// default `'auto'`), mirroring how `autoImpersonate` above is threaded. `'auto'` resolves to
	// `'ask'` only where the run can actually ask a human for text, so a CI run never prompts:
	// it is the CAPABILITY that keeps CI safe, not the absence of a resolver.
	let onUnknownSigner = executionParameters.onUnknownSigner;
	if (onUnknownSigner === undefined && actualChainSemantics.onUnknownSigner !== undefined) {
		onUnknownSigner = actualChainSemantics.onUnknownSigner;
	}
	if (onUnknownSigner === undefined && config?.onUnknownSigner !== undefined) {
		onUnknownSigner = config.onUnknownSigner;
	}
	if (onUnknownSigner === undefined) {
		onUnknownSigner = 'auto';
	}

	let autoMine = executionParameters.autoMine;
	if (autoMine === undefined && actualChainSemantics.autoMine !== undefined) {
		autoMine = actualChainSemantics.autoMine;
	}
	if (autoMine === undefined) {
		autoMine = false;
	}

	// Of the SIMULATED chain, like the rest of the semantics: a fork deploys from the accounts the real
	//  run would, and the local node's bucket says nothing about them.
	const localAccounts = resolveLocalAccountsDeclaration(config, {
		environmentName,
		chainId: simulatedChainId,
		fork: fork !== undefined,
	});

	return {
		// The node's own id decides the default (it is what makes a chain a dev chain), and the
		//  configuration bucket holds `confirm`, so a dev run on a fresh id reads `chains[31337]`.
		...resolveConfirmations(config, {
			askBeforeProceeding: executionParameters.askBeforeProceeding || false,
			fork: fork !== undefined,
			nodeChainId: chainId,
			configurationChainId: connectedChainId,
			overrides: environmentConfig?.overrides,
			// Directly from the environment entry, NOT the merged chain config: on a fork that merge
			//  carries `chains[<forked id>]` and `overrides`, whose `confirm` describes the live chain.
			whenForked: environmentConfig?.whenForked,
		}),
		chain: chainInfo,
		pollingInterval: actualChainConfig.pollingInterval,
		reportGasUse: executionParameters.reportGasUse || false,
		saveDeployments,
		tags: executionParameters.tags || [],
		environment: {
			name: environmentName,
			tags: environmentTags,
			fork,
			deterministicDeployment: actualChainSemantics.deterministicDeployment,
			autoImpersonate,
			onUnknownSigner,
			confirmationsRequired: actualChainSemantics.confirmationsRequired,
			autoMine,
			deleteDeploymentsIfDifferentGenesisHash: actualChainConfig.deleteDeploymentsIfDifferentGenesisHash,
			// `??` again because an override bag may carry the key explicitly `undefined`.
			transactionType: actualChainSemantics.transactionType ?? 'eip1559',
			// Execution param > the chain semantics (which already carry `overrides` and, on a fork,
			//  `whenForked`, most specific last) > off.
			fundImpersonatedAccounts:
				executionParameters.fundImpersonatedAccounts ?? actualChainSemantics.fundImpersonatedAccounts ?? false,
			...(localAccounts && {localAccounts}),
		},
		extra: executionParameters.extra,
		provider,
		scripts,
		reset: executionParameters.reset || false,
		// Passed through verbatim (by identity, no defaulting here): this single funnel is
		// what makes the prompt reach EVERY `createEnvironment` caller, `loadEnvironmentFromStore`
		// included, exactly as `autoImpersonate` above does (ADR 0007). Which runtime supplies a
		// prompt, and whether that prompt can ask for free text, is decided by the adapter
		// (`@rocketh/node` does, `@rocketh/web` deliberately does not).
		promptExecutor: executionParameters.promptExecutor,
		// The same road, for the same reason.
		resolveConfigurationVariable: executionParameters.resolveConfigurationVariable,
		// Only the keys that were set, so a run that set none resolves to exactly what it did before.
		...runFees,
	};
}

export async function loadEnvironmentFromStore<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Extra extends Record<string, unknown> = Record<string, unknown>,
>(
	config: UserConfig<NamedAccounts, Data>,
	executionParams: ExecutionParams<Extra>,
	deploymentStore: DeploymentStore,
): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
	const userConfig = resolveConfig<NamedAccounts, Data>(config, executionParams.config);
	const {name: environmentName, fork} = getEnvironmentName(executionParams);
	const chainId = await getChainIdForEnvironment(userConfig, environmentName, executionParams);
	const resolvedExecutionParams = resolveExecutionParams(userConfig, executionParams, chainId);
	// console.log(JSON.stringify(resolvedConfig, null, 2));
	const {external, internal} = await createEnvironment<NamedAccounts, Data, UnknownDeployments>(
		userConfig,
		resolvedExecutionParams,
		deploymentStore,
	);

	await internal.loadDeployments({reset: resolvedExecutionParams.reset});
	return external;
}

export function createExecutor(deploymentStore: DeploymentStore, promptExecutor: PromptExecutor) {
	async function resolveConfigAndExecuteDeployScriptModules<
		NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
		Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
		ArgumentsType = undefined,
		Extra extends Record<string, unknown> = Record<string, unknown>,
	>(
		moduleObjects: ModuleObject<NamedAccounts, Data, ArgumentsType>[],
		userConfig: UserConfig,
		executionParams?: ExecutionParams<Extra>,
		args?: ArgumentsType,
	): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
		executionParams = executionParams || {};
		const resolveduserConfig = resolveConfig<NamedAccounts, Data>(userConfig, executionParams.config);
		const {name: environmentName, fork} = getEnvironmentName(executionParams);
		const chainId = await getChainIdForEnvironment(resolveduserConfig, environmentName, executionParams);
		const resolvedExecutionParams = resolveExecutionParams(resolveduserConfig, executionParams, chainId);
		return executeDeployScriptModules<NamedAccounts, Data, ArgumentsType>(
			moduleObjects,
			resolveduserConfig,
			resolvedExecutionParams,
			args,
		);
	}

	async function executeDeployScriptModules<
		NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
		Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
		ArgumentsType = undefined,
	>(
		moduleObjects: ModuleObject<NamedAccounts, Data, ArgumentsType>[],
		userConfig: ResolvedUserConfig<NamedAccounts, Data>,
		resolvedExecutionParams: ResolvedExecutionParams,
		args?: ArgumentsType,
	): Promise<Environment<NamedAccounts, Data, UnknownDeployments>> {
		const scriptModuleById: {[id: string]: DeployScriptModule<NamedAccounts, Data, ArgumentsType>} = {};
		const scriptIdBags: {[tag: string]: string[]} = {};
		const ids: string[] = [];

		for (const moduleObject of moduleObjects) {
			const id = moduleObject.id;
			let scriptModule = moduleObject.module;
			scriptModuleById[id] = scriptModule;

			let scriptTags = scriptModule.tags;
			if (scriptTags !== undefined) {
				if (typeof scriptTags === 'string') {
					scriptTags = [scriptTags];
				}
				for (const tag of scriptTags) {
					if (tag.indexOf(',') >= 0) {
						throw new Error('Tag cannot contains commas');
					}
					const bag = scriptIdBags[tag] || [];
					scriptIdBags[tag] = bag;
					bag.push(id);
				}
			}

			if (resolvedExecutionParams.tags !== undefined && resolvedExecutionParams.tags.length > 0) {
				let found = false;
				if (scriptTags !== undefined) {
					for (const tagToFind of resolvedExecutionParams.tags) {
						for (const tag of scriptTags) {
							if (tag === tagToFind) {
								ids.push(id);
								found = true;
								break;
							}
						}
						if (found) {
							break;
						}
					}
				}
			} else {
				ids.push(id);
			}
		}

		// The executor was handed a `PromptExecutor` at construction, so a run driven through it
		// is interactive by default. Run parameters still WIN when they carry one (that is how a
		// test injects a fake), and callers that resolved their parameters themselves before
		// calling in (`@rocketh/node`, `@rocketh/web`) get the executor's prompt from here.
		const executionParamsWithPrompt: ResolvedExecutionParams = resolvedExecutionParams.promptExecutor
			? resolvedExecutionParams
			: {...resolvedExecutionParams, promptExecutor};

		const {internal, external} = await createEnvironment<NamedAccounts, Data, UnknownDeployments>(
			userConfig,
			executionParamsWithPrompt,
			deploymentStore,
		);

		// TODO store in the execution context
		const gasPriceEstimate = await getRoughGasPriceEstimate(external.network.provider);
		// Two questions, decided apart in `resolveExecutionParams` (a chain may ask one and not the
		//  other). The environment summary is printed before whichever is asked, as context.
		//
		// On a fork a question may still depend on the NODE (`'unless-verified-fork'`), which is asked
		//  here, once, and only when some question depends on it: a run that asks nothing
		//  (`--skip-prompts`) does not send it anything.
		const resetDecision: ConfirmationDecision = resolvedExecutionParams.reset
			? resolvedExecutionParams.askBeforeReset
			: false;
		const runDecision = resolvedExecutionParams.askBeforeRun;
		let forkConfirmedByNode = false;
		if (resetDecision === 'unless-verified-fork' || runDecision === 'unless-verified-fork') {
			forkConfirmedByNode = await nodeConfirmsAFork(external.network.provider);
			if (!forkConfirmedByNode) {
				const forkedNetworkName = resolvedExecutionParams.environment.fork?.networkName ?? external.name;
				console.log(
					`This run is a fork of '${forkedNetworkName}' (--is-fork, or HARDHAT_FORK under hardhat deploy), but the ` +
						`node did not confirm a fork: neither anvil_nodeInfo nor hardhat_metadata reported one. Asking as ` +
						`'${forkedNetworkName}' itself would, since the run may be talking to the live network: check ` +
						`environments.${forkedNetworkName}.whenForked.rpcUrl.`,
				);
			}
		}
		const decide = (decision: ConfirmationDecision): boolean =>
			decision === 'unless-verified-fork' ? !forkConfirmedByNode : decision;
		const askBeforeReset = decide(resetDecision);
		const askBeforeRun = decide(runDecision);
		if (askBeforeReset || askBeforeRun) {
			console.log(
				`Environment: ${external.name} \n \t Chain: ${external.network.chain.name} \n \t Tags: ${Object.keys(
					external.tags,
				).join(',')}`,
			);
		}
		if (askBeforeReset) {
			const message = `This will delete all deployments for env: ${external.name}, including any successful, failed or in-flight state.${Object.keys(external.tags).length > 0 ? `\n (Note that this applies to all deployments irrespective of the tags provided)` : ''}\nDo you want to proceed?`;

			const prompt = await promptExecutor.prompt({
				type: 'confirm',
				name: 'proceed',
				message,
			});

			if (!prompt.proceed) {
				promptExecutor.exit();
			}
		}
		if (askBeforeRun) {
			const prompt = await promptExecutor.prompt({
				type: 'confirm',
				name: 'proceed',
				message: `gas price is currently in this range:
slow: ${formatEther(gasPriceEstimate.slow.maxFeePerGas)} (priority: ${formatEther(
					gasPriceEstimate.slow.maxPriorityFeePerGas,
				)})
average: ${formatEther(gasPriceEstimate.average.maxFeePerGas)} (priority: ${formatEther(
					gasPriceEstimate.average.maxPriorityFeePerGas,
				)})
fast: ${formatEther(gasPriceEstimate.fast.maxFeePerGas)} (priority: ${formatEther(
					gasPriceEstimate.fast.maxPriorityFeePerGas,
				)})

${describeRunFees(resolvedExecutionParams)}Do you want to proceed (note that gas price can change for each tx)`,
			});

			if (!prompt.proceed) {
				promptExecutor.exit();
			}
		}

		await internal.loadDeployments({reset: resolvedExecutionParams.reset});

		await internal.recoverTransactionsIfAny();

		const scriptsRegisteredToRun: {[filename: string]: boolean} = {};
		const scriptsToRun: Array<{
			func: DeployScriptModule<NamedAccounts, Data, ArgumentsType>;
			id: string;
		}> = [];
		const scriptsToRunAtTheEnd: Array<{
			func: DeployScriptModule<NamedAccounts, Data, ArgumentsType>;
			id: string;
		}> = [];
		function recurseDependencies(id: string) {
			if (scriptsRegisteredToRun[id]) {
				return;
			}
			const scriptModule = scriptModuleById[id];
			if (scriptModule.dependencies) {
				for (const dependency of scriptModule.dependencies) {
					const scriptFilePathsToAdd = scriptIdBags[dependency];
					if (scriptFilePathsToAdd) {
						for (const scriptFilenameToAdd of scriptFilePathsToAdd) {
							recurseDependencies(scriptFilenameToAdd);
						}
					}
				}
			}
			if (!scriptsRegisteredToRun[id]) {
				if (scriptModule.runAtTheEnd) {
					scriptsToRunAtTheEnd.push({
						id: id,
						func: scriptModule,
					});
				} else {
					scriptsToRun.push({
						id: id,
						func: scriptModule,
					});
				}
				scriptsRegisteredToRun[id] = true;
			}
		}
		for (const id of ids) {
			recurseDependencies(id);
		}

		for (const deployScript of scriptsToRun.concat(scriptsToRunAtTheEnd)) {
			if (deployScript.func.id && external.hasMigrationBeenDone(deployScript.func.id)) {
				logger.info(`skipping ${deployScript.id} as migrations already executed and complete`);
				continue;
			}
			const spinner = spin(`- Executing ${deployScript.id}`);
			let result;

			try {
				result = await deployScript.func(external, args);
				spinner.succeed(`\n`);
			} catch (e) {
				spinner.fail();
				throw e;
			}
			if (result && typeof result === 'boolean') {
				if (!deployScript.func.id) {
					throw new Error(
						`deploy script "${deployScript.id}" returned true, which asks rocketh to record it as done and never run it ` +
							`again, but it has no id to record it under. Give it one in the options of deployScript, ` +
							`for example {tags: [...], id: 'a-key-you-choose'}, or return nothing if it should run every time. ` +
							`The script itself ran; the run stops here, and nothing was recorded for it.`,
					);
				}
				internal.recordMigration(deployScript.func.id);
			}
		}

		if (resolvedExecutionParams.reportGasUse) {
			const provider = external.network.provider;
			const transactionHashes = provider.transactionHashes;

			let totalGasUsed = 0;
			let totalPrice = 0n;
			let prices: bigint[] = [];
			for (const hash of transactionHashes) {
				const transactionReceipt = await provider.request({method: 'eth_getTransactionReceipt', params: [hash]});
				if (transactionReceipt) {
					const gasUsed = Number(transactionReceipt.gasUsed);
					totalGasUsed += gasUsed;
					const gasPrice = BigInt(transactionReceipt.effectiveGasPrice);
					totalPrice += gasPrice * BigInt(gasUsed);
					prices.push(gasPrice);
				}
			}

			const averageGasPrice =
				prices.length > 0 ? prices.reduce((sum, price) => sum + price, 0n) / BigInt(prices.length) : 0n;

			console.log({totalGasUsed, totalPrice: formatEther(totalPrice), averageGasPrice: formatEther(averageGasPrice)});
		}

		return external;
	}

	return {
		executeDeployScriptModules,
		resolveConfigAndExecuteDeployScriptModules,
	};
}
