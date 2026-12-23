/**
 * `rocketh-forge solidity` in a Foundry project whose deployer is a secret in Hardhat's keystore: making
 * the fixture runs the deploy scripts, so that run needs the key, although nothing of Hardhat is
 * installed. The real generator and the real `@rocketh/node` run; only the chain is faked.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {recoverTransactionAddress} from 'viem';
import {generateSolidity, type FixtureChain} from '../src/index.js';

/** The second account of the public test mnemonic, whose key the development keystore holds. */
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const BASIC_PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/basic');

// A keystore's password is stretched slowly, on purpose, and a busy machine makes it slower.
vi.setConfig({testTimeout: 30_000});

/** Keystores the real plugin wrote, described in `rocketh-node/test/support/hardhat-config-folder.ts`. */
const KEYSTORES = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	'../../rocketh-node/test/fixtures/hardhat-keystore',
);

/** Where Hardhat keeps the keystores of the user the environment describes. */
function hardhatConfigFolder(): string {
	switch (process.platform) {
		case 'darwin':
			return path.join(os.homedir(), 'Library', 'Preferences', 'hardhat-nodejs');
		case 'win32':
			return path.join(
				process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
				'hardhat-nodejs',
				'Config',
			);
		default:
			return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'hardhat-nodejs');
	}
}

// Worked out before any test changes a variable.
const realKeystores = fs.readdirSync(KEYSTORES).map((name) => path.join(hardhatConfigFolder(), name));

/** The dates and sizes of the developer's own keystore files, which are never opened. */
function stateOfRealKeystores() {
	return realKeystores.map((file) => {
		const stats = fs.statSync(file, {throwIfNoEntry: false});
		return stats && {accessed: stats.atimeMs, modified: stats.mtimeMs, size: stats.size};
	});
}

const realKeystoresBefore = stateOfRealKeystores();
const stdinIsTTY = process.stdin.isTTY;
let project: string;
let home: string;

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	process.stdin.isTTY = false;
	home = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-hardhat-config-'));
	for (const name of ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME']) {
		vi.stubEnv(name, home);
	}
	// What makes rocketh, as Hardhat, take the run for one on CI, where no keystore is read.
	for (const name of [
		'GITHUB_ACTIONS',
		'NOW',
		'DEPLOYMENT_ID',
		'CODEBUILD_BUILD_NUMBER',
		'CI',
		'CONTINUOUS_INTEGRATION',
		'BUILD_NUMBER',
		'RUN_ID',
		'HH_TEST',
	]) {
		vi.stubEnv(name, undefined);
	}
	expect(hardhatConfigFolder().startsWith(home)).toBe(true);
	fs.cpSync(KEYSTORES, hardhatConfigFolder(), {recursive: true});
	project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-keystore-'));
	fs.cpSync(BASIC_PROJECT, project, {recursive: true});
	fs.mkdirSync(path.join(project, 'deploy'));
	fs.writeFileSync(
		path.join(project, 'deploy', '001_send.js'),
		`export default async function (env) {
	await env.broadcastExecution({type: 'object', data: {
		type: '0x2', from: env.namedAccounts.deployer, to: '${LOCAL_1}', value: '0x1', chainId: '0x7a69',
	}});
}`,
	);
});

afterEach(() => {
	process.stdin.isTTY = stdinIsTTY;
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	fs.rmSync(home, {recursive: true, force: true});
	fs.rmSync(project, {recursive: true, force: true});
});

/** `rocketh-forge solidity`, with `variable` as the deployer's key on the fixture's chain. */
async function generate(variable: string) {
	fs.mkdirSync(path.join(project, 'rocketh'));
	fs.writeFileSync(
		path.join(project, 'rocketh', 'config.js'),
		`export const config = {
	chains: {31337: {localAccounts: [{_type: 'ConfigurationVariable', name: '${variable}', format: '0x{variable}'}]}},
	accounts: {deployer: 0},
	defaultPollingInterval: 0.001,
};`,
	);
	const raw: `0x${string}`[] = [];
	let closed = false;
	const results: Record<string, unknown> = {
		eth_chainId: '0x7a69',
		eth_accounts: [],
		eth_getBlockByNumber: {number: '0x0', hash: '0x' + '1'.repeat(64)},
		eth_blockNumber: '0x1',
		eth_getTransactionCount: '0x0',
		eth_estimateGas: '0x5208',
		eth_getTransactionByHash: null,
		eth_feeHistory: {
			oldestBlock: '0x1',
			baseFeePerGas: ['0x1', '0x1'],
			gasUsedRatio: [0.5],
			reward: [['0x1', '0x1', '0x1']],
		},
	};
	const provider = {
		request: async ({method, params}: {method: string; params?: any}) => {
			if (method === 'eth_sendRawTransaction') {
				raw.push(params[0]);
				return '0x' + '2'.repeat(64);
			}
			if (method === 'eth_getTransactionReceipt') {
				const block = {blockHash: '0x' + '1'.repeat(64), blockNumber: '0x1'};
				return {transactionHash: params[0], ...block, status: '0x1', logs: []};
			}
			if (!(method in results)) throw new Error(`mock: ${method}`);
			return results[method];
		},
	} as unknown as FixtureChain['provider'];
	const outcome = await generateSolidity({
		root: project,
		fixtureChain: async () => ({
			provider,
			dumpState: async () => ({allocs: {}, blockNumber: 1n, timestamp: 1n}),
			close: async () => {
				closed = true;
			},
		}),
	}).then(
		() => undefined,
		(err: Error) => err.message,
	);
	return {raw, closed, error: outcome};
}

it('signs the run that makes the fixture with a key of the keystore', async () => {
	const {raw, error} = await generate('DEV_DEPLOYER_KEY');
	expect(error).toBeUndefined();
	expect(raw).toHaveLength(1);
	expect(await recoverTransactionAddress({serializedTransaction: raw[0] as never})).toBe(LOCAL_1);
});

it('says so, and stops the chain, when the password is needed and there is no terminal', async () => {
	const {raw, closed, error} = await generate('DEPLOYER_MNEMONIC');
	expect(error).toMatch(/"DEPLOYER_MNEMONIC", which could not be read: it is in Hardhat's keystore .* on a terminal/);
	expect({raw, closed}).toEqual({raw: [], closed: true});
});

it("never touches the developer's own keystores", () => {
	expect(stateOfRealKeystores()).toEqual(realKeystoresBefore);
});
