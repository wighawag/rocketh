/**
 * The END-OF-RUN EXPORT STEP: what a deploy command's `--export <path>` and `--export-all <path>`
 * do once the run's scripts have returned (both `rocketh` and hardhat-deploy's `deploy` task, which reach it through
 * `loadAndExecuteDeploymentsFromFiles`).
 *
 * It lives in `@rocketh/node`, next to the `--write-transactions` sink, for the reasons that sink
 * does: it writes files (core may not, ADR 0002), and it runs once, at the end, only on success.
 * It is not a hook: the run carries a LIST of export requests (`NodeExecutionParams.export`), and
 * this step runs each one with the shared writer (`exportDeployments`, the same function
 * `rocketh-export --out` calls, or `exportAllDeployments`, the one `rocketh-export --all` calls), so
 * `--export-all` is one more request in the same list, and so is every export declared in config
 * (`UserConfig.export`), not a further step: the flags ADD to the configured exports.
 *
 * Each export is RENDERED first and then written ({@link renderExportJob}); `rocketh-export` with no
 * output flag writes the configured exports through the same renderer (`configured-export.ts`), so
 * the two write byte-identical files for the same records and entry, `format` functions included.
 *
 * A run passes NO provider to the writer, so there is no on-chain verification inside a run: right
 * after a deployment a load-balanced RPC can still answer from a node that has not seen the new
 * blocks, and checking `eth_chainId` and the code at every address would fail good deployments.
 * Verification stays opt-in, later, with `rocketh-export --verify`.
 */
import type {
	Environment,
	ExportedDeployments,
	ExportedDeploymentsByChain,
	ExportFormatter,
	ExportUserConfig,
	ResolvedUserConfig,
} from '@rocketh/core/types';
import {logs} from 'named-logs';
import {
	collectAllDeployments,
	InvalidExportPathError,
	NoDeploymentsError,
	renderAllDeployments,
	renderDeployments,
	resolveExportPaths,
	writeExportFiles,
	type ExportFile,
	type ExportProviderConnector,
} from './export.js';

const logger = logs('@rocketh/node');

/**
 * One export the run is asked to write at its end: the single-environment export of the run's own
 * environment (`--export`), or, with `all`, every environment's (`--export-all`). The format
 * vocabulary is `rocketh-export --out`'s.
 */
export type RunExportRequest = {
	/**
	 * Output paths whose EXTENSION picks the format: `.ts` a default export `as const`, `.js` a
	 * default export (with its `.d.ts`), `.json` plain JSON. At least one; validated before the run
	 * starts (see {@link validateRunExportRequests}).
	 */
	out: string[];
	/**
	 * Write the `.ts` / `.js` paths as one named export per deployment. Refused with a `.json` path,
	 * and refused with `all` (named exports take the deployments' names, which collide across
	 * environments).
	 */
	namedExports?: boolean;
	/**
	 * Export EVERY environment under the deployments folder, not only the run's own, into one file
	 * keyed by chain id then environment name (ADR 0024): what `rocketh-export --all --out` writes.
	 */
	all?: boolean;
};

/** One export request that FAILED in the step (as opposed to being skipped). */
export type RunExportFailure = {
	request: RunExportRequest;
	error: unknown;
	/**
	 * For an export declared in config, its index in `UserConfig.export`; absent for a request from
	 * the run parameters (`--export`, `--export-all`).
	 */
	configIndex?: number;
	/** The export was written by the entry's `format` function (an export declared in config). */
	formatted?: boolean;
};

/**
 * Thrown when the config is LOADED, before any run, for an entry of `UserConfig.export` the step could
 * not write. The message names the entry (`export[<index>]` and its path) and why.
 */
export class InvalidConfiguredExportError extends Error {
	/** The entry's index in `UserConfig.export`. */
	readonly index: number;

	constructor(params: {index: number; entry: unknown; reason: string; cause?: unknown}) {
		const entryPath =
			typeof params.entry === 'object' && params.entry !== null && 'path' in params.entry
				? ` (path: ${JSON.stringify(params.entry.path)})`
				: '';
		super(
			`invalid export in the config: export[${params.index}]${entryPath}\n  ${params.reason.split('\n').join('\n  ')}`,
			{
				cause: params.cause,
			},
		);
		this.name = 'InvalidConfiguredExportError';
		this.index = params.index;
	}
}

