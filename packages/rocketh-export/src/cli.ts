#! /usr/bin/env node
import {
	configurationVariableResolver,
	InvalidConfiguredExportError,
	readAndResolveConfig,
	renderAllDeployments,
	renderConfiguredExports,
	renderDeployments,
	writeExportFiles,
} from '@rocketh/node';
import {describeRpcFailure} from 'rocketh';
import type {ConfigOverrides} from '@rocketh/core/types';
import {ExportError, run, runAll, runConfigured} from './index.js';
import {connectJsonRpcProvider} from './connect.js';
import {Command} from 'commander';
import pkg from '../package.json' with {type: 'json'};

const commandName = 'rocketh-export';

const program = new Command();
program
	.name(commandName)
	.description(
		'export deployments to consume elsewhere; also writes the exports declared in the config (export), unless --only',
	)
	.version(pkg.version)
	.option('-d, --deployments <value>', 'folder where deployments are saved')
	.option(
		'--out <value>',
		'list of filepath where the export will be written, separated by commas; the extension picks the format: .ts (default export as const), .js (default export, with a .d.ts), .json',
	)
	.option(
		'--named-exports',
		'write the .ts / .js paths of --out as one named export per deployment (as --tsm / --jsm do); refused with a .json path',
	)
	.option('--ts <value>', 'list of filepath where the typescript export will be written, separated by commas')
	.option('--js <value>', 'list of filepath where the javascript export will be written, separated by commas')
	.option('--json <value>', 'list of filepath where the json export will be written, separated by commas')
	.option(
		'--tsm <value>',
		'list of filepath where the typescript export with individual export will be written, separated by commas',
	)
	.option(
		'--jsm <value>',
		'list of filepath where the javascript export with individual export will be written, separated by commas',
	)
	.option('-b, --bytecode', 'if set, the bytecode will also be part of the output')
	.option(
		'--verify',
		'ask the chain whether the deployments are really there before writing (needs an RPC; export is offline by default)',
	)
	.option(
		'--dev-chain-name <name>',
		'name to export a dev chain under, as given (only for a dev folder recorded with an id in the local dev range; other exports keep their name)',
	)
	.option(
		'-e, --environment <value>',
		'environment context to use (required with an output flag unless --all; for the configured exports, the environment their format functions are written for)',
	)
	.option(
		'--all',
		'export every environment into one file, keyed by chain id then environment name (instead of -e); object forms only',
	)
	.option('--only', 'write only the output flags, not the exports declared in the config (export)')
	.parse(process.argv);

const {environment, all, only, ...options} = program.opts();
// Exactly one of the two: -e was a required option before --all existed, and it still is without it
//  (unless no output flag is given and the config declares exports, see below).
if (all && environment !== undefined) {
	program.error(
		`error: --all exports every environment, so -e (${environment}) cannot be given with it: pass one or the other`,
	);
}

const outputFlags = ['out', 'ts', 'js', 'json', 'tsm', 'jsm'] as const;
const outputGiven = outputFlags.some((flag) => options[flag] !== undefined);
if (only && !outputGiven) {
	program.error(
		`error: --only writes the output flags (--out, --ts, --js, --json, --tsm, --jsm) without the configured exports, ` +
			`and none was given`,
	);
}

// Read before the usage checks below: whether `-e` (or `--all`) is needed depends on the config's
//  `export` entries. A config entry the export could not write is the user's to fix, so it is a
//  message, not a stack trace.
const resolvedConfig = await readAndResolveConfig({...(options as ConfigOverrides)}).catch((err: unknown) => {
	if (err instanceof InvalidConfiguredExportError) {
		console.error(`${commandName}: ${err.message}`);
		process.exit(1);
	}
	return failWithoutStackTrace(err);
});

// The exports declared in the config are written by every `rocketh-export`, as by every deploy run:
//  the output flags ADD to them, and `--only` leaves them out (ADR 0026).
const configured = !only && resolvedConfig.export !== undefined && resolvedConfig.export.length > 0;

