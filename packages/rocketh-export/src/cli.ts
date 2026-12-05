#! /usr/bin/env node
import {InvalidConfiguredExportError, readAndResolveConfig} from '@rocketh/node';
import type {ConfigOverrides} from '@rocketh/core/types';
import {ExportError, run, runAll, runConfigured} from './index.js';
import {Command} from 'commander';
import pkg from '../package.json' with {type: 'json'};

const commandName = 'rocketh-export';

const program = new Command();
program
	.name(commandName)
	.description(
		'export deployments to consume elsewhere; with no output flag, write the exports declared in the config (export)',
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
		'list of filepath where the javascript export  with individual exportwill be written, separated by commas',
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
		'environment context to use (required unless --all; with no output flag, the environment of the configured exports with all: false)',
	)
	.option(
		'--all',
		'export every environment into one file, keyed by chain id then environment name (instead of -e); object forms only',
	)
	.parse(process.argv);

const {environment, all, ...options} = program.opts();
// Exactly one of the two: -e was a required option before --all existed, and it still is without it
//  (unless the config declares exports, see below).
if (all && environment !== undefined) {
	program.error(
		`error: --all exports every environment, so -e (${environment}) cannot be given with it: pass one or the other`,
	);
}

// With no output flag, the command writes the exports declared in the config (`export`), exactly as
//  the end of a deploy run does. An output flag REPLACES them: the command then writes only what its
//  flags ask for, as it always did, so an existing `rocketh-export -e <env> --ts <path>` script keeps
//  writing that one file and nothing else (ADR 0026).
const outputFlags = ['out', 'ts', 'js', 'json', 'tsm', 'jsm'] as const;
const outputGiven = outputFlags.some((flag) => options[flag] !== undefined);
// Read before the usage checks below: whether `-e` (or `--all`) is needed depends on the config's
//  `export` entries. A config entry the export could not write is the user's to fix, so it is a
//  message, not a stack trace.
const resolvedConfig = await readAndResolveConfig({...(options as ConfigOverrides)}).catch((err: unknown) => {
	if (err instanceof InvalidConfiguredExportError) {
		console.error(`${commandName}: ${err.message}`);
		process.exit(1);
	}
	throw err;
});
const writeConfigured = !outputGiven && resolvedConfig.export !== undefined && resolvedConfig.export.length > 0;

if (writeConfigured) {
	// Each entry declares its own scope and shape, so the flags that set them for an output flag are
	//  refused rather than applied to some entries or silently ignored.
	const shaping: [string, unknown, string][] = [
		['--all', all, `each configured export declares its own scope ('all', true by default)`],
		['--named-exports', options.namedExports, `a configured export declares its own 'namedExports'`],
		['--bytecode', options.bytecode, `a configured export declares its own 'bytecode'`],
		['--dev-chain-name', options.devChainName, `a configured export declares its own 'devChainName'`],
	];
	for (const [flag, value, why] of shaping) {
		if (value !== undefined) {
			program.error(
				`error: ${flag} applies to the output flags (--out, --ts, --js, --json, --tsm, --jsm), and none was given, ` +
					`so this writes the exports declared in the config: ${why}\n` +
					`  drop ${flag}, or pass an output flag to write that file instead of the configured ones`,
			);
		}
	}
} else if (!all && environment === undefined) {
	program.error(
		`error: pass -e <environment> to export one environment, or --all to export every environment ` +
			`(or declare the files in the config's 'export' list, which rocketh-export writes when given no output)`,
	);
}

try {
	// Awaited, unlike before: an un-awaited rejection is an unhandled rejection, which is a
	// stack trace on stderr rather than a message a user can act on.
	if (writeConfigured) {
		// Every entry, as the end of a deploy run of `environment` writes it; all or nothing.
		await runConfigured(resolvedConfig, {environmentName: environment, verify: options.verify});
	} else {
		const exportOptions = {
			out: options.out !== undefined ? options.out.split(',') : undefined,
			namedExports: options.namedExports,
			tots: options.ts ? options.ts.split(',') : undefined,
			tojson: options.json ? options.json.split(',') : undefined,
			tojs: options.js ? options.js.split(',') : undefined,
			totsm: options.tsm ? options.tsm.split(',') : undefined,
			tojsm: options.jsm ? options.jsm.split(',') : undefined,
			includeBytecode: options.bytecode,
			verify: options.verify,
			// Passed as given, an empty string included: `run` refuses it, where a truthiness check here
			//  would have turned a script's unset variable into "no option" without a word.
			devChainName: options.devChainName,
		};
		if (all) {
			// The named-export forms are passed through so the writer refuses them, with the same
			//  message whichever command asked (see `exportAllDeployments`).
			await runAll(resolvedConfig, exportOptions);
		} else {
			await run(resolvedConfig, environment, exportOptions);
		}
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
	throw err;
}
