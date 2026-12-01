/**
 * `rocketh-export` of a dev chain started with a fresh chain id (ADR 0020).
 *
 * The app hands the exported `chain` to the wallet's "add network". For a dev folder recorded with
 * an id in the local dev range, the export carries the dev chain's real metadata (the
 * `chains[31337]` entry) with the recorded id, and an RPC URL that names the id
 * (`?chainId=<id>`): MetaMask refuses to add a network on an RPC URL another network already
 * uses, so each fresh id needs its own URL. `--verify` reaches the dev node through the same
 * endpoint a provider-less run of that environment would use.
 *
 * Every output goes to a temp folder. The `--verify` node is a local HTTP JSON-RPC server on an
 * ephemeral port, closed after the tests.
 */

import {describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll} from 'vitest';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {resolveConfig} from 'rocketh';
import type {ChainInfo, UserConfig} from '@rocketh/core/types';
import {ExportError, InvalidDevChainNameError, run} from '../src/index.js';

const FRESH_ID = 313370000000001;
const GENESIS_HASH = `0x${'4'.repeat(64)}`;

let tmpDir: string;
let deploymentsDir: string;

const chainInfo = (id: number, name: string, symbol: string, http: string[]): ChainInfo => ({
	id,
	name,
	nativeCurrency: {name, symbol, decimals: 18},
	rpcUrls: {default: {http}},
	chainType: 'default',
});

function record(env: string, chainId: number) {
	fs.mkdirSync(path.join(deploymentsDir, env), {recursive: true});
	fs.writeFileSync(
		path.join(deploymentsDir, env, '.chain'),
		JSON.stringify({chainId: String(chainId), genesisHash: GENESIS_HASH}),
	);
	fs.writeFileSync(
		path.join(deploymentsDir, env, 'Token.json'),
		JSON.stringify({abi: [], address: `0x${'a'.repeat(40)}`}),
	);
}

async function exportChain(
	userConfig: UserConfig,
	env = 'localhost',
	options: {verify?: boolean; devChainName?: string} = {},
) {
	const outFile = path.join(tmpDir, `${env}.json`);
	await run(resolveConfig({...userConfig, deployments: deploymentsDir}), env, {tojson: [outFile], ...options});
	return JSON.parse(fs.readFileSync(outFile, 'utf-8')).chain as ChainInfo;
}

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-export-dev-'));
	deploymentsDir = path.join(tmpDir, 'deployments');
});

afterEach(() => {
	fs.rmSync(tmpDir, {recursive: true, force: true});
	vi.restoreAllMocks();
});

const devConfig = (http: string[]): UserConfig => ({
	chains: {31337: {info: chainInfo(31337, 'Localhost', 'DEV', http)}},
	environments: {localhost: {chain: 31337}},
});

describe('@rocketh/export - a dev folder recorded with a fresh chain id', () => {
	it("exports chains[31337]'s name and currency with the recorded id, and no placeholder warning", async () => {
		record('localhost', FRESH_ID);
		const warn = vi.spyOn(console, 'warn');
		const chain = await exportChain(devConfig(['http://127.0.0.1:8545']));
		expect(chain.id).toBe(FRESH_ID);
		expect(chain.name).toBe('Localhost');
		expect(chain.nativeCurrency.symbol).toBe('DEV');
		expect(warn).not.toHaveBeenCalled();
	});

	it('gives every default RPC URL the query chainId=<id>, keeping a path and another query', async () => {
		record('localhost', FRESH_ID);
		const chain = await exportChain(
			devConfig(['http://127.0.0.1:8545', 'http://h:1/rpc', 'http://h:1/?a=b', 'http://h:1/?chainId=31337']),
		);
		expect(chain.rpcUrls.default.http).toEqual([
			`http://127.0.0.1:8545/?chainId=${FRESH_ID}`,
			`http://h:1/rpc?chainId=${FRESH_ID}`,
			`http://h:1/?a=b&chainId=${FRESH_ID}`,
			`http://h:1/?chainId=${FRESH_ID}`,
		]);
	});

	it('keeps an empty URL list empty', async () => {
		record('localhost', FRESH_ID);
		const chain = await exportChain(devConfig([]));
		expect(chain.rpcUrls.default.http).toEqual([]);
	});
});