/** The paths of a configured export, as a list. */
function configuredPaths(entry: ExportUserConfig): string[] {
	return typeof entry.path === 'string' ? [entry.path] : [...entry.path];
}

/**
 * Refuse, when the config is loaded, an entry of `UserConfig.export` the end-of-run step could not
 * write: no path, a path whose extension is not `.ts`, `.js` or `.json` (unless the entry has a
 * `format`, whose string is written whatever the extension; the writer's own refusal, as for
 * `--export-all`), a `format` that is not a function, a blank `devChainName` (the writer refuses it
 * too, but only after the deployment), and the REMOVED fields `all` and `namedExports` (every
 * configured export covers every environment, ADR 0026), each with what to write instead.
 * Each refusal is an {@link InvalidConfiguredExportError} naming the entry.
 */
export function validateConfiguredExports(exports: readonly ExportUserConfig[] | undefined): void {
	if (exports === undefined) {
		return;
	}
	if (!Array.isArray(exports)) {
		throw new Error(`invalid export in the config: 'export' must be a list of entries ({path: '...'})`);
	}
	for (const [index, entry] of exports.entries()) {
		const fail = (reason: string, cause?: unknown) => new InvalidConfiguredExportError({index, entry, reason, cause});
		if (typeof entry !== 'object' || entry === null) {
			throw fail(`an export entry must be an object with a 'path' ({path: 'web/contracts.ts'})`);
		}
		// Read as `unknown`: a JavaScript config is not type checked.
		const rawPath: unknown = entry.path;
		const paths: string[] | undefined =
			typeof rawPath === 'string'
				? [rawPath]
				: Array.isArray(rawPath) && rawPath.every((p: unknown) => typeof p === 'string')
					? (rawPath as string[])
					: undefined;
		if (paths === undefined || paths.length === 0 || paths.some((p) => p.trim() === '')) {
			throw fail(`'path' must be a file path, or a list of them, ending in .ts, .js or .json`);
		}
		// The removed fields, refused by name rather than ignored: an entry that still says `all: false`
		//  would otherwise turn, silently, into a file of every environment. Read as `unknown`: a
		//  JavaScript config is not type checked, and a TypeScript one no longer accepts them.
		const removed = entry as {all?: unknown; namedExports?: unknown};
		if (removed.all !== undefined) {
			throw fail(
				`'all' was removed: every configured export covers every environment\n` +
					(removed.all === false
						? `to write one environment's file, give the entry a 'format' function: its second argument's ` +
							`'environment' is the environment the export is written for (the deploy run's, or rocketh-export -e's)`
						: `drop 'all'`),
			);
		}
		if (removed.namedExports !== undefined) {
			throw fail(
				`'namedExports' was removed: every configured export covers every environment, whose deployment names collide\n` +
					`to write one named export per deployment, give the entry a 'format' function and write them from its ` +
					`second argument's 'environment' (its 'chain' and 'contracts')`,
			);
		}
		// Read as `unknown`: a JavaScript config is not type checked.
		const format: unknown = entry.format;
		if (format !== undefined && typeof format !== 'function') {
			throw fail(`'format' must be a function that returns the file's contents (a string, or a promise of one)`);
		}
		// With `format`, the extension picks nothing (the formatter's string is written as is), so any
		//  extension is accepted.
		if (format === undefined) {
			try {
				resolveExportPaths(paths);
			} catch (error) {
				throw fail(error instanceof Error ? error.message : String(error), error);
			}
		}
		if (
			entry.devChainName !== undefined &&
			(typeof entry.devChainName !== 'string' || entry.devChainName.trim() === '')
		) {
			throw fail(`'devChainName' must be a non-empty name, e.g. "my-project (dev)", or be left out`);
		}
	}
}

/**
 * Thrown at the end of a run whose deployment SUCCEEDED and was saved, but where at least one export
 * request failed to write. Every request (and the `--write-transactions` sink) was attempted first;
 * each failed request left its previous file(s) untouched (the writer refuses before writing).
 *
 * The run's outcome is a failure (the command exits non-zero) because a project that asked for the
 * file ships what the file says: a stale file with a green exit is the silent failure the writer
 * refuses everywhere else. The message says the deployment itself is fine, so nobody re-deploys to
 * fix an export.
 */
export class RunExportError extends Error {
	readonly environmentName: string;
	readonly failures: RunExportFailure[];

