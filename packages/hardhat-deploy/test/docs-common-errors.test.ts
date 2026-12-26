import {describe, it, expect} from 'vitest';
import {readFileSync, readdirSync} from 'fs';
import {join, dirname} from 'path';
import {fileURLToPath} from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repo = join(__dirname, '../../..');
const page = readFileSync(join(repo, 'documentation/reference/errors/index.md'), 'utf-8');

/**
 * The source of every package, with the string concatenations of a message joined back
 * together (`'...' +\n '...'` reads as one string), so a fragment that the code builds from
 * several literals is still found. The vendored v1 artifacts are skipped: they are large
 * generated files with no message in them.
 */
function packageSources(): string {
	const parts: string[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, {withFileTypes: true})) {
			if (entry.name === 'node_modules' || entry.name === 'hardhat-deploy-v1-artifacts') continue;
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (/\.(ts|cjs)$/.test(entry.name)) parts.push(readFileSync(path, 'utf-8'));
		}
	};
	const packages = join(repo, 'packages');
	for (const pkg of readdirSync(packages, {withFileTypes: true})) {
		if (!pkg.isDirectory()) continue;
		try {
			walk(join(packages, pkg.name, 'src'));
		} catch {
			// a package without src
		}
	}
	return parts
		.join('\n')
		.replace(/[`'"]\s*\+\s*[`'"]/g, '')
		.replace(/\\`/g, '`');
}

/**
 * The fixed text of each message the page quotes: the part that does not depend on the run
 * (names, addresses, chain ids are examples on the page). Each must be on the page AND in the
 * code, so a message reworded in the code fails here until the page follows.
 */
const fragments = [
	'cannot resolve the named account "',
	', but the node lists no accounts.',
	'Unknown signer for account ',
	'  Execute the following transaction out-of-band, then re-run:',
	'Cannot ask for confirmation: stdin is not a terminal, so there is nobody to answer.',
	'Cannot connect to the node of "',
	'which was not found',
	' No other endpoint was tried.',
	'The node reports chainId ',
	'. Refusing to continue: every transaction would be signed for chain ',
	' is on chain ',
	'. Nothing was sent or saved: ',
	' would have been recorded as deployments of "',
	' were made on chain ',
	', and the node of this run is on chain ',
	'Loading deployment from environment ',
	' (with chainId: ',
	') for a different chainId (',
	' was recorded with genesisHash ',
	", but the current chain's genesisHash is ",
	"A '.chain' or '.chainId' file is expected to be present in the deployment folder for network ",
	'This run has no provider and no endpoint, so it runs on a chain in this process, which needs packages that @rocketh/node does not install by itself (',
	'Refusing to reset on a fork run: this would delete the deployment records of ',
	', the network being simulated, and a fork run never writes them back.',
	'Refusing to save on a fork run: saving was asked for, and this run is a fork of ',
	', so it would write its rehearsal into the deployment records of ',
	"Refusing to run as a fork of '",
	' did not confirm that it is a fork (neither anvil_nodeInfo nor hardhat_metadata reported one), so this run may be talking to the live network. No account was read and nothing was sent.',
	"Refusing to sign on this fork of '",
	', which is not a local dev one, so whoever runs it could broadcast the signed transactions on the network of that id. ',
	" is {onRealChainId: 'refuse'}. No account was read and nothing was signed or sent.",
	'.whenForked.signTransactions cannot be used: ',
	". It is false, the default, for rocketh not to sign on a fork, or, for it to sign, {onRealChainId: 'refuse'} or {onRealChainId: 'allow'}, which says what to do when the fork has the chain id of a real network.",
	'Could not send a transaction from ',
	': rocketh does not sign on a fork, and the node refused to impersonate the account (hardhat_impersonateAccount: ',
	'). Nothing was signed or sent.',
	' has `accounts` of its own, which Hardhat signs its transactions with instead of handing them to the node. ',
	' through the node on this fork of ',
	': it would fail on the live network, whose node does not hold the key of this account. rocketh does: send it with `deploy`, `execute` or `tx`, which sign it there.',
	' to ask which chain the fork of "',
	' did not succeed: its receipt reports status ',
	'rocketh requires a successful status before it records anything, so nothing was saved.',
	'It reverted with ',
	' reverted with ',
	'could not be evaluated, so nothing was executed: ',
	'returned true, which asks rocketh to record it as done and never run it again, but it has no id to record it under.',
	' mixes the flat form ({methodName, args}) with the explicit {init, onUpgrade} form.',
	'" is a class, which cannot be called with the environment.',
	'" threw while the environment was being set up',
	' takes a FUNCTION, not a promise.',
	'Hardhat deploy connection not found in the environment.',
	'no deployments to export for environment ',
	'  no such deployment folder: ',
	' could not be written, so nothing was written (every previous file was left untouched):',
	'not a string: it must return the file',
];

describe('documentation/reference/errors, the common errors page', () => {
	const sources = packageSources();

	it.each(fragments)('quotes %j as the code prints it', (fragment) => {
		expect(page).toContain(fragment);
		expect(sources).toContain(fragment);
	});

	/** No message block on the page escapes the check above. */
	it('checks every message block on the page', () => {
		const blocks = [...page.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]);
		expect(blocks.length).toBeGreaterThan(0);
		for (const block of blocks) {
			expect(
				fragments.some((fragment) => block.includes(fragment)),
				block,
			).toBe(true);
		}
	});
});