describe('@rocketh/export - every other folder exports as before', () => {
	it('a folder recorded with its declared id: the URLs and info unchanged', async () => {
		record('localhost', 31337);
		const chain = await exportChain(devConfig(['http://127.0.0.1:8545']));
		expect(chain.id).toBe(31337);
		expect(chain.rpcUrls.default.http).toEqual(['http://127.0.0.1:8545']);
	});

	it('a folder recorded with a real network id: unchanged', async () => {
		record('sepolia', 11155111);
		const chain = await exportChain(
			{
				chains: {11155111: {info: chainInfo(11155111, 'Sepolia', 'ETH', ['https://rpc.example'])}},
				environments: {sepolia: {chain: 11155111}},
			},
			'sepolia',
		);
		expect(chain.name).toBe('Sepolia');
		expect(chain.rpcUrls.default.http).toEqual(['https://rpc.example']);
	});

	it("localhost (declared 31337) with records for 1337 is a dev export: chains[31337]'s info, id 1337, URLs unchanged", async () => {
		record('localhost', 1337);
		const chain = await exportChain({
			chains: {
				31337: {info: chainInfo(31337, 'Localhost', 'DEV', ['http://127.0.0.1:8545'])},
				1337: {info: chainInfo(1337, 'geth-dev', 'GETH', ['http://127.0.0.1:8545'])},
			},
			environments: {localhost: {chain: 31337}},
		});
		expect(chain.id).toBe(1337);
		expect(chain.name).toBe('Localhost');
		expect(chain.rpcUrls.default.http).toEqual(['http://127.0.0.1:8545']);
	});

	it("an in-range id the config describes: that entry's info (a real network), its URLs still per id", async () => {
		record('localhost', FRESH_ID);
		const chain = await exportChain({
			chains: {
				31337: {info: chainInfo(31337, 'Localhost', 'DEV', ['http://127.0.0.1:8545'])},
				[FRESH_ID]: {info: chainInfo(FRESH_ID, 'my-net', 'MINE', ['http://my.net'])},
			},
			environments: {localhost: {chain: 31337}},
		});
		expect(chain.name).toBe('my-net');
		expect(chain.rpcUrls.default.http).toEqual([`http://my.net/?chainId=${FRESH_ID}`]);
	});
});