	constructor(params: {
		environmentName: string;
		failures: RunExportFailure[];
		/**
		 * The deployments folder the run saved to. Named in the suggested re-run (`-d <folder>`) unless it
		 * is the default, so the re-run reads the records this run wrote.
		 */
		deploymentsFolder?: string;
	}) {
		const lines = [
			`the deployment of environment '${params.environmentName}' succeeded and was saved, but ` +
				`${params.failures.length === 1 ? 'an export' : 'some exports'} failed:`,
		];
		for (const failure of params.failures) {
			const reason = failure.error instanceof Error ? failure.error.message : String(failure.error);
			lines.push(
				`  - ${describeRequest(failure.request, failure.configIndex)}${failure.request.namedExports ? ' (named exports)' : ''}${failure.formatted ? ' (format function)' : ''}:`,
			);
			lines.push(...reason.split('\n').map((line) => `      ${line}`));
		}
		// A request from the command line is re-run with its own flags; a configured export (a `format`
		//  entry included) by `rocketh-export` with no output flag, which writes every configured export
		//  exactly as this step does: `-e` hands its `format` functions the same environment this run did.
		const fromFlags = params.failures.filter((failure) => failure.configIndex === undefined);
		const folder =
			params.deploymentsFolder !== undefined && params.deploymentsFolder !== 'deployments'
				? ` -d ${params.deploymentsFolder}`
				: '';
		const reruns = [
			...(params.failures.some((failure) => failure.configIndex !== undefined)
				? [
						`rocketh-export${folder} -e ${params.environmentName}   (writes every configured export, format functions included)`,
					]
				: []),
			...(fromFlags.some((failure) => !failure.request.all)
				? [`rocketh-export${folder} -e ${params.environmentName} --out <path>`]
				: []),
			...(fromFlags.some((failure) => failure.request.all) ? [`rocketh-export${folder} --all --out <path>`] : []),
		];
		lines.push(
			`  the previous file at each failed path was left untouched; there is no need to deploy again: ` +
				`fix the cause and re-run the export:`,
			...reruns.map((rerun) => `    ${rerun}`),
		);
		super(lines.join('\n'));
		this.name = 'RunExportError';
		this.environmentName = params.environmentName;
		this.failures = params.failures;
	}
}

/**
 * Refuse, BEFORE the run starts, an export request the step could not write: a path whose extension
 * is not `.ts`, `.js` or `.json`, `namedExports` with a `.json` path (both through the writer's own
 * `resolveExportPaths`, so the refusal is exactly `rocketh-export --out`'s), `namedExports` with `all`
 * (the writer's own `named-exports-with-all` refusal, as `rocketh-export --all --named-exports`), and a
 * request with no path at all.
 */
export function validateRunExportRequests(requests: readonly RunExportRequest[] | undefined): void {
	for (const request of requests ?? []) {
		if (request.out.length === 0) {
			throw new Error('an export request needs at least one output path (.ts, .js or .json)');
		}
		if (request.all && request.namedExports) {
			throw new InvalidExportPathError({reason: 'named-exports-with-all', paths: [...request.out]});
		}
		resolveExportPaths(request.out, {namedExports: request.namedExports});
	}
}

/** Comma separated paths, trimmed, empty segments dropped (as `--tags` is read). */
function splitPaths(value: string): string[] {
	return value
		.split(',')
		.map((p) => p.trim())
		.filter((p) => p !== '');
}

/**
 * The export requests a deploy command's `--export <paths>`, `--export-all <paths>` and
 * `--named-exports` ask for, or `undefined` when none is given. Shared by the `rocketh` CLI and
 * hardhat-deploy's `deploy` task, so the two commands map their flags to the same run parameters.
 *
 * Each value is comma separated; segments are trimmed and empty ones dropped (as `--tags` is read).
 * `--export` comes first in the list, then `--export-all`; both are written. Refused, all of it
 * before the run: a value that names no path, `--named-exports` without `--export`, `--named-exports`
 * with `--export-all` (whether or not `--export` is also given: it is one run-wide switch, and named
 * exports take the deployments' names, which collide across environments), and every path the
 * writer would refuse ({@link validateRunExportRequests}).
 */
