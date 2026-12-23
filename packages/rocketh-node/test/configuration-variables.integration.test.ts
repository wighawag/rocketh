/**
 * `localAccounts: {mnemonic: configVariable('X')}` under `@rocketh/node`: the secret is the environment
 * variable `X`, else the one Hardhat's keystore holds under that name, read when a run needs it. The
 * runs start from argv and an env file, as the `rocketh` command does, against a project folder and a
 * Hardhat config folder in temp directories, with only the node and the human at the terminal faked.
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
import {runKeystoreCLI} from '../src/keystore-cli.js';
import {
	FIXTURE_PASSWORD,
	stateOfRealKeystores,
	useTemporaryHardhatConfig,
	type TemporaryHardhatConfig,
} from './support/hardhat-config-folder.js';

const promptsMock = vi.hoisted(() => vi.fn());
vi.mock('prompts', () => ({default: promptsMock}));

// A keystore's password is stretched slowly, on purpose, and a busy machine makes it slower.
vi.setConfig({testTimeout: 30_000});

/** The public test mnemonic and its first two accounts. */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

const VARIABLE = 'ROCKETH_TEST_DEPLOYER_MNEMONIC';
const ROCKETH_ENTRY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../rocketh/src/index.ts');

const realKeystoresBefore = stateOfRealKeystores();
const stdinIsTTY = process.stdin.isTTY;
let folder: string;
let cwd: string;
let hardhatConfig: TemporaryHardhatConfig;

beforeEach(() => {
	vi.spyOn(console, 'warn').mockImplementation(() => {});
	promptsMock.mockReset();
	process.stdin.isTTY = false;
	hardhatConfig = useTemporaryHardhatConfig();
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
	vi.unstubAllEnvs();
	process.stdin.isTTY = stdinIsTTY;
	hardhatConfig.remove();
	fs.rmSync(folder, {recursive: true, force: true});
});

/** Makes the project's `localAccounts` something else. */
function declareLocalAccounts(localAccounts: string) {
	const file = path.join(folder, 'rocketh', 'config.ts');
	fs.writeFileSync(
		file,
		fs.readFileSync(file, 'utf8').replace(`{mnemonic: configVariable('${VARIABLE}')}`, localAccounts),
	);
}

/** What the command prints for a run that must be refused before it sends anything. */
async function refusalOf(argv: string[]): Promise<string> {
	const errors: string[] = [];
	const codes: number[] = [];
	const {provider, raw} = publicNode();
	await runFromCLI(() => rocketh(argv, provider), {
		error: (message) => errors.push(message),
		exit: (code) => codes.push(code),
	});
	expect(codes).toEqual([1]);
	expect(errors).toHaveLength(1);
	expect(raw).toEqual([]);
	expect(errors[0]).not.toContain(TEST_MNEMONIC);
	expect(errors[0]).not.toContain(FIXTURE_PASSWORD);
	return errors[0];
}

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

	it('prints which variable is not set, and where to set it, and exits 1', async () => {
		const message = await refusalOf(['-e', 'sepolia']);
		expect(message).toContain(
			`declared in \`environments.sepolia.overrides.localAccounts\`, but its \`mnemonic\` is the configuration ` +
				`variable "${VARIABLE}", which was not found.`,
		);
		expect(message).toContain(
			"(for the `rocketh` command, an environment variable of that name or, except on CI, Hardhat's keystore, which `rocketh keystore set <name>` fills)",
		);
	});
});

