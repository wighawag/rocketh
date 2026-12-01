/**
 * The `rocketh` CLI's path (`loadEnvironmentFromFiles`, no provider) against a dev node started
 * with a fresh chain id (ADR 0020, ADR 0021). `@rocketh/node` fills `chains` from viem, so this is
 * also the runtime where `chains[31337]` and `chains[1337]` are always described.
 *
 * The node is a local HTTP JSON-RPC server on an ephemeral port, named in the config's
 * `chains[31337].rpcUrl`: never the conventional 8545, which may be somebody else's node. The
 * config and the deployments live in a temp folder; the real working directory is restored.
 */

import {describe, it, expect, beforeAll, afterAll, beforeEach, afterEach} from 'vitest';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {loadEnvironmentFromFiles} from '../src/executor/index.js';

const FRESH_ID = 313370000000001;
const ACCOUNT = '0xf39Fd6e51AAD88F6F4ce6aB8827279cffFb92266';

const asked: string[] = [];
const server = http.createServer((req, res) => {
	let body = '';
	req.on('data', (chunk) => (body += chunk));
	req.on('end', () => {
		const {id, method} = JSON.parse(body) as {id: number; method: string};
		asked.push(method);
		const result =
			method === 'eth_chainId'
				? `0x${FRESH_ID.toString(16)}`
				: method === 'eth_accounts'
					? [ACCOUNT]
					: method === 'eth_getBlockByNumber'
						? {number: '0x0', hash: `0x${'a'.repeat(64)}`}
						: null;
		res.setHeader('content-type', 'application/json');
		res.end(JSON.stringify({jsonrpc: '2.0', id, result}));
	});
});
let url = '';

beforeAll(async () => {
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	await new Promise<void>((resolve) => server.close(() => resolve()));
});

let tmpDir: string;
let originalCwd: string;

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-dev-run-'));
	originalCwd = process.cwd();
	asked.length = 0;
});

afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, {recursive: true, force: true});
});

describe('@rocketh/node - a provider-less dev run asks its node', () => {
	it("signs for the node's fresh id, with localhost's dev configuration, on the endpoint it asked", async () => {
		fs.writeFileSync(
			path.join(tmpDir, 'rocketh.js'),
			`export const config = ${JSON.stringify({
				accounts: {deployer: ACCOUNT},
				data: {},
				deployments: path.join(tmpDir, 'deployments'),
				chains: {31337: {rpcUrl: url, tags: ['local']}},
				environments: {localhost: {chain: 31337}},
			})};`,
		);
		process.chdir(tmpDir);

		const env = await loadEnvironmentFromFiles({environment: 'localhost'});

		expect(env.network.chain.id).toBe(FRESH_ID);
		expect(env.tags).toEqual({local: true});
		expect(asked[0]).toBe('eth_chainId');
		// and the run's own connection is that same node
		expect(asked).toContain('eth_getBlockByNumber');
	});
});