export function parseExportOption(options: {
	export?: string;
	exportAll?: string;
	namedExports?: boolean;
}): RunExportRequest[] | undefined {
	if (options.exportAll !== undefined && options.namedExports) {
		throw new Error(
			"--named-exports cannot apply to --export-all: the deployments' names collide across environments, " +
				'so one file cannot hold one named export per deployment\n' +
				'  drop --named-exports (--export-all writes the object form, keyed by chain id then environment name), ' +
				'or export this environment with named exports in a separate run (--export <path>.ts --named-exports)',
		);
	}
	if (options.export === undefined && options.exportAll === undefined) {
		if (options.namedExports) {
			throw new Error(
				'--named-exports applies to the --export paths, and none was given: pass --export <path>.ts or --export <path>.js',
			);
		}
		return undefined;
	}
	const requests: RunExportRequest[] = [];
	if (options.export !== undefined) {
		const out = splitPaths(options.export);
		if (out.length === 0) {
			throw new Error('--export needs a file path to write to (.ts, .js or .json).');
		}
		requests.push({out, ...(options.namedExports ? {namedExports: true} : {})});
	}
	if (options.exportAll !== undefined) {
		const out = splitPaths(options.exportAll);
		if (out.length === 0) {
			throw new Error('--export-all needs a file path to write to (.ts, .js or .json).');
		}
		requests.push({out, all: true});
	}
	validateRunExportRequests(requests);
	return requests;
}

/** Where the step's notices go. A parameter so a test can capture them; the console otherwise (ADR 0009). */
export type RunExportNotices = {
	warn(message: string): void;
};

const consoleNotices: RunExportNotices = {warn: (message) => console.warn(message)};

/** How a message names an export: `configured export[<index>], ` for a config entry, then what and where. */
export function describeRequest(request: RunExportRequest, configIndex?: number): string {
	return (
		`${configIndex !== undefined ? `configured export[${configIndex}], ` : ''}` +
		`${request.all ? 'export of every environment' : 'export'} to ${request.out.join(', ')}`
	);
}

function skipped(job: ExportJob, why: string): string {
	return `${describeRequest(job.request, job.configIndex)} skipped: ${why}; the previous file was left untouched`;
}

/**
 * One export the step runs: a request from the run parameters, or an entry of `UserConfig.export`
 * (`configIndex` set) with the writer options only a config entry has.
 */
export type ExportJob = {
	request: RunExportRequest;
	configIndex?: number;
	includeBytecode?: boolean;
	devChainName?: string;
	/**
	 * The entry's `format` function: the keyed export data and the environment the export is written
	 * for go to it, and the string it returns is written to every path, instead of a built-in format.
	 */
	format?: ExportFormatter;
};

/**
 * The step's list: every export declared in config first, in order, then the run parameters' requests
 * (`--export`, `--export-all`), which ADD to them. Every configured entry is an all-environment
 * export (ADR 0026).
 */
function planExports(
	configured: readonly ExportUserConfig[] | undefined,
	requests: readonly RunExportRequest[] | undefined,
): ExportJob[] {
	return [...planConfiguredExports(configured), ...(requests ?? []).map((request): ExportJob => ({request}))];
}

/**
 * The jobs of the exports declared in config, in order, each carrying its index. The one mapping from
 * a config entry to what is written, shared by the deploy step and `rocketh-export` (see
 * `exportConfiguredDeployments`), so both write the same files for the same entry.
 */
export function planConfiguredExports(configured: readonly ExportUserConfig[] | undefined): ExportJob[] {
	return (configured ?? []).map((entry, configIndex): ExportJob => ({
		// Every configured export covers every environment (ADR 0026).
		request: {out: configuredPaths(entry), all: true},
		configIndex,
		includeBytecode: entry.bytecode,
		devChainName: entry.devChainName,
		...(entry.format !== undefined ? {format: entry.format} : {}),
	}));
}

/**
 * Report one skip. A configured export skipped because the run does not save is logged at DEBUG only:
 * a run that does not save is usually a test (`@rocketh/forge` runs every fixture with
 * `saveDeployments: false`), and a notice per run for a file nobody asked for on that run is noise.
 * A request from the command line was asked for on this run, so its skip is always a notice.
 */
function reportSkip(job: ExportJob, message: string, notices: RunExportNotices, quietForConfig: boolean): void {
	if (quietForConfig && job.configIndex !== undefined) {
		logger.debug(message);
	} else {
		notices.warn(message);
	}
}