describe("a secret in Hardhat's keystore, under the `rocketh` command", () => {
	it('signs from the development keystore, asking nothing', async () => {
		hardhatConfig.install();
		declareLocalAccounts("[configVariable('DEV_DEPLOYER_KEY', '0x{variable}')]");
		const {provider, raw} = publicNode();

		await rocketh(['-e', 'sepolia'], provider);

		expect(await recoverTransactionAddress({serializedTransaction: raw[0] as never})).toBe(LOCAL_1);
		expect(promptsMock).not.toHaveBeenCalled();
	});

	it('signs from the production keystore, asking for its password once, hidden', async () => {
		hardhatConfig.install();
		process.stdin.isTTY = true;
		promptsMock.mockImplementation(async ({name}) => ({[name]: FIXTURE_PASSWORD}));
		declareLocalAccounts("{mnemonic: configVariable('DEPLOYER_MNEMONIC')}");
		const {provider, raw} = publicNode();

		await rocketh(['-e', 'sepolia'], provider);

		expect(await recoverTransactionAddress({serializedTransaction: raw[0] as never})).toBe(LOCAL_0);
		expect(promptsMock).toHaveBeenCalledTimes(1);
		expect(promptsMock.mock.calls[0][0]).toMatchObject({type: 'invisible'});
	});

	it('asks nothing when no account needs it', async () => {
		hardhatConfig.install();
		process.stdin.isTTY = true;
		declareLocalAccounts("{mnemonic: configVariable('DEPLOYER_MNEMONIC')}");
		const file = path.join(folder, 'rocketh', 'config.ts');
		fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('deployer: 0', `deployer: '${LOCAL_0}'`));

		await loadEnvironmentFromFiles({provider: publicNode().provider, environment: 'sepolia'});
		expect(promptsMock).not.toHaveBeenCalled();
	});

	it('stops the run with one message when it cannot be read, asking at most once', async () => {
		hardhatConfig.install();
		declareLocalAccounts("[configVariable('DEPLOYER_MNEMONIC'), configVariable('NOT_STORED')]");
		const noTerminal = await refusalOf(['-e', 'sepolia']);
		expect(noTerminal).toContain(
			`its key 0 is the configuration variable "DEPLOYER_MNEMONIC", which could not be read: it is in Hardhat's keystore`,
		);
		expect(noTerminal).toContain('its key 1 is the configuration variable "NOT_STORED", which was not found');

		process.stdin.isTTY = true;
		promptsMock.mockImplementation(async ({name}) => ({[name]: 'another password'}));
		const wrongPassword = await refusalOf(['-e', 'sepolia']);
		expect(wrongPassword).toContain('which could not be read: the password is wrong');
		expect(wrongPassword).not.toContain('another password');
		expect(promptsMock).toHaveBeenCalledTimes(1);
	});

	it('says to run again after a wrong password', async () => {
		hardhatConfig.install();
		process.stdin.isTTY = true;
		promptsMock.mockImplementation(async ({name}) => ({[name]: 'another password'}));
		declareLocalAccounts("{mnemonic: configVariable('DEPLOYER_MNEMONIC')}");
		expect(await refusalOf(['-e', 'sepolia'])).toContain(
			'To fix it, make the configuration variable readable to this run (if a password was wrong or missing, run again and give the right one).',
		);
	});
});

describe('a secret stored with `rocketh keystore set`, in a project without Hardhat', () => {
	it.each([
		{flags: [], password: 'my own password', typed: 4},
		{flags: ['--dev'], password: undefined, typed: 1},
	])('signs a deployment, with $flags', async ({flags, password, typed}) => {
		/**
		 * What a Foundry project does: `rocketh keystore set DEPLOYER_MNEMONIC`, then `rocketh -e sepolia`
		 * with `configVariable('DEPLOYER_MNEMONIC')` in its config. The password is typed twice to create the
		 * production keystore and once for the run; the development keystore asks for none.
		 */
		process.stdin.isTTY = true;
		promptsMock.mockImplementation(async ({name, message}) => ({
			[name]: message.startsWith('Secret') ? TEST_MNEMONIC : password,
		}));
		const printed: string[] = [];
		const print = (message: string) => printed.push(message);
		const code = await runKeystoreCLI(['set', 'DEPLOYER_MNEMONIC', ...flags], undefined, {print, error: print});
		expect({code, last: printed.at(-1)}).toMatchObject({code: 0, last: expect.stringContaining('DEPLOYER_MNEMONIC')});

		declareLocalAccounts("{mnemonic: configVariable('DEPLOYER_MNEMONIC')}");
		const {provider, raw} = publicNode();
		await rocketh(['-e', 'sepolia'], provider);

		expect(await recoverTransactionAddress({serializedTransaction: raw[0] as never})).toBe(LOCAL_0);
		expect(promptsMock).toHaveBeenCalledTimes(typed);
		expect(promptsMock.mock.calls.every(([{type}]) => type === 'invisible')).toBe(true);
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

it("never touches the developer's own keystores", () => {
	expect(stateOfRealKeystores()).toEqual(realKeystoresBefore);
});
