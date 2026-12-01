#! /usr/bin/env node
/**
 * `rocketh-dev-chain-id`: print the chain id a local dev node should start with, read from
 * `DEV_CHAIN_ID` exactly as `localDevChainId()` reads it, for nodes that do not load a
 * JavaScript config: `anvil --chain-id $(rocketh-dev-chain-id)`.
 *
 * It prints the id alone on stdout so it can be substituted into a command line, and on a refused
 * value prints the reason on stderr and exits 1, so the substitution fails loudly instead of
 * starting a node with an empty id.
 *
 * It reads the process environment only and loads no `.env` file: the value printed is the one
 * the caller's environment holds, which is what a shell substitution expects. Wrap it with
 * `ldenv` (or your own loader) to read `.env` files.
 */
import {localDevChainId} from './dev-chain-id.js';

const USAGE =
	'Usage: rocketh-dev-chain-id [--allow-any-id]\n\n' +
	'Prints the chain id a local dev node should start with, from DEV_CHAIN_ID:\n' +
	'unset or empty (31337), 31337, 1337, an id in the local dev range, or "fresh".\n' +
	'  --allow-any-id  accept any positive integer (a real network id included)\n';

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== '--allow-any-id' && arg !== '--help' && arg !== '-h');

if (args.includes('--help') || args.includes('-h')) {
	process.stdout.write(USAGE);
} else if (unknown.length > 0) {
	process.stderr.write(`rocketh-dev-chain-id: unknown argument ${unknown.join(' ')}\n\n${USAGE}`);
	process.exitCode = 1;
} else {
	try {
		process.stdout.write(`${localDevChainId({allowAnyId: args.includes('--allow-any-id')})}\n`);
	} catch (err) {
		process.stderr.write(`rocketh-dev-chain-id: ${err instanceof Error ? err.message : String(err)}\n`);
		process.exitCode = 1;
	}
}
