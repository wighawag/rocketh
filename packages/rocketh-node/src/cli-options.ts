import {Command} from 'commander';
import {refuseSavingAForkRun, resolveRunFeeDefaults} from 'rocketh';
import type {ForkInput, UnknownSignerPolicy} from '@rocketh/core/types';
import type {NodeExecutionParams} from './execution-params.js';
import {parseFeeOption} from './fee-option.js';
import {parseExportOption} from './run-export.js';

export {parseFeeOption};

/**
 * The `rocketh` command's OPTION SURFACE, defined here rather than in `cli.ts` so that it can be
 * parsed by a test. `cli.ts` is a bin script: importing it runs a deployment, so nothing in it is
 * reachable from a test, and the flags it declares would otherwise be pinned by nothing.
 *
 * The version is a parameter because reading `package.json` is the bin script's business.
 */
export function buildCLIProgram(version: string): Command {
	const commandName = 'rocketh';
	return new Command()
		.name(commandName)
		.version(version)
		.usage(`${commandName}`)
		.description('execute deploy scripts and store the deployments')
		.option('-s, --scripts <value>', 'path the folder containing the deploy scripts to execute')
		.option('-t, --tags <value>', 'comma separated list of tags to execute')
		.option('-d, --deployments <value>', 'folder where deployments are saved')
		.option('--skip-gas-report', 'if set skip gas report')
		.option('--log-events', 'if set, print the events of each transaction, by name')
		.option('--log-level <value>', 'set the log level')
		.option(
			'--skip-prompts',
			"if set skip any prompts, except for a keystore's password (this also forces --on-unknown-signer throw)",
		)
		.option(
			'--on-unknown-signer <value>',
			"what to do when a transaction's `from` cannot be signed for: throw | ask | auto (default: auto)",
		)
		.option('--save-deployments', 'if set, save deployments (an error together with --is-fork: a fork run never saves)')
		.option('--reset', 'if set, delete all deployments first')
		.requiredOption('-e, --environment <value>', 'environment to use')
		.option(
			'--is-fork',
			// An ASSERTION about the node this run attaches to, which is what the user is telling us,
			//  and the description says so in that voice. The reserved name `--fork` reads as an
			//  IMPERATIVE, and rocketh forks nothing: it attaches to a node somebody else forked. See
			//  the naming section of ADR 0014, and `resolveEnvironmentInput` below.
			'the node being attached to is a fork of the environment named by -e (its deployments are read, and not written)',
		)
		.option(
			'--write-transactions <file>',
			// Named for the WRITE, not for the capture. A run remembers what it broadcast whether or
			//  not this flag is given (`env.capturedTransactions`), so `--capture-transactions` would
			//  assert a capability this flag does not control and send a plugin author looking for a
			//  flag to get the in-process list. Same discipline as `--is-fork` above.
			// The description says WHEN, because that is the surprising half: a run that throws writes
			//  nothing rather than a partial batch. It must not suggest the path can be a stream: the
			//  write is atomic via write-then-rename, which REPLACES the path rather than writing into
			//  it.
			'write the transactions this run broadcast, in order, as JSON to <file> (only when the run succeeds)',
		)
		.option(
			// The `rocketh-export --out` vocabulary: the extension picks the form. Validated before the run.
			'--export <paths>',
			"after a successful run that saved its deployments, export this environment's deployments to <paths> (comma separated; .ts, .js or .json picks the format; skipped on a fork)",
		)
		.option(
			// The `rocketh-export --all --out` writer, run in the same end-of-run step as `--export`.
			'--export-all <paths>',
			"after a successful run that saved its deployments, export every environment's deployments into one file keyed by chain id then environment name, to <paths> (comma separated; .ts, .js or .json picks the format; skipped on a fork)",
		)
		.option(
			'--named-exports',
			'write the --export .ts / .js paths as one named export per deployment (refused with --export-all)',
		)
		.option(
			// RUN-LEVEL fee defaults, in wei, for every transaction whose call states no fee option.
			//  The kebab-case spelling is this CLI's own (`--on-unknown-signer`) and mirrors the field
			//  names; the FIRST long flag of each is hardhat-deploy v1's spelling, accepted as an
			//  alias (commander allows two long flags and keys the option by the LAST one, so the
			//  parsed key stays `gasPrice` and so on).
			'--gasprice, --gas-price <wei>',
			'legacy gas price in wei for every transaction whose call sets no fee option: they are sent as legacy (type 0) transactions',
		)
		.option(
			'--maxfee, --max-fee-per-gas <wei>',
			'EIP-1559 max fee per gas in wei for every transaction whose call sets no fee option (cannot be combined with --gas-price)',
		)
		.option(
			'--priorityfee, --max-priority-fee-per-gas <wei>',
			'EIP-1559 max priority fee per gas in wei for every transaction whose call sets no fee option (cannot be combined with --gas-price)',
		)
		.addHelpText(
			'after',
			"\nTo store the secrets of `localAccounts`, encrypted, in Hardhat's keystore: rocketh keystore --help",
		);
}

