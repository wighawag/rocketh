import {NewTaskActionFunction} from 'hardhat/types/tasks';
import {
	loadAndExecuteDeploymentsFromFiles,
	packagesWithLogsEnabled,
	parseExportOption,
	parseFeeOption,
	RunExportError,
	type RunExportRequest,
} from '@rocketh/node';
import type {UnknownSignerPolicy} from 'rocketh/types';
import {generateForkConfig} from '../helpers.js';
import {setupLogger} from 'named-logs-console';
import {HardhatPluginError} from 'hardhat/plugins';
import {describeRpcFailure, refuseSavingAForkRun, resolveRunFeeDefaults} from 'rocketh';
import {hardhatAccountsName, hardhatSigning, reportingUnresolvableAccounts} from '../account-errors.js';
import {reportingRefusedFork} from '../fork-errors.js';
import {hardhatConfigurationVariableResolver} from '../configuration-variables.js';

interface RunActionArguments {
	skipPrompts: boolean;
	saveDeployments?: string;
	tags?: string;
	pollingInterval?: string;
	reportGasUsed: boolean;
	logEvents: boolean;
	noCompile?: boolean;
	defaultBuildProfile?: string;
	reset?: boolean;
	onUnknownSigner?: string;
	gasPrice?: string;
	maxFeePerGas?: string;
	maxPriorityFeePerGas?: string;
	export?: string;
	exportAll?: string;
	namedExports?: boolean;
	// TODO? watch?: boolean;
}

/**
 * The run-level fee defaults the task's `--gas-price`, `--max-fee-per-gas` and
 * `--max-priority-fee-per-gas` options ask for, as core's `ExecutionParams` takes them. Each value
 * is read by `parseFeeOption` from `@rocketh/node`, exactly as the `rocketh` CLI reads its own, and
 * only the options given become keys, so a run that sets none sends what it always did.
 *
 * A `--gas-price` together with an EIP-1559 one is refused by core's `resolveRunFeeDefaults`,
 * called here so the refusal comes before compiling; `resolveExecutionParams` runs it again for
 * every caller, the `rocketh` CLI and programmatic ones included.
 */
export function resolveRunFeeOptions(
	args: Pick<RunActionArguments, 'gasPrice' | 'maxFeePerGas' | 'maxPriorityFeePerGas'>,
): {gasPrice?: bigint; maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint} {
	try {
		return resolveRunFeeDefaults({
			gasPrice: parseFeeOption('--gas-price', args.gasPrice),
			maxFeePerGas: parseFeeOption('--max-fee-per-gas', args.maxFeePerGas),
			maxPriorityFeePerGas: parseFeeOption('--max-priority-fee-per-gas', args.maxPriorityFeePerGas),
		});
	} catch (err) {
		throw new HardhatPluginError('hardhat-deploy', err instanceof Error ? err.message : String(err));
	}
}

/**
 * The `saveDeployments` the task hands to the run, from its `--save-deployments` option (`'true'`
 * or anything else, read as `false`) and the network it runs on.
 *
 * OFF a fork the task decides on its own, as it always has: save by default, not on an in-memory
 * network, and an explicit `--save-deployments` wins over both.
 *
 * ON a fork (`HARDHAT_FORK`) it is `undefined` unless the option was given, so core's fork default
 * (a fork run does not save, ADR 0014) is what applies, and an explicit `--save-deployments true`
 * reaches core as `true`, which is refused (ADR 0023). The task used to force `false` on a fork,
 * which kept the forked network's records safe but ignored `--save-deployments true` without a
 * word; passing its own default (`true`) instead would make every `HARDHAT_FORK` run an error.
 */
export function resolveSaveDeployments(
	option: string | undefined,
	network: {isFork: boolean; isMemoryNetwork: boolean},
): boolean | undefined {
	if (option) {
		return option == 'true';
	}
	if (network.isFork) {
		return undefined;
	}
	return !network.isMemoryNetwork;
}

/**
 * Whether the task asks nothing, from its `--skip-prompts` option and the network it runs on.
 *
 * Forced on a plain in-memory network (`edr-simulated`): there is nothing to protect there, and no
 * Safe to execute anything on. NOT forced on a fork (`HARDHAT_FORK`), although Hardhat builds that
 * network as `edr-simulated` too: core's fork rule decides there (a fork asks nothing by default,
 * `whenForked.confirm` overrides it), and forcing it would also force
 * `--on-unknown-signer throw` on every rehearsal.
 */
export function resolveSkipPrompts(
	option: boolean | undefined,
	network: {isFork: boolean; isMemoryNetwork: boolean},
): boolean {
	return option === true || (network.isMemoryNetwork && !network.isFork);
}

/**
 * The export requests the task's `--export`, `--export-all` and `--named-exports` options ask for,
 * read by `parseExportOption` from `@rocketh/node`, exactly as the `rocketh` CLI reads its own, so
 * both commands hand the run the same parameters. A refused path (an unknown extension,
 * `--named-exports` with `.json` or with `--export-all`) is a `HardhatPluginError`, raised before
 * compiling.
 */
export function resolveExportOptions(
	args: Pick<RunActionArguments, 'export' | 'exportAll' | 'namedExports'>,
): RunExportRequest[] | undefined {
	try {
		return parseExportOption({export: args.export, exportAll: args.exportAll, namedExports: args.namedExports});
	} catch (err) {
		throw new HardhatPluginError('hardhat-deploy', err instanceof Error ? err.message : String(err));
	}
}

