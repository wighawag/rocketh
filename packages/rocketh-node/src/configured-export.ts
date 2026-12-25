/**
 * The exports declared in config (`UserConfig.export`), written OUTSIDE a deploy run: what
 * `rocketh-export` does (with no output flag, or alongside its output flags unless `--only`), so a
 * project whose generated file is not committed (a fresh clone, a web build) regenerates it without
 * deploying, and the file's path lives only in the config.
 *
 * Every entry goes through the deploy step's own renderer (`renderExportJob`, `format` functions
 * included), so for the same records, entry and environment the two write byte-identical files.
 * Unlike the deploy step, which writes what it can and reports the rest, this is ALL OR NOTHING:
 * every entry is rendered (and, with `verify`, checked against the chain) before any file is written,
 * and one failure writes nothing, as every other `rocketh-export` refusal does. Nothing to export is
 * a failure here, not a skip: there is no run whose outcome a skip would protect, and a build that
 * "succeeded" without its contracts file is the silence `rocketh-export` refuses everywhere else.
 * See ADR 0026.
 */
import type {ConfigurationVariableResolver, ResolvedUserConfig} from '@rocketh/core/types';
import {
	collectAllDeployments,
	collectDeployments,
	ExportError,
	NoOutputPathError,
	writeExportFiles,
	type ExportFile,
	type ExportProviderConnector,
} from './export.js';
import {describeRequest, planConfiguredExports, renderExportJob, type RunExportRequest} from './run-export.js';

/** What {@link exportConfiguredDeployments} (and `@rocketh/export`'s `runConfigured`) takes besides the config. */
export type ConfiguredExportOptions = {
	/**
	 * The environment the exports are written for: handed to every `format` function as
	 * `context.environment`, as a deploy run of that environment does. It must hold a deployment.
	 * Without it, `context.environment` is `undefined`; the built-in formats do not use it.
	 */
	environmentName?: string;
	/**
	 * Ask the chain whether the deployments are really there, ONCE, before any entry is rendered: the
	 * environment `environmentName` names, against its chain's endpoint, or, without one, every
	 * environment, each against its own (as `rocketh-export -e <env> --verify` and `--all --verify` do).
	 * With `environmentName`, the other environments in the files are not checked: the export is about
	 * that environment, and their nodes need not be reachable. Off by default, as for
	 * `rocketh-export --verify`.
	 */
	verify?: boolean;
	/**
	 * Builds the provider `verify` asks, from the endpoint the config resolves to for each environment.
	 * Without it, `verify` refuses. `@rocketh/export` passes one.
	 */
	connectProvider?: ExportProviderConnector;
	/** As for `exportDeployments`. */
	resolveConfigurationVariable?: ConfigurationVariableResolver;
};

/** One configured export {@link exportConfiguredDeployments} could not render. */
export type ConfiguredExportFailure = {
	/** The entry's index in `UserConfig.export`. */
	index: number;
	/** What the entry writes, and where (its paths). */
	request: RunExportRequest;
	error: unknown;
	/** The entry has a `format` function. */
	formatted?: boolean;
};

/**
 * Thrown by {@link exportConfiguredDeployments} when at least one configured export could not be
 * written: nothing to export, a failed verify, a `format` function that threw or returned no string.
 * NOTHING was written, for any entry. The message names each failed entry (`configured
 * export[<index>]`) and its paths.
 */
export class ConfiguredExportError extends ExportError {
	readonly failures: ConfiguredExportFailure[];

	constructor(failures: ConfiguredExportFailure[]) {
		const lines = [
			`${failures.length === 1 ? 'a configured export' : 'some configured exports'} could not be written, ` +
				`so nothing was written (every previous file was left untouched):`,
		];
		for (const failure of failures) {
			const reason = failure.error instanceof Error ? failure.error.message : String(failure.error);
			lines.push(
				`  - ${describeRequest(failure.request, failure.index)}${failure.formatted ? ' (format function)' : ''}:`,
			);
			lines.push(...reason.split('\n').map((line) => `      ${line}`));
		}
		super(lines.join('\n'));
		this.name = 'ConfiguredExportError';
		this.failures = failures;
	}
}

function failureOf(
	index: number,
	request: RunExportRequest,
	error: unknown,
	formatted: boolean,
): ConfiguredExportFailure {
	return {index, request, error, ...(formatted ? {formatted: true} : {})};
}

/**
 * Render every export declared in the config (`config.export`), without writing anything: the files
 * {@link exportConfiguredDeployments} writes, for a caller that writes them together with others
 * (`rocketh-export` with output flags), all or nothing.
 *
 * Refused:
 * - a config with no `export` entry ({@link NoOutputPathError}: there is nothing to write);
 * - an `environmentName` that holds no deployment ({@link NoDeploymentsError}, before any entry is
 *   rendered or any `format` called), as `rocketh-export -e` refuses it everywhere;
 * - with `verify`, a chain that disagrees ({@link OnChainVerificationError}, or the endpoint's own
 *   refusal), also before any entry is rendered;
 * - any entry that cannot be rendered (nothing to export, a `format` that threw or returned neither a
 *   string nor `undefined`): one {@link ConfiguredExportError} naming every such entry.
 *
 * A `format` that returns `undefined` renders no file for its entry, by its own choice.
 */
export async function renderConfiguredExports(
	config: ResolvedUserConfig,
	options: ConfiguredExportOptions = {},
): Promise<ExportFile[]> {
	const jobs = planConfiguredExports(config.export);
	if (jobs.length === 0) {
		throw new NoOutputPathError(options.environmentName ?? '', {configured: true});
	}
	const {environmentName} = options;
	const verification = options.verify
		? {
				verify: true,
				connectProvider: options.connectProvider,
				resolveConfigurationVariable: options.resolveConfigurationVariable,
			}
		: {};
	if (environmentName !== undefined) {
		// Throws `NoDeploymentsError`, naming the environments found, when it holds none; with `verify`,
		//  checks that environment against its chain (the export is about it).
		await collectDeployments(config, environmentName, verification);
	} else if (options.verify) {
		// No environment named: every environment the files hold, each against its own chain.
		await collectAllDeployments(config, verification);
	}

	const failures: ConfiguredExportFailure[] = [];
	const files: ExportFile[] = [];
	for (const job of jobs) {
		try {
			files.push(
				// Verified above, once for every entry.
				...(await renderExportJob(config, environmentName, job)),
			);
		} catch (error) {
			failures.push(failureOf(job.configIndex as number, job.request, error, job.format !== undefined));
		}
	}
	if (failures.length > 0) {
		throw new ConfiguredExportError(failures);
	}
	return files;
}

/**
 * Write every export declared in the config (`config.export`), as the end of a deploy run of
 * `environmentName` would: the same files, byte for byte, `format` functions included (handed that
 * environment). Returns the paths written, in order (a `.js` path's `.d.ts` included). All or
 * nothing: every refusal of {@link renderConfiguredExports} comes before any file is written.
 */
export async function exportConfiguredDeployments(
	config: ResolvedUserConfig,
	options: ConfiguredExportOptions = {},
): Promise<string[]> {
	const files = await renderConfiguredExports(config, options);
	writeExportFiles(files);
	return files.map((file) => file.path);
}