describe('@rocketh/export - --verify on a dev folder reaches the dev node', () => {
	const asked: string[] = [];
	const server = http.createServer((req, res) => {
		let body = '';
		req.on('data', (chunk) => (body += chunk));
		req.on('end', () => {
			const {id, method} = JSON.parse(body) as {id: number; method: string};
			asked.push(method);
			const result =
				method === 'eth_chainId' ? `0x${FRESH_ID.toString(16)}` : method === 'eth_getCode' ? '0x6080' : null;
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

	it("asks the endpoint the dev run would use (chains[31337].rpcUrl), not the fresh id's (which has none)", async () => {
		record('localhost', FRESH_ID);
		const warn = vi.spyOn(console, 'warn');
		const chain = await exportChain(
			{
				chains: {31337: {rpcUrl: url, info: chainInfo(31337, 'Localhost', 'DEV', [url])}},
				environments: {localhost: {chain: 31337}},
			},
			'localhost',
			{verify: true},
		);
		expect(asked).toEqual(['eth_chainId', 'eth_getCode']);
		expect(chain.id).toBe(FRESH_ID);
		expect(warn).not.toHaveBeenCalled();
	});

	it('fails naming where to put the dev endpoint when none is configured, and writes nothing', async () => {
		record('localhost', FRESH_ID);
		const outFile = path.join(tmpDir, 'localhost.json');
		const userConfig = resolveConfig({...devConfig([]), deployments: deploymentsDir});
		await expect(run(userConfig, 'localhost', {tojson: [outFile], verify: true})).rejects.toThrow(
			/environments\.localhost\.overrides\.rpcUrl/,
		);
		expect(fs.existsSync(outFile)).toBe(false);
	});
});

/**
 * A dev chain name (`--dev-chain-name`, `devChainName`): the name a project gives its in-range dev
 * chain, so a wallet holding one dev network per project shows them apart (MetaMask draws each
 * network's avatar from the first letter of its name). rocketh invents no name and reads no
 * `package.json`: the caller gives the whole name, and it applies to an in-range dev folder only,
 * so a project can pass it on every export.
 */
describe('@rocketh/export - a dev chain name', () => {
	it('names an in-range dev folder exactly as given, everything else unchanged', async () => {
		record('localhost', FRESH_ID);
		const without = await exportChain(devConfig(['http://127.0.0.1:8545']));
		const named = await exportChain(devConfig(['http://127.0.0.1:8545']), 'localhost', {devChainName: 'proj (dev)'});
		expect(named.name).toBe('proj (dev)');
		expect({...named, name: without.name}).toEqual(without);
	});

	it('takes the whole name as written: a scope, no "(dev)", surrounding spaces', async () => {
		record('localhost', FRESH_ID);
		for (const name of ['@scope/app (dev)', 'Foo Local', ' spaced ']) {
			const chain = await exportChain(devConfig([]), 'localhost', {devChainName: name});
			expect(chain.name).toBe(name);
		}
	});

	it("keeps the bucket's name without the option", async () => {
		record('localhost', FRESH_ID);
		const chain = await exportChain(devConfig([]));
		expect(chain.name).toBe('Localhost');
	});

	it('is ignored for a folder recorded with 31337, so the networks a wallet already has keep matching', async () => {
		record('localhost', 31337);
		const chain = await exportChain(devConfig([]), 'localhost', {devChainName: 'proj (dev)'});
		expect(chain.name).toBe('Localhost');
	});

	it('is ignored for a folder recorded with 1337 (a dev export, but not an in-range id)', async () => {
		record('localhost', 1337);
		const chain = await exportChain(devConfig([]), 'localhost', {devChainName: 'proj (dev)'});
		expect(chain.id).toBe(1337);
		expect(chain.name).toBe('Localhost');
	});

	it('is ignored for an in-range id the config describes (a real network, ADR 0020)', async () => {
		record('localhost', FRESH_ID);
		const chain = await exportChain(
			{
				chains: {
					31337: {info: chainInfo(31337, 'Localhost', 'DEV', [])},
					[FRESH_ID]: {info: chainInfo(FRESH_ID, 'my-net', 'MINE', [])},
				},
				environments: {localhost: {chain: 31337}},
			},
			'localhost',
			{devChainName: 'proj (dev)'},
		);
		expect(chain.name).toBe('my-net');
	});

	it('is ignored for an environment that declares no dev id, even recorded with an in-range id', async () => {
		record('devnet', FRESH_ID);
		const chain = await exportChain(
			{
				chains: {[FRESH_ID]: {info: chainInfo(FRESH_ID, 'devnet', 'DEV', [])}},
				environments: {devnet: {chain: FRESH_ID}},
			},
			'devnet',
			{devChainName: 'proj (dev)'},
		);
		expect(chain.name).toBe('devnet');
	});

	it('names the chain of the module outputs too', async () => {
		record('localhost', FRESH_ID);
		const outFile = path.join(tmpDir, 'deployments.ts');
		await run(resolveConfig({...devConfig([]), deployments: deploymentsDir}), 'localhost', {
			totsm: [outFile],
			devChainName: 'proj (dev)',
		});
		expect(fs.readFileSync(outFile, 'utf-8')).toContain('"name": "proj (dev)"');
	});

	it.each(['', '   '])(
		'refuses an empty name (%j) before reading or writing anything, whatever the folder',
		async (name) => {
			record('localhost', 31337);
			const outFile = path.join(tmpDir, 'localhost.json');
			const neverWritten = path.join(tmpDir, 'never.json');
			fs.writeFileSync(outFile, 'previous export');
			const error = await run(resolveConfig({...devConfig([]), deployments: deploymentsDir}), 'localhost', {
				tojson: [outFile, neverWritten],
				devChainName: name,
			}).catch((err) => err);
			expect(error).toBeInstanceOf(InvalidDevChainNameError);
			expect(error).toBeInstanceOf(ExportError);
			expect(error.message).toContain('--dev-chain-name');
			expect(fs.readFileSync(outFile, 'utf-8')).toBe('previous export');
			expect(fs.existsSync(neverWritten)).toBe(false);
		},
	);
});