/**
 * What commander PARSES the option surface above into: one key per declared flag, in commander's
 * own shapes. A value-taking option is a `string` (commander does no conversion), a boolean flag
 * is `true` when given and ABSENT otherwise, and `environment` is required so it is always there.
 *
 * This type is the whole point of `toExecutionParams` below. It is deliberately NOT core's
 * `ExecutionParams`: the two differ, they differ per option, and asserting one to be the other is
 * what let `--tags` ship broken from `e2dbd6f7` until it was noticed (see `toExecutionParams`).
 * Declaring the parsed shape honestly is what turns the difference into something the compiler
 * can see.
 *
 * Keep it in step with `buildCLIProgram`: `packages/rocketh-node/test/cli-tags.test.ts` asserts
 * the declared options and these keys are the same set, so a flag added without a key here (the
 * step at which its core shape gets thought about at all) goes red rather than silently never
 * reaching core.
 */
export type RockethCLIOptions = {
	scripts?: string;
	tags?: string;
	deployments?: string;
	skipGasReport?: boolean;
	logEvents?: boolean;
	/** Read by the bin script to configure the logger; core has no home for it. */
	logLevel?: string;
	skipPrompts?: boolean;
	onUnknownSigner?: string;
	saveDeployments?: boolean;
	reset?: boolean;
	environment: string;
	isFork?: boolean;
	writeTransactions?: string;
	export?: string;
	exportAll?: string;
	namedExports?: boolean;
	gasPrice?: string;
	maxFeePerGas?: string;
	maxPriorityFeePerGas?: string;
};

/**
 * What core is told the run is against: an environment NAME, or the `ForkInput` that says the
 * node is simulating that network.
 *
 * `-e mainnet --is-fork` carries everything a fork input needs, because a fork run's environment
 * name IS the forked network's name: it is the deployment folder the run reads, which is the
 * whole point of forking (ADR 0014). Nothing else is inferred here, and above all no `chainId`:
 * `@rocketh/node` does hold a name-to-chain map, but it is keyed by viem's kebab-cased chain name
 * (mainnet's key is `ethereum`), so a match against an environment name would be a coincidence.
 * The run instead asks the node itself, which on a fork is both possible and honest.
 */
export function resolveEnvironmentInput(
	options: Pick<RockethCLIOptions, 'environment' | 'isFork'>,
): string | ForkInput {
	return options.isFork ? {fork: options.environment} : options.environment;
}

const UNKNOWN_SIGNER_POLICIES: readonly UnknownSignerPolicy[] = ['throw', 'ask', 'auto'];

function isUnknownSignerPolicy(value: string): value is UnknownSignerPolicy {
	return (UNKNOWN_SIGNER_POLICIES as readonly string[]).includes(value);
}

