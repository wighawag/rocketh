/**
 * `localAccounts: {mnemonic: configVariable('X')}` under `@rocketh/node`: the secret is the environment
 * variable `X`, read when a run needs it. The runs start from argv and an env file, as the `rocketh`
 * command does, against a project folder in a temp directory, with only the node faked.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {recoverTransactionAddress} from 'viem';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {runFromCLI} from '../src/cli-run.js';
import {loadCliEnv} from '../src/env.js';
import {loadAndExecuteDeploymentsFromFiles, loadEnvironmentFromFiles} from '../src/executor/index.js';

/** The public test mnemonic and its first two accounts. */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

const VARIABLE = 'ROCKETH_TEST_DEPLOYER_MNEMONIC';
const ROCKETH_ENTRY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../rocketh/src/index.ts');

let folder: string;
let cwd: string;

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	delete process.env[VARIABLE];
	folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-node-configuration-variables-'));
	fs.mkdirSync(path.join(folder, 'rocketh'));
	fs.mkdirSync(path.join(folder, 'deploy'));
	fs.writeFileSync(
		path.join(folder, 'rocketh', 'config.ts'),
		`import {configVariable} from ${JSON.stringify(ROCKETH_ENTRY)};
export const config = {
	environments: {sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: configVariable('${VARIABLE}')}}}},
	accounts: {deployer: 0},
	defaultPollingInterval: 0.001,
};`,
	);
	fs.writeFileSync(
		path.join(folder, 'deploy', '001_send.js'),
		`export default async function (env) {
	await env.broadcastExecution({type: 'object', data: {
		type: '0x2', from: env.namedAccounts.deployer, to: '${LOCAL_1}', value: '0x1', chainId: '0xaa36a7',
	}});
}`,
	);
	cwd = process.cwd();
	process.chdir(folder);
});

afterEach(() => {
	process.chdir(cwd);
	delete process.env[VARIABLE];
	vi.restoreAllMocks();
	fs.rmSync(folder, {recursive: true, force: true});
});

/** A public endpoint: it holds no keys, and takes signed transactions only. */
function publicNode() {
	const raw: `0x${string}`[] = [];
	const results: Record<string, unknown> = {
		eth_chainId: '0xaa36a7',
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
				return {
					transactionHash: params[0],
					blockHash: '0x' + '1'.repeat(64),
					blockNumber: '0x1',
					status: '0x1',
					logs: [],
				};
			}
			if (!(method in results)) throw new Error(`mock: ${method}`);
			return results[method];
		},
	} as unknown as EIP1193ProviderWithoutEvents;
	return {provider, raw};
}

/** The run `rocketh <argv>` starts. */
function rocketh(argv: string[], provider: EIP1193ProviderWithoutEvents) {
	const program = buildCLIProgram('0.0.0-test');
	program.exitOverride();
	program.parse([...argv, '--skip-prompts', '--skip-gas-report'], {from: 'user'});
	return loadAndExecuteDeploymentsFromFiles({...toExecutionParams(program.opts<RockethCLIOptions>()), provider});
}

describe('a configuration variable under the `rocketh` command', () => {
	it('signs with the mnemonic in the environment variable of that name, env files included', async () => {
		fs.writeFileSync(path.join(folder, '.env'), `${VARIABLE}="${TEST_MNEMONIC}"\n`);
		loadCliEnv();
		const {provider, raw} = publicNode();

		await rocketh(['-e', 'sepolia'], provider);

		expect(raw).toHaveLength(1);
		expect(await recoverTransactionAddress({serializedTransaction: raw[0] as never})).toBe(LOCAL_0);
	});

	it('prints which variable is not set, and exits 1', async () => {
		const errors: string[] = [];
		const codes: number[] = [];
		const {provider, raw} = publicNode();

		await runFromCLI(() => rocketh(['-e', 'sepolia'], provider), {
			error: (message) => errors.push(message),
			exit: (code) => codes.push(code),
		});

		expect(codes).toEqual([1]);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain(
			`declared in \`environments.sepolia.overrides.localAccounts\`, but its \`mnemonic\` is the configuration ` +
				`variable "${VARIABLE}", which was not found.`,
		);
		expect(raw).toEqual([]);
	});
});

describe('a configuration variable of an environment loaded without running scripts', () => {
	it('is read from the environment too: the path hardhat-deploy takes', async () => {
		process.env[VARIABLE] = TEST_MNEMONIC;
		const env = await loadEnvironmentFromFiles({provider: publicNode().provider, environment: 'sepolia'});
		expect(env.namedAccounts.deployer).toBe(LOCAL_0);
	});

	it("is resolved by the caller's own resolver when it gives one", async () => {
		process.env[VARIABLE] = 'not this one';
		const asked: string[] = [];
		const env = await loadEnvironmentFromFiles({
			provider: publicNode().provider,
			environment: 'sepolia',
			resolveConfigurationVariable: async (name) => {
				asked.push(name);
				return TEST_MNEMONIC;
			},
		});
		expect(env.namedAccounts.deployer).toBe(LOCAL_0);
		expect(asked).toEqual([VARIABLE]);
	});

	it('is not one that every object has, such as `toString`', async () => {
		fs.writeFileSync(
			path.join(folder, 'rocketh', 'config.ts'),
			fs.readFileSync(path.join(folder, 'rocketh', 'config.ts'), 'utf8').replace(VARIABLE, 'toString'),
		);
		await expect(loadEnvironmentFromFiles({provider: publicNode().provider, environment: 'sepolia'})).rejects.toThrow(
			/"toString", which was not found/,
		);
	});
});
