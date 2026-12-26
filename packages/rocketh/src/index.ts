export {
	CONVENTIONAL_LOCAL_RPC_URL,
	setupDeployScripts,
	loadEnvironmentFromStore,
	resolveConfig,
	resolveExecutionParams,
	resolveRunFeeDefaults,
	refuseSavingAForkRun,
	getChainIdForEnvironment,
	getEnvironmentName,
	resolveForkDescriptor,
	resolveDevRunEndpoint,
	createExecutor,
} from './executor/index.js';
export {
	createEnvironment,
	loadDeploymentsFromStore,
	PREVIOUS_RECORDS_FOLDER,
	UnsuccessfulTransactionError,
} from './environment/index.js';
export {TransactionRevertedError} from './environment/transaction-reverted-error.js';
// Raised when named accounts cannot be resolved. Entry points (the `rocketh` CLI in @rocketh/node,
//  hardhat-deploy) catch it and word its fix for the way the run was started.
export {
	UnresolvableAccountsError,
	formatUnresolvableAccountsMessage,
	redactEndpoint,
	type UnresolvableAccount,
	type UnresolvableAccountReason,
	type UnresolvableAccountsErrorData,
	type UnresolvableAccountsMessageOptions,
} from './environment/unresolvableAccounts.js';
// Raised when a run declared a fork is connected to a node that does not confirm it is one. Entry points
//  catch it for the same reason.
export {
	UnconfirmedForkError,
	formatUnconfirmedForkMessage,
	type UnconfirmedForkErrorData,
	type UnconfirmedForkMessageOptions,
} from './environment/fork-confirmation.js';
// Raised when the node of a run is not on the chain its environment declares.
export {WrongChainError} from './environment/connected-chain.js';
// Raised when a fork run cannot follow `whenForked.signTransactions`. Caught for the same reason.
export {ForkSigningRefusedError} from './environment/fork-signing.js';

// What a command prints for a node's refusal, which is thrown as a plain object and has no stack trace.
export {describeRpcFailure} from './environment/rpc-failure.js';

// used by hardhat-deploy and instead of having hardhat-deploy depends on @rocketh/core we export it here as well
export {enhanceEnvIfNeeded} from '@rocketh/core/environment';

export {getChainConfigFromUserConfig} from './environment/chains.js';

// Connects to an `rpcUrl`, which may be a configuration variable (ADR 0032). `@rocketh/node` verifies an
//  export through it.
export {
	connectToRpcUrl,
	describeRpcUrl,
	UnresolvableRpcUrlError,
	type RpcUrlConnection,
} from './environment/rpc-url.js';

// used by `@rocketh/node` and `@rocketh/web`, where a run starts
export {askingVariablesOnce} from './internal/configuration-variable.js';

// used by `@rocketh/node`, whose chain prints what contracts log
export {isDiagnosticRequest} from './internal/diagnostic-request.js';

// used by `@rocketh/node`, for the chain it creates for a `memory` run (ADR 0031). It returns SECRETS.
export {resolveLocalAccountKeys} from './environment/localAccounts.js';

// Names a secret (of `localAccounts`, or an `rpcUrl`), for a config without Hardhat (whose own is accepted too).
export {configVariable} from './environment/config-variable.js';

// Local dev chain ids: what a dev node reports, and the convention range a dev node may use to start
//  with a fresh id (ADR 0020). Browser-safe: reading `DEV_CHAIN_ID` is `@rocketh/node`'s job.
export {
	DECLARED_LOCAL_DEV_CHAIN_IDS,
	LOCAL_DEV_CHAIN_ID_EPOCH_MS,
	LOCAL_DEV_CHAIN_ID_RANGE_START,
	LOCAL_DEV_CHAIN_ID_RANGE_END,
	isInLocalDevChainIdRange,
	isLocalDevChainId,
	freshLocalDevChainId,
} from './environment/dev-chain-id.js';
// Whether a run is a DEV RUN, and which `chains` bucket configures it (ADR 0020). Exported for
//  `@rocketh/export`, which applies the same rule with the recorded id standing in for the node's.
export {isDevRun, isDevNodeChainId, devRunConfigurationChainId} from './environment/dev-run.js';
