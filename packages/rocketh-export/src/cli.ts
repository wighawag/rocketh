#! /usr/bin/env node
import {readAndResolveConfig} from '@rocketh/node';
import type {ConfigOverrides} from '@rocketh/core/types';
import {ExportError, run} from './index.js';
import {Command} from 'commander';
import pkg from '../package.json' with {type: 'json'};

const commandName = 'rocketh-export';

const program = new Command();
program
	.name(commandName)
	.description('export deployments to consume elswhere')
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
	.requiredOption('-e, --environment <value>', 'environment context to use')
	.parse(process.argv);

const {environment, ...options} = program.opts();
const resolvedConfig = await readAndResolveConfig({...(options as ConfigOverrides)});
try {
	// Awaited, unlike before: an un-awaited rejection is an unhandled rejection, which is a
	// stack trace on stderr rather than a message a user can act on.
	await run(resolvedConfig, environment, {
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
	});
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
