export {
	setupEnvironmentFromFiles,
	loadEnvironmentFromFiles,
	readAndResolveConfig,
	mergeChainConfig,
	loadAndExecuteDeploymentsFromFiles,
	loadDeploymentsFromFiles,
} from './executor/index.js';

export {setupDeployScripts} from 'rocketh';

// used by the bin scripts of `@rocketh/doc` and `@rocketh/verifier`, which do not depend on `rocketh`
export {describeRpcFailure} from 'rocketh';

// what the EXECUTE entry points above take: core's run parameters plus the one option only a
// filesystem runtime can honour
export type {NodeExecutionParams} from './execution-params.js';

// used by hardhat-deploy
export {chainByCanonicalName} from './environment/chains.js';

// used by hardhat-deploy's `deploy` task, so its fee options read a value exactly as this CLI does
export {parseFeeOption} from './fee-option.js';

// the chain id a local dev node should start with, from DEV_CHAIN_ID (ADR 0020); also printed by
// the `rocketh-dev-chain-id` bin for nodes that do not load a JavaScript config
export {
	localDevChainId,
	LocalDevChainIdError,
	DEV_CHAIN_ID_ENV_VAR,
	type LocalDevChainIdOptions,
} from './dev-chain-id.js';

// the deployments export writer (formerly in `@rocketh/export`, which re-exports it and keeps the
// `rocketh-export` bin), here so that both deploy commands can export inside the run
export {
	exportDeployments,
	exportAllDeployments,
	renderDeployments,
	renderAllDeployments,
	writeExportFiles,
	collectAllDeployments,
	collectDeployments,
	resolveExportPaths,
	EXPORT_PATH_EXTENSIONS,
	ExportError,
	NoOutputPathError,
	InvalidDevChainNameError,
	NoDeploymentsError,
	InvalidModuleExportNameError,
	OnChainVerificationError,
	InvalidExportPathError,
	type ExportOptions,
	type ExportOutputs,
	type ExportProviderConnector,
	type ContractExport,
	type ExportedDeployments,
	type ExportedDeploymentsByChain,
	type ExportFormatter,
	type ExportFormatterContext,
	type ExportFile,
	type ExportAllOptions,
	type CollectAllDeploymentsOptions,
	type CollectDeploymentsOptions,
	type NoDeploymentsReason,
	type InvalidExportPathReason,
} from './export.js';

// the end-of-run export step (`--export` on both deploy commands): the request type the run takes,
// the flag parser both commands share, the check of the config's `export` entries, and the failure a
// run throws when an export fails
export {
	parseExportOption,
	validateRunExportRequests,
	validateConfiguredExports,
	InvalidConfiguredExportError,
	RunExportError,
	type RunExportRequest,
	type RunExportFailure,
} from './run-export.js';

// the config's `export` entries written outside a deploy run (`rocketh-export` with no output flag),
// through the deploy step's own renderer
export {
	exportConfiguredDeployments,
	renderConfiguredExports,
	ConfiguredExportError,
	type ConfiguredExportOptions,
	type ConfiguredExportFailure,
} from './configured-export.js';

// for a command that verifies several exports, so that it asks for a keystore's password once
export {configurationVariableResolver} from './environment/configuration-variables.js';

// thrown when a `memory` run needs its in-process chain and a package of it is not installed
export {InProcessChainUnavailableError} from './in-process-chain.js';

export type * from '@rocketh/core';

export const packagesWithLogsEnabled = [
	'rocketh',
	'@rocketh/node',
	'@rocketh/deploy',
	'@rocketh/proxy',
	'@rocketh/diamond',
	'@rocketh/doc',
	'@rocketh/export',
	'@rocketh/read-execute',
	'@rocketh/signer',
	'@rocketh/router',
	'@rocketh/verifier',
];
