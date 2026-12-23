import {describeRpcFailure, ForkSigningRefusedError, UnconfirmedForkError, UnresolvableAccountsError} from 'rocketh';
import {toExecutionParams, type RockethCLIOptions} from './cli-options.js';
import type {NodeExecutionParams} from './execution-params.js';
import {InProcessChainUnavailableError} from './in-process-chain.js';
import {RunExportError} from './run-export.js';

/** Where the bin script reports a failure. A parameter, so a test can capture both. */
export type CLIReporter = {
	error(message: string): void;
	exit(code: number): void;
};

const processReporter: CLIReporter = {
	error: (message) => console.error(message),
	exit: (code) => process.exit(code),
};

/**
 * The bin script's option boundary: the parsed options as execution parameters (see
 * `toExecutionParams`), or, when an option value is refused (a bad flag, contradicting fee options,
 * `--is-fork --save-deployments`), the refusal's message on stderr and exit code 1, with no stack
 * trace. Returns `undefined` only when the reporter's `exit` returns, which the process reporter
 * never does.
 */
export function executionParamsFromCLI(
	options: RockethCLIOptions,
	reporter: CLIReporter = processReporter,
): NodeExecutionParams | undefined {
	try {
		return toExecutionParams(options);
	} catch (err) {
		reporter.error(err instanceof Error ? err.message : String(err));
		reporter.exit(1);
		return undefined;
	}
}

/**
 * Run the deployment the `rocketh` bin script was asked for, reporting a CONFIGURATION mistake the
 * way a bad flag is reported: its message on stderr and a non-zero exit, with no stack trace. A
 * stack trace says "rocketh crashed", which sends the user looking for a bug that is not there.
 *
 * The errors that are known to be configuration mistakes are reported this way, today the named
 * accounts that cannot be resolved (`UnresolvableAccountsError`, whose default message already
 * gives the fix for this entry point: the `accounts` of `rocketh/config.ts`), a fork run whose node
 * does not confirm it is a fork (`UnconfirmedForkError`), a fork run that cannot follow
 * `whenForked.signTransactions` (`ForkSigningRefusedError`), a `memory` run without the packages its
 * chain needs (`InProcessChainUnavailableError`), and an export that failed after a
 * successful deployment (`RunExportError`, whose message says which path failed and that the deployment
 * was saved). So is a failure that has no stack trace to show: a node's refusal (the deployer has no
 * funds, say), a node that cannot be reached, anything thrown that is not an
 * error (`describeRpcFailure`). Anything else is rethrown untouched, so a genuine bug keeps its stack.
 */
export async function runFromCLI(run: () => Promise<unknown>, reporter: CLIReporter = processReporter): Promise<void> {
	try {
		await run();
	} catch (err) {
		if (
			err instanceof UnresolvableAccountsError ||
			err instanceof UnconfirmedForkError ||
			err instanceof ForkSigningRefusedError ||
			err instanceof InProcessChainUnavailableError ||
			err instanceof RunExportError
		) {
			reporter.error(err.message);
			reporter.exit(1);
			return;
		}
		const failure = describeRpcFailure(err);
		if (failure !== undefined) {
			reporter.error(failure);
			reporter.exit(1);
			return;
		}
		throw err;
	}
}
