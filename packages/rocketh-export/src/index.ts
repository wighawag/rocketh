/**
 * `@rocketh/export`: the `rocketh-export` bin and its programmatic `run`, `runAll` and `runConfigured`.
 *
 * The export WRITER (loading the records, the formats, the on-chain verify, the error classes)
 * lives in `@rocketh/node`, so the deploy commands can call it inside the run; this package
 * re-exports it unchanged, so an existing importer sees the same classes and types. What stays
 * here is what needs a dependency `@rocketh/node` does not take: the JSON-RPC provider the
 * on-chain verify connects with.
 */
import {logs} from 'named-logs';
import type {ResolvedUserConfig} from '@rocketh/core/types';
import {
	exportAllDeployments,
	exportConfiguredDeployments,
	exportDeployments,
	type ConfiguredExportOptions,
	type ExportAllOptions,
	type ExportedDeploymentsByChain,
	type ExportOptions,
	type ExportProviderConnector,
} from '@rocketh/node';
import type {EIP1193CoreProvider} from 'eip-1193';

export {
	ExportError,
	NoOutputPathError,
	InvalidDevChainNameError,
	NoDeploymentsError,
	InvalidModuleExportNameError,
	OnChainVerificationError,
	InvalidExportPathError,
	ConfiguredExportError,
	EXPORT_PATH_EXTENSIONS,
	resolveExportPaths,
	type ContractExport,
	type ExportedDeployments,
	type ExportedDeploymentsByChain,
	type ExportFormatter,
	type ExportAllOptions,
	type ExportOptions,
	type ExportOutputs,
	type ConfiguredExportOptions,
	type ConfiguredExportFailure,
	type NoDeploymentsReason,
	type InvalidExportPathReason,
} from '@rocketh/node';

export const logger = logs('@rocketh/export');

/** Connects the on-chain verify to an RPC endpoint over HTTP, as `rocketh-export --verify` always has. */
const connectJsonRpcProvider: ExportProviderConnector = async (endpoint) => {
	const {JSONRPCHTTPProvider} = await import('@eip-1193/jsonrpc-provider');
	return new JSONRPCHTTPProvider(endpoint) as EIP1193CoreProvider;
};

/**
 * Export an environment's deployments to the output files asked for (see `exportDeployments` in
 * `@rocketh/node`). With `verify` and no `provider`, it connects to the chain's configured endpoint
 * over JSON-RPC.
 */
export async function run(
	config: ResolvedUserConfig,
	environmentName: string,
	options: Omit<ExportOptions, 'connectProvider'>,
): Promise<void> {
	await exportDeployments(config, environmentName, {...options, connectProvider: connectJsonRpcProvider});
}

/**
 * Export every environment's deployments into the output files asked for, keyed by chain id then
 * environment name (see `exportAllDeployments` in `@rocketh/node`, and ADR 0024). With `verify`,
 * each environment is checked against its own chain's configured endpoint over JSON-RPC.
 */
export async function runAll(
	config: ResolvedUserConfig,
	options: Omit<ExportAllOptions, 'connectProvider'>,
): Promise<ExportedDeploymentsByChain> {
	return exportAllDeployments(config, {...options, connectProvider: connectJsonRpcProvider});
}

/**
 * Write every export declared in the config (`config.export`), as the end of a deploy run of
 * `environmentName` would: the same files, byte for byte, `format` functions included (see
 * `exportConfiguredDeployments` in `@rocketh/node`, and ADR 0026). `environmentName` is required when
 * an entry has `all: false`. All or nothing: one entry that cannot be written writes nothing
 * (`ConfiguredExportError`). With `verify`, each environment is checked against its own chain's
 * configured endpoint over JSON-RPC first. Returns the paths written.
 */
export async function runConfigured(
	config: ResolvedUserConfig,
	options: Omit<ConfiguredExportOptions, 'connectProvider'> = {},
): Promise<string[]> {
	return exportConfiguredDeployments(config, {...options, connectProvider: connectJsonRpcProvider});
}