const runScriptWithHardhat: NewTaskActionFunction<RunActionArguments> = async (args, hre) => {
	const {connection, environment, isFork, provider} = await generateForkConfig({hre});

	const isMemoryNetwork = connection.networkConfig.type == 'edr-simulated';
	const skipPrompts = resolveSkipPrompts(args.skipPrompts, {isFork, isMemoryNetwork});
	const saveDeployments = resolveSaveDeployments(args.saveDeployments, {isFork, isMemoryNetwork});
	// `--save-deployments true` with `HARDHAT_FORK` is an error (ADR 0023), refused before compiling
	//  with the message core gives every caller; core refuses it again in `resolveExecutionParams`.
	try {
		refuseSavingAForkRun({environment, saveDeployments});
	} catch (err) {
		throw new HardhatPluginError('hardhat-deploy', err instanceof Error ? err.message : String(err));
	}
	// Segments are TRIMMED and empty ones dropped, so `--tags "a, b"` selects `a` and `b` rather
	//  than `a` and the unmatchable `" b"`. Everything collapsing to nothing means NO filter, not a
	//  filter matching nothing, which is why `''` cannot be allowed to become `['']`. `@rocketh/node`
	//  parses `--tags` identically (`parseTags` in its `cli-options.ts`): the two entry points must
	//  not disagree about what a tag is.
	const tagList = args.tags
		?.split(',')
		.map((tag) => tag.trim())
		.filter((tag) => tag !== '');
	const tags = tagList && tagList.length > 0 ? tagList : undefined;

	setupLogger(packagesWithLogsEnabled, {
		enabled: true,
		level: 3,
	});

	const defaultPollingInterval = args.pollingInterval ? parseInt(args.pollingInterval) : undefined;

	if (defaultPollingInterval !== undefined && isNaN(defaultPollingInterval)) {
		throw new HardhatPluginError('hardhat-deploy', `invalid pollingInterval value : ${args.pollingInterval}`);
	}

	// `--skip-prompts` says "skip any prompts", and the interactive unknown-signer resolver IS a
	//  prompt, so it must force `throw` rather than only silencing the reset/gas-price
	//  confirmations. Note `skipPrompts` is also forced on for a plain in-memory network above,
	//  which is right: there is no Safe to execute anything on there. Not on a fork, where a
	//  rehearsal may pause for a Safe.
	let onUnknownSigner: UnknownSignerPolicy | undefined;
	if (skipPrompts) {
		onUnknownSigner = 'throw';
	} else if (args.onUnknownSigner !== undefined) {
		if (args.onUnknownSigner !== 'throw' && args.onUnknownSigner !== 'ask' && args.onUnknownSigner !== 'auto') {
			throw new HardhatPluginError(
				'hardhat-deploy',
				`invalid onUnknownSigner value : ${args.onUnknownSigner}. Expected one of: throw, ask, auto.`,
			);
		}
		onUnknownSigner = args.onUnknownSigner;
	}
	// left `undefined` when the flag is omitted, so config (chain, then top-level) still decides

	// Parsed BEFORE compiling, so a mistyped fee fails in an instant rather than after a build.
	const runFees = resolveRunFeeOptions(args);
	// Likewise the export paths: a typo in an extension is refused before compiling, not after deploying.
	const exportRequests = resolveExportOptions(args);

	if (!args.noCompile) {
		await hre.tasks.getTask('build').run({
			quiet: true,
			noTests: true,
			defaultBuildProfile: args.defaultBuildProfile || 'production',
		});
	}

	const run = () =>
		loadAndExecuteDeploymentsFromFiles({
			provider,
			environment: environment,
			// Passed as resolved above: on a fork it is `undefined` unless `--save-deployments` was
			//  given, so core's fork default (not saving) decides, and an explicit `true` never gets
			//  here (it was refused above).
			saveDeployments,
			askBeforeProceeding: skipPrompts ? false : true,
			tags,
			defaultPollingInterval,
			reportGasUse: args.reportGasUsed,
			logEvents: args.logEvents,
			extra: {connection},
			reset: args.reset,
			onUnknownSigner,
			...runFees,
			export: exportRequests,
			resolveConfigurationVariable: hardhatConfigurationVariableResolver(hre),
			nodeAccountsName: hardhatAccountsName(connection),
			providerSigns: hardhatSigning(connection),
		});
	// A `HARDHAT_FORK` run whose node is not a fork, and named accounts that cannot be resolved (above
	//  all: an index on a network with no keys configured), are reported as a plugin error with the
	//  hardhat-side fix, not as a crash.
	try {
		await reportingRefusedFork(connection, () => reportingUnresolvableAccounts(connection, run));
	} catch (err) {
		// The deployment succeeded and was saved, but an export failed: a plugin error (its message
		//  names the path and says the deployment is fine), so the task exits non-zero without a
		//  stack trace pointing at a bug that is not there.
		if (err instanceof RunExportError) {
			throw new HardhatPluginError('hardhat-deploy', err.message);
		}
		// Hardhat reports errors itself, and crashes on anything else, which is what a deploy script's own
		//  provider rejects with when a node refuses.
		if (!(err instanceof Error)) {
			throw new HardhatPluginError('hardhat-deploy', describeRpcFailure(err)!);
		}
		throw err;
	}
};
export default runScriptWithHardhat;