/**
 * Say, for each request, that the export was skipped because the run did not succeed. Called with
 * the run's own error still propagating: this changes nothing about the outcome.
 *
 * A run that threw (a step deferred under the `throw` policy included) does not publish the
 * addresses of an unfinished deployment.
 */
export function reportExportsSkippedAfterFailedRun(
	requests: readonly RunExportRequest[] | undefined,
	notices: RunExportNotices = consoleNotices,
	options: {
		/** The exports declared in config (`UserConfig.export`), skipped as well. */
		configured?: readonly ExportUserConfig[];
		/**
		 * The run was told not to save (`saveDeployments: false`): the configured exports would have been
		 * skipped anyway, so their skip is logged at debug level only (see {@link runExportStep}).
		 */
		notSaving?: boolean;
	} = {},
): void {
	for (const job of planExports(options.configured, requests)) {
		reportSkip(
			job,
			skipped(job, 'the run failed, and an unfinished deployment is not exported'),
			notices,
			options.notSaving === true,
		);
	}
}

/**
 * The entry of `environmentName` in the keyed export data (the same object), or `undefined` when no
 * environment is named or the named one holds no deployment. Environment names are folder names, so
 * one appears under at most one chain id.
 */
function environmentIn(
	byChain: ExportedDeploymentsByChain,
	environmentName: string | undefined,
): ExportedDeployments | undefined {
	if (environmentName === undefined) {
		return undefined;
	}
	for (const environments of Object.values(byChain)) {
		const found = environments[environmentName];
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

/**
 * Render a configured export that has a `format` function: build the keyed export data with the writer
 * (`collectAllDeployments`, so it is exactly what the built-in formats serialize, `bytecode` /
 * `devChainName` applied, and checked against the chain first with `verify`), hand it to `format`
 * with the environment the export is written for, await the result, and render it, as is, for every
 * path.
 *
 * A `format` that returns `undefined` renders no file (the previous ones stay, by its own choice); one
 * that throws, rejects or returns something else is a failure, and nothing is rendered.
 * A `NoDeploymentsError` from the collect propagates, so the caller decides what nothing to export
 * means (the deploy step skips the export; `rocketh-export` fails).
 */
async function renderFormatted(
	config: ResolvedUserConfig,
	environmentName: string | undefined,
	job: ExportJob,
	format: ExportFormatter,
	verification: ExportJobVerification,
): Promise<ExportFile[]> {
	const deployments = await collectAllDeployments(config, {
		...(job.includeBytecode ? {includeBytecode: true} : {}),
		...(job.devChainName !== undefined ? {devChainName: job.devChainName} : {}),
		...(verification.verify ? {verify: true, connectProvider: verification.connectProvider} : {}),
	});

	let content: unknown;
	try {
		content = await format(deployments, {environment: environmentIn(deployments, environmentName)});
	} catch (error) {
		throw new Error(`the format function threw: ${error instanceof Error ? error.message : String(error)}`, {
			cause: error,
		});
	}
	if (content === undefined) {
		// The function's own choice (typically a file of one environment, with none given): nothing is
		//  written and the previous file stays. Not a notice: nothing went wrong.
		logger.debug(
			`${describeRequest(job.request, job.configIndex)}: the format function returned undefined, nothing written`,
		);
		return [];
	}
	if (typeof content !== 'string') {
		throw new Error(
			`the format function returned ${content === null ? 'null' : typeof content}, not a string: ` +
				`it must return the file's contents (a string, or a promise of one), or undefined to write nothing`,
		);
	}
	return job.request.out.map((file) => ({path: file, content: content as string}));
}

/** Whether to check an export against the chain before rendering it, and how to connect to it. */
export type ExportJobVerification = {
	verify?: boolean;
	connectProvider?: ExportProviderConnector;
};

/**
 * Render one export job, without writing anything: its `format` function (handed the environment
 * `environmentName` names, if any), or the built-in writer for every environment (`all`) or for
 * `environmentName`. The ONE renderer behind the deploy step and `rocketh-export`'s configured
 * exports, so the two write byte-identical files for the same records, entry and environment. Every
 * refusal (and, with `verify`, the on-chain check) happens here.
 *
 * `environmentName` is the environment the export is written for: the deploy run's, or the one
 * `rocketh-export -e` names; `undefined` for a bare `rocketh-export`. A single-environment request
 * (`--export`, not `all`) needs it.
 */
export async function renderExportJob(
	config: ResolvedUserConfig,
	environmentName: string | undefined,
	job: ExportJob,
	verification: ExportJobVerification = {},
): Promise<ExportFile[]> {
	const {request} = job;
	// Only a configured export carries these; `undefined` is what the flags pass today.
	const writerOptions = {
		out: request.out,
		...(job.includeBytecode ? {includeBytecode: true} : {}),
		...(job.devChainName !== undefined ? {devChainName: job.devChainName} : {}),
		...(verification.verify ? {verify: true, connectProvider: verification.connectProvider} : {}),
	};
	if (job.format) {
		return renderFormatted(config, environmentName, job, job.format, verification);
	}
	if (request.all) {
		return (await renderAllDeployments(config, writerOptions)).files;
	}
	if (environmentName === undefined) {
		throw new Error(`an export of one environment needs the environment's name`);
	}
	return renderDeployments(config, environmentName, {...writerOptions, namedExports: request.namedExports});
}

/**
 * Run every export against what the run left recorded: the exports declared in config
 * (`config.export`, see {@link planExports}), then the run parameters' requests, which ADD to them.
 * Called once, after a run whose
 * scripts all returned (a deferral caught by `catchUnknownSigner` included: that run returned
 * normally and exports what is recorded).
 *
 * Skipped, with a notice and nothing written (so the previous file is untouched), and NOT a failure:
 * - on a FORK run (`env.network.fork`): its records are a rehearsal;
 * - when the run did NOT SAVE its deployments (`env.context.saveDeployments`, the resolved value:
 *   an in-memory network, `--save-deployments false`); a fork never saves either (ADR 0023), it is
 *   checked first only so its notice names the fork. A CONFIGURED export skipped for not saving is
 *   logged at debug level only (see {@link reportSkip}); a request from the run parameters gets the notice;
 * - when the environment holds no deployment after the run (the writer's `NoDeploymentsError`), or,
 *   for an all-environment request, when no environment under the deployments folder holds one.
 *   This is about what the folder HOLDS: a re-run that deploys nothing new still exports.
 *
 * An all-environment request (`all`) is gated on THIS run exactly like the others: it publishes the
 * other environments' records as they already are, but only once this run succeeded and saved.
 *
 * Any other failure of a request is collected, the remaining requests are still attempted, and the
 * step then throws {@link RunExportError}.
 */
export async function runExportStep(params: {
	config: ResolvedUserConfig;
	env: Pick<Environment, 'name' | 'network' | 'context'>;
	requests: readonly RunExportRequest[] | undefined;
	notices?: RunExportNotices;
}): Promise<void> {
	const {config, env} = params;
	const jobs = planExports(config.export, params.requests);
	const notices = params.notices ?? consoleNotices;
	if (jobs.length === 0) {
		return;
	}

	if (env.network.fork) {
		for (const job of jobs) {
			notices.warn(
				skipped(job, `this run is a fork of '${env.network.fork.networkName}', and a fork's records are a rehearsal`),
			);
		}
		return;
	}
	if (!env.context.saveDeployments) {
		for (const job of jobs) {
			reportSkip(
				job,
				skipped(
					job,
					`this run did not save its deployments (an in-memory network, or saving turned off with --save-deployments false)`,
				),
				notices,
				true,
			);
		}
		return;
	}

	const failures: RunExportFailure[] = [];
	for (const job of jobs) {
		const {request} = job;
		try {
			// No `verify`: no on-chain verification inside a run (see the module comment). Each job is
			//  written on its own, once rendered: a failed job does not hold back the others.
			writeExportFiles(await renderExportJob(config, env.name, job));
		} catch (error) {
			if (error instanceof NoDeploymentsError) {
				notices.warn(
					skipped(
						job,
						request.all
							? `no environment holds a deployment under '${config.deployments}' after this run`
							: `environment '${env.name}' holds no deployment after this run`,
					),
				);
				continue;
			}
			failures.push({
				request,
				error,
				...(job.configIndex !== undefined ? {configIndex: job.configIndex} : {}),
				...(job.format ? {formatted: true} : {}),
			});
		}
	}
	if (failures.length > 0) {
		throw new RunExportError({environmentName: env.name, failures, deploymentsFolder: config.deployments});
	}
}
