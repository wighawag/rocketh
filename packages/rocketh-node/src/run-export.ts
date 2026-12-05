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
 * `--export-all` is one more request in the same list (and exports declared in config will be too),
 * not a further step.
 *
 * A run passes NO provider to the writer, so there is no on-chain verification inside a run: right
 * after a deployment a load-balanced RPC can still answer from a node that has not seen the new
 * blocks, and checking `eth_chainId` and the code at every address would fail good deployments.
 * Verification stays opt-in, later, with `rocketh-export --verify`.
 */
import type {Environment, ResolvedUserConfig} from '@rocketh/core/types';
import {
	exportAllDeployments,
	exportDeployments,
	InvalidExportPathError,
	NoDeploymentsError,
	resolveExportPaths,
} from './export.js';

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
};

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

	constructor(params: {environmentName: string; failures: RunExportFailure[]}) {
		const lines = [
			`the deployment of environment '${params.environmentName}' succeeded and was saved, but ` +
				`${params.failures.length === 1 ? 'an export' : 'some exports'} failed:`,
		];
		for (const failure of params.failures) {
			const reason = failure.error instanceof Error ? failure.error.message : String(failure.error);
			lines.push(`  - ${describeRequest(failure.request)}${failure.request.namedExports ? ' (named exports)' : ''}:`);
			lines.push(...reason.split('\n').map((line) => `      ${line}`));
		}
		const reruns = [
			...(params.failures.some((failure) => !failure.request.all)
				? [`rocketh-export -e ${params.environmentName} --out <path>`]
				: []),
			...(params.failures.some((failure) => failure.request.all) ? [`rocketh-export --all --out <path>`] : []),
		];
		lines.push(
			`  the previous file at each failed path was left untouched; fix the cause and re-run the export ` +
				`(${reruns.join(', or ')}), there is no need to deploy again`,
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

function describeRequest(request: RunExportRequest): string {
	return `${request.all ? 'export of every environment' : 'export'} to ${request.out.join(', ')}`;
}

function skipped(request: RunExportRequest, why: string): string {
	return `${describeRequest(request)} skipped: ${why}; the previous file was left untouched`;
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
): void {
	for (const request of requests ?? []) {
		notices.warn(skipped(request, 'the run failed, and an unfinished deployment is not exported'));
	}
}

/**
 * Run every export request against what the run left recorded. Called once, after a run whose
 * scripts all returned (a deferral caught by `catchUnknownSigner` included: that run returned
 * normally and exports what is recorded).
 *
 * Skipped, with a notice and nothing written (so the previous file is untouched), and NOT a failure:
 * - on a FORK run (`env.network.fork`): its records are a rehearsal;
 * - when the run did NOT SAVE its deployments (`env.context.saveDeployments`, the resolved value:
 *   an in-memory network, `--save-deployments false`); a fork never saves either (ADR 0023), it is
 *   checked first only so its notice names the fork;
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
	const requests = params.requests ?? [];
	const notices = params.notices ?? consoleNotices;
	if (requests.length === 0) {
		return;
	}

	if (env.network.fork) {
		for (const request of requests) {
			notices.warn(
				skipped(
					request,
					`this run is a fork of '${env.network.fork.networkName}', and a fork's records are a rehearsal`,
				),
			);
		}
		return;
	}
	if (!env.context.saveDeployments) {
		for (const request of requests) {
			notices.warn(
				skipped(
					request,
					`this run did not save its deployments (an in-memory network, or saving turned off with --save-deployments false)`,
				),
			);
		}
		return;
	}

	const failures: RunExportFailure[] = [];
	for (const request of requests) {
		try {
			// No `provider`, no `verify`: no on-chain verification inside a run (see the module comment).
			if (request.all) {
				await exportAllDeployments(config, {out: request.out});
			} else {
				await exportDeployments(config, env.name, {out: request.out, namedExports: request.namedExports});
			}
		} catch (error) {
			if (error instanceof NoDeploymentsError) {
				notices.warn(
					skipped(
						request,
						request.all
							? `no environment holds a deployment under '${config.deployments}' after this run`
							: `environment '${env.name}' holds no deployment after this run`,
					),
				);
				continue;
			}
			failures.push({request, error});
		}
	}
	if (failures.length > 0) {
		throw new RunExportError({environmentName: env.name, failures});
	}
}