/**
 * The run-level policy for an `unsignable` `from`, or `undefined` to leave it to config (chain,
 * then top-level). Commander hands over whatever the user typed, so the value is validated here
 * rather than passed on raw.
 *
 * `--skip-prompts` says "skip any prompts", and the interactive unknown-signer resolver IS a
 * prompt, so it must force `throw` rather than only silencing the reset/gas-price confirmations.
 * It wins over an explicit value: asking to be prompted AND not prompted is a contradiction, and
 * the safe half is not prompting.
 *
 * Throwing is how the refusal LEAVES this module: it is the bin script that owns talking to a
 * terminal, so `cli.ts` turns this into the same message on stderr and the same exit code it
 * always printed. Exiting from here instead would make the option surface untestable.
 */
export function resolveUnknownSignerPolicy(
	options: Pick<RockethCLIOptions, 'skipPrompts' | 'onUnknownSigner'>,
): UnknownSignerPolicy | undefined {
	if (options.skipPrompts) {
		return 'throw';
	}
	const value = options.onUnknownSigner;
	if (value === undefined) {
		// leave it unset so config (chain, then top-level) still decides
		return undefined;
	}
	if (!isUnknownSignerPolicy(value)) {
		throw new Error(
			`invalid --on-unknown-signer value: ${JSON.stringify(value)}. Expected one of: ${UNKNOWN_SIGNER_POLICIES.join(', ')}.`,
		);
	}
	return value;
}

/**
 * The tags to select scripts by, as core's contract states them: a LIST, or `undefined` for no
 * filter at all.
 *
 * The option is documented as "comma separated", and a script tag containing a comma is refused
 * by an explicit throw in the executor's selection loop, so splitting on `,` is unambiguous.
 *
 * Segments are TRIMMED and empty ones dropped, so `--tags "a, b"` selects `a` and `b`. The space
 * after a comma is what a person types, and without this it produced the tag `" b"`, which
 * matches nothing and reports itself as "no scripts matched" rather than as a typo. A leading
 * space is never part of a tag anyone meant, so reading it literally served no one.
 *
 * Everything then collapsing to nothing means NO filter, not a filter that matches nothing: that
 * covers `''`, `' '` and `','` alike. This is the case to keep right, because splitting `''`
 * yields `['']`, a non-empty list, so the filter would ENGAGE and select no scripts — a run that
 * silently does no work. `--tags ''` means the same as not passing the flag.
 *
 * hardhat-deploy's task option parses identically (`packages/hardhat-deploy/src/tasks/deploy.ts`);
 * the two entry points must not disagree about what a tag is.
 */
export function parseTags(value: string | undefined): string[] | undefined {
	if (value === undefined) {
		return undefined;
	}
	const tags = value
		.split(',')
		.map((tag) => tag.trim())
		.filter((tag) => tag !== '');
	return tags.length > 0 ? tags : undefined;
}

/**
 * Where the transactions this run broadcast are to be written, or `undefined` to write nothing.
 *
 * An EMPTY value is REFUSED rather than read as "no file", which is the opposite of how
 * `--tags ''` is read, and deliberately so: an empty tag filter has a true meaning (select
 * everything), while an empty PATH names nothing a file could be written to. Reading it as "no
 * file" would end a successful rehearsal with no batch and nothing on screen to say why, and
 * that is the one outcome an operator cannot detect. Refusing here costs the run nothing,
 * because the boundary is crossed BEFORE the run rather than after it.
 *
 * The refusal LEAVES this module as a throw, exactly as `resolveUnknownSignerPolicy`'s does: the
 * bin script owns talking to a terminal and turns it into a message on stderr and an exit code.
 */
export function resolveWriteTransactionsPath(
	options: Pick<RockethCLIOptions, 'writeTransactions'>,
): string | undefined {
	const value = options.writeTransactions;
	if (value === undefined) {
		return undefined;
	}
	if (value.trim() === '') {
		throw new Error('--write-transactions needs a file path to write to.');
	}
	return value;
}