if (!outputGiven && configured) {
	// Each entry declares its own shape, and covers every environment, so the flags that shape an output
	//  flag's file are refused rather than applied to some entries or silently ignored.
	const shaping: [string, unknown, string][] = [
		['--all', all, `every configured export covers every environment`],
		['--named-exports', options.namedExports, `a configured export writes named exports from its 'format' function`],
		['--bytecode', options.bytecode, `a configured export declares its own 'bytecode'`],
		['--dev-chain-name', options.devChainName, `a configured export declares its own 'devChainName'`],
	];
	for (const [flag, value, why] of shaping) {
		if (value !== undefined) {
			program.error(
				`error: ${flag} applies to the output flags (--out, --ts, --js, --json, --tsm, --jsm), and none was given, ` +
					`so this writes only the exports declared in the config: ${why}\n` +
					`  drop ${flag}, or pass an output flag for the file it shapes`,
			);
		}
	}
} else if (!all && environment === undefined) {
	program.error(
		`error: pass -e <environment> to export one environment, or --all to export every environment ` +
			`(or declare the files in the config's 'export' list, which rocketh-export writes without either)`,
	);
}

// One for the whole command: `--verify` may read a secret endpoint several times.
const resolveConfigurationVariable = configurationVariableResolver();

try {
	// Awaited, unlike before: an un-awaited rejection is an unhandled rejection, which is a
	// stack trace on stderr rather than a message a user can act on.
	if (configured && !outputGiven) {
		await runConfigured(resolvedConfig, {
			environmentName: environment,
			verify: options.verify,
			resolveConfigurationVariable,
		});
	} else if (configured) {
		// The output flags AND the configured exports, all or nothing: every file is rendered (and
		//  verified) before any is written.
		const files = [
			...(await renderFlags()),
			...(await renderConfiguredExports(resolvedConfig, {
				environmentName: environment,
				verify: options.verify,
				connectProvider: connectJsonRpcProvider,
				resolveConfigurationVariable,
			})),
		];
		writeExportFiles(files);
	} else {
		// `--only`, or a config without exports (with no output flag, the writer's own "no output" refusal).
		await exportFlags();
	}
} catch (err) {
	// A user-facing condition (nothing to export, or nowhere to export to) is not a bug: report
	// it as a message on stderr with a non-zero exit, so a `deploy && export && dev` chain stops
	// here instead of launching against whatever the output file happened to hold before.
	// Anything else keeps its stack trace, which is what a reader of an unexpected failure needs.
	if (err instanceof ExportError) {
		console.error(`${commandName}: ${err.message}`);
		process.exit(1);
	}
	failWithoutStackTrace(err);
}

/** Prints a failure that has no stack trace to show (`describeRpcFailure`), and rethrows any other. */
function failWithoutStackTrace(err: unknown): never {
	const failure = describeRpcFailure(err);
	if (failure === undefined) {
		throw err;
	}
	console.error(`${commandName}: ${failure}`);
	process.exit(1);
}

/** The writer options the output flags ask for. */
function flagOptions() {
	return {
		out: options.out !== undefined ? options.out.split(',') : undefined,
		namedExports: options.namedExports,
		tots: options.ts ? options.ts.split(',') : undefined,
		tojson: options.json ? options.json.split(',') : undefined,
		tojs: options.js ? options.js.split(',') : undefined,
		totsm: options.tsm ? options.tsm.split(',') : undefined,
		tojsm: options.jsm ? options.jsm.split(',') : undefined,
		includeBytecode: options.bytecode,
		verify: options.verify,
		resolveConfigurationVariable,
		// Passed as given, an empty string included: the writer refuses it, where a truthiness check here
		//  would have turned a script's unset variable into "no option" without a word.
		devChainName: options.devChainName,
	};
}

/** Write the output flags' files only (`--only`, or a config without exports). */
async function exportFlags(): Promise<void> {
	if (all) {
		// The named-export forms are passed through so the writer refuses them, with the same
		//  message whichever command asked (see `exportAllDeployments`).
		await runAll(resolvedConfig, flagOptions());
	} else {
		await run(resolvedConfig, environment, flagOptions());
	}
}

/** Render the output flags' files, without writing them, with the refusals `exportFlags` would make. */
async function renderFlags() {
	const withConnector = {...flagOptions(), connectProvider: connectJsonRpcProvider};
	return all
		? (await renderAllDeployments(resolvedConfig, withConnector)).files
		: renderDeployments(resolvedConfig, environment, withConnector);
}