/**
 * The CLI's BOUNDARY: commander's parsed options in, the run parameters out, one explicit entry
 * per option. Those are core's `ExecutionParams` plus what only a filesystem runtime
 * can honour, `writeTransactions` and `export` (see `NodeExecutionParams`).
 *
 * It is explicit because the alternative was tried and failed three times. `cli.ts` used to hand
 * core `...(options as ExecutionParams)` and then hand-write a fix-up for each option whose CLI
 * shape did not match its core shape. A cast tells the compiler to stop checking, so `--tags`
 * (a `string` reaching a `string[]` field) type-checked and shipped: the selection loop iterated
 * the value's CHARACTERS, which meant `--tags Token` selected nothing and `--tags cat` selected a
 * script tagged `a`. `--scripts` and `--deployments` were the other half of the same hole: they
 * belong in `ConfigOverrides`, not on the run parameters, so the spread left them as excess
 * properties nothing reads. `onUnknownSigner` and `environment` needed the same kind of fix-up
 * and got it only because a human noticed.
 *
 * With the mapping written out, an option whose CLI shape differs from its core shape is a BUILD
 * error at the one place that has to think about the difference. The order-sensitivity that came
 * with the spread (a transform written before it was silently overwritten) is gone with it.
 *
 * Throws when an option's VALUE is not one core accepts; see `resolveUnknownSignerPolicy`,
 * `resolveWriteTransactionsPath` and `parseFeeOption`, and when the fee options contradict each other
 * (`--gas-price` with `--max-fee-per-gas` or `--max-priority-fee-per-gas`), by core's own
 * `resolveRunFeeDefaults`, which `resolveExecutionParams` runs again for a programmatic caller.
 * Throws as well for `--is-fork --save-deployments`, by core's own `refuseSavingAForkRun`.
 */
export function toExecutionParams(options: RockethCLIOptions): NodeExecutionParams {
	const environment = resolveEnvironmentInput(options);
	// `--is-fork --save-deployments` is refused HERE as well as in core (ADR 0023), so the
	//  contradiction is a message on stderr before config is read or the fork node is dialed.
	refuseSavingAForkRun({environment, saveDeployments: options.saveDeployments});
	return {
		environment,
		tags: parseTags(options.tags),
		askBeforeProceeding: options.skipPrompts ? false : true,
		reportGasUse: options.skipGasReport ? false : true,
		logEvents: options.logEvents,
		// set-only flag: absent must stay `undefined` so core's own default still decides (which is
		//  what keeps a fork run from writing into the forked network's records; given on a fork, it
		//  was refused above)
		saveDeployments: options.saveDeployments,
		reset: options.reset ? true : false,
		onUnknownSigner: resolveUnknownSignerPolicy(options),
		// Folders are CONFIG in core, not run parameters, and the sibling CLIs (`@rocketh/export`,
		//  `@rocketh/doc`, `@rocketh/verifier`) already route `--deployments` through the same
		//  `ConfigOverrides`. An entry left `undefined` overrides nothing (`resolveConfig` skips it),
		//  so the config file keeps answering when the flag is absent.
		config: {
			scripts: options.scripts,
			deployments: options.deployments,
		},
		// A `@rocketh/node` parameter, not one of core's: the path means nothing to a browser-capable
		//  runtime, and the whole of what it does happens after the executor returns (see
		//  `NodeExecutionParams`).
		writeTransactions: resolveWriteTransactionsPath(options),
		// A `@rocketh/node` parameter too, parsed by the function hardhat-deploy's `deploy` task also
		//  calls, so both commands hand the run the same requests. Refused here, before config is read.
		export: parseExportOption({
			export: options.export,
			exportAll: options.exportAll,
			namedExports: options.namedExports,
		}),
		// Run-level fee defaults. Only the ones given become keys, so a run that sets none sends
		//  exactly what it always did. Checked HERE as well as in core so a contradiction is a message
		//  on stderr before anything is read, not a rejection from inside the run.
		...resolveRunFeeDefaults({
			gasPrice: parseFeeOption('--gas-price', options.gasPrice),
			maxFeePerGas: parseFeeOption('--max-fee-per-gas', options.maxFeePerGas),
			maxPriorityFeePerGas: parseFeeOption('--max-priority-fee-per-gas', options.maxPriorityFeePerGas),
		}),
	};
}
