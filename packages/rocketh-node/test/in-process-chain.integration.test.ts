/**
 * A `memory` run with no provider: the deploy scripts run on a chain in this process (ADR 0031),
 * with no node anywhere.
 *
 * Nothing is mocked. The scripts deploy real bytecode through `@rocketh/deploy`, and the assertions
 * ask the chain. Each project lives in a temp folder.
 */

import {execFile} from 'node:child_process';
import * as fs from 'node:fs';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {configVariable, UnresolvableAccountsError} from 'rocketh';
import {mnemonicToAccount} from 'viem/accounts';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {runFromCLI} from '../src/cli-run.js';
import {loadAndExecuteDeploymentsFromFiles, loadEnvironmentFromFiles} from '../src/executor/index.js';
import {
	assertInProcessChainAvailable,
	createInProcessChain,
	InProcessChainUnavailableError,
} from '../src/in-process-chain.js';

const ANVIL_FIRST = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
const SAFE = '0x00000000000000000000000000000000000005af';

/** Stores 42 in slot 0 when created, and answers every call with slot 0. */
const RUNTIME = '0x5f545f5260205ff3';
const ANSWER = {
	abi: [],
	bytecode: `0x602a5f5567${RUNTIME.slice(2)}5f5260086018f3`,
	deployedBytecode: RUNTIME,
	metadata: '{}',
};
const FORTY_TWO = `0x${'2a'.padStart(64, '0')}`;

const DEPLOY_PACKAGE = new URL('../../rocketh-deploy/dist/index.js', import.meta.url).href;

let project: string;
let originalCwd: string;

beforeEach(() => {
	project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-in-process-'));
	originalCwd = process.cwd();
	writeProject({accounts: {deployer: {default: 0}}});
	process.chdir(project);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	process.chdir(originalCwd);
	fs.rmSync(project, {recursive: true, force: true});
});

function writeProject(config: Record<string, unknown>) {
	fs.writeFileSync(path.join(project, 'package.json'), '{"type": "module"}');
	fs.writeFileSync(path.join(project, 'rocketh.js'), `export const config = ${JSON.stringify(config)};`);
	fs.mkdirSync(path.join(project, 'deploy'), {recursive: true});
	fs.writeFileSync(
		path.join(project, 'deploy', '001_answer.js'),
		`import {deploy} from ${JSON.stringify(DEPLOY_PACKAGE)};
export default async function (env) {
	const {newlyDeployed} = await deploy(env)('Answer', {account: env.namedAccounts.deployer, artifact: ${JSON.stringify(ANSWER)}});
	console.log('newlyDeployed=' + newlyDeployed);
}`,
	);
}

type AnyProvider = {request(args: {method: string; params?: unknown}): Promise<unknown>};

/** What the deployed contract answers, asked of the chain the run left. */
async function answerOf(env: Awaited<ReturnType<typeof loadAndExecuteDeploymentsFromFiles>>) {
	const provider = env.network.provider as unknown as AnyProvider;
	return provider.request({method: 'eth_call', params: [{to: env.get('Answer').address}, 'latest']});
}

const genesisHash = async (env: {network: {provider: unknown}}) =>
	(
		(await (env.network.provider as AnyProvider).request({
			method: 'eth_getBlockByNumber',
			params: ['0x0', false],
		})) as {hash: string}
	).hash;

describe('a memory run with no provider', () => {
	it.each([{}, {environment: 'memory'}])('deploys on a chain in this process (%o)', async (params) => {
		const env = await loadAndExecuteDeploymentsFromFiles(params);

		expect(env.name).toBe('memory');
		expect(env.network.chain.id).toBe(31337);
		expect(env.namedAccounts!.deployer).toBe(ANVIL_FIRST);
		expect(await answerOf(env)).toBe(FORTY_TWO);
		expect(fs.existsSync('deployments')).toBe(false);
	});

	it('gives `loadEnvironmentFromFiles` a chain too', async () => {
		const env = await loadEnvironmentFromFiles({});

		expect(env.namedAccounts!.deployer).toBe(ANVIL_FIRST);
		expect(env.unnamedAccounts).toHaveLength(9);
	});

	it('is at the current time before any transaction, whatever its genesis says', async () => {
		const env = await loadEnvironmentFromFiles({});

		const latest = await env.network.provider.request({method: 'eth_getBlockByNumber', params: ['latest', false]});

		expect(Math.abs(Number(latest!.timestamp) - Date.now() / 1000)).toBeLessThan(60);
	});

	it('has the chain id the environment declares, and its configuration', async () => {
		writeProject({
			accounts: {deployer: {default: 0}},
			environments: {memory: {chain: 1337}},
			chains: {1337: {tags: ['from-1337']}},
		});

		const env = await loadAndExecuteDeploymentsFromFiles({});

		expect(env.network.chain.id).toBe(1337);
		expect(env.tags).toEqual({'from-1337': true});
		expect(await answerOf(env)).toBe(FORTY_TWO);
	});

	it('sends as an impersonated account when the config turns impersonation on', async () => {
		writeProject({
			accounts: {deployer: {default: 0}, safe: {default: SAFE}},
			chains: {31337: {autoImpersonate: true}},
		});
		const env = await loadAndExecuteDeploymentsFromFiles({});
		const provider = env.network.provider as unknown as AnyProvider;
		await provider.request({method: 'hardhat_setBalance', params: [SAFE, '0xde0b6b3a7640000']});

		const hash = await provider.request({
			method: 'eth_sendTransaction',
			params: [{from: SAFE, to: ANVIL_FIRST, value: '0x1'}],
		});

		expect(env.addressSignability[SAFE]).toBe('impersonated');
		expect(await provider.request({method: 'eth_getTransactionReceipt', params: [hash]})).toMatchObject({
			status: '0x1',
			from: SAFE,
		});
	});
});

describe('the accounts of the chain, when the environment declares `localAccounts`', () => {
	const MNEMONIC = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
	const KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
	const ANVIL_SECOND = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8';

	function declare(localAccounts: unknown) {
		writeProject({
			accounts: {deployer: {default: 0}},
			chains: {31337: {localAccounts: {mnemonic: 'not what applies'}}},
			environments: {memory: {overrides: {localAccounts}}},
		});
	}

	it('are the ones rocketh signs for, every option of the mnemonic included, and are funded', async () => {
		const options = {mnemonic: MNEMONIC, passphrase: 'a passphrase', path: "m/44'/60'/1'/0", initialIndex: 3, count: 4};
		const {passphrase, path: base, initialIndex} = options;
		const expected = mnemonicToAccount(MNEMONIC, {
			passphrase,
			path: `${base}/${initialIndex}` as `m/44'/60'/${string}`,
		});
		declare(options);
		const warn = vi.spyOn(console, 'warn');

		const env = await loadAndExecuteDeploymentsFromFiles({});

		expect(env.namedAccounts!.deployer).toBe(expected.address);
		expect(env.addressSignability[expected.address.toLowerCase() as `0x${string}`]).toBe('local');
		expect(await answerOf(env)).toBe(FORTY_TWO);
		expect(env.unnamedAccounts).toHaveLength(3);
		expect(warn.mock.calls.flat().join('\n')).not.toContain('differ');
	});

	it('come from a list of keys, with or without 0x', async () => {
		declare([KEY.slice(2)]);

		const env = await loadAndExecuteDeploymentsFromFiles({});

		expect(env.namedAccounts!.deployer.toLowerCase()).toBe(ANVIL_SECOND);
		expect(env.unnamedAccounts).toEqual([]);
		expect(await answerOf(env)).toBe(FORTY_TWO);
	});

	it('come from a configuration variable, asked for once', async () => {
		declare([configVariable('DEPLOYER_KEY')]);
		const asked: string[] = [];

		const env = await loadAndExecuteDeploymentsFromFiles({
			resolveConfigurationVariable: async (name) => (asked.push(name), KEY),
		});

		expect(env.namedAccounts!.deployer.toLowerCase()).toBe(ANVIL_SECOND);
		expect(asked).toEqual(['DEPLOYER_KEY']);
	});

	it('are the default ones with `null`', async () => {
		declare(null);

		const env = await loadAndExecuteDeploymentsFromFiles({});

		expect(env.namedAccounts!.deployer).toBe(ANVIL_FIRST);
	});

	it('cannot be used: the run reports it as on any chain, asking once', async () => {
		declare([configVariable('DEPLOYER_KEY')]);
		const asked: string[] = [];
		const params = {
			resolveConfigurationVariable: async (name: string) => {
				asked.push(name);
				throw new Error('wrong password');
			},
		};

		await expect(loadAndExecuteDeploymentsFromFiles(params)).rejects.toThrow(UnresolvableAccountsError);
		expect(asked).toEqual(['DEPLOYER_KEY']);
	});

	it('cannot be used, and no account needs them: the run goes on', async () => {
		writeProject({
			accounts: {deployer: `privateKey:${KEY}`},
			environments: {memory: {overrides: {localAccounts: {mnemonic: ''}}}},
		});

		const env = await loadEnvironmentFromFiles({});

		expect(env.namedAccounts!.deployer.toLowerCase()).toBe(ANVIL_SECOND);
		// the chain has anvil's accounts, the named one among them
		expect(env.unnamedAccounts).toHaveLength(9);
	});
});

describe('records saved by a memory run', () => {
	it('are moved aside by the next one, even in the same second, since its chain is empty', async () => {
		// two commands run one after the other can start within one second
		vi.spyOn(Date, 'now').mockReturnValue(Date.now());
		const first = await loadAndExecuteDeploymentsFromFiles({saveDeployments: true});
		const second = await loadAndExecuteDeploymentsFromFiles({saveDeployments: true});

		expect(await genesisHash(second)).not.toBe(await genesisHash(first));
		expect(await answerOf(second)).toBe(FORTY_TWO);
		expect(fs.existsSync(path.join('deployments', 'memory', 'Answer.json'))).toBe(true);
		expect(fs.existsSync(path.join('deployments', 'memory', '.previous', 'Answer.json'))).toBe(true);
	});
});

describe('a run that says where to connect does not get a chain', () => {
	/** A node with a chain id of its own, recording that it was asked. */
	async function withNode(run: (url: string, asked: string[]) => Promise<void>) {
		const asked: string[] = [];
		const server = http.createServer((req, res) => {
			let body = '';
			req.on('data', (chunk) => (body += chunk));
			req.on('end', () => {
				const {id, method} = JSON.parse(body) as {id: number; method: string};
				asked.push(method);
				const result = {
					eth_chainId: '0x539',
					eth_accounts: [SAFE],
					eth_getBlockByNumber: {number: '0x0', hash: `0x${'a'.repeat(64)}`},
				}[method];
				res.setHeader('content-type', 'application/json');
				res.end(JSON.stringify({jsonrpc: '2.0', id, result: result ?? null}));
			});
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		try {
			await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked);
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	}

	it('an endpoint in the `overrides` of `memory` wins', async () => {
		await withNode(async (rpcUrl, asked) => {
			writeProject({
				accounts: {deployer: {default: 0}},
				environments: {memory: {chain: 1337, overrides: {rpcUrl}}},
			});

			const env = await loadEnvironmentFromFiles({});

			expect(asked).toContain('eth_chainId');
			expect(env.namedAccounts!.deployer).toBe(SAFE);
		});
	});

	it('a provider wins', async () => {
		const provider = {
			request: async ({method}: {method: string}) =>
				method === 'eth_chainId' ? '0x539' : method === 'eth_accounts' ? [SAFE] : null,
		};

		const env = await loadEnvironmentFromFiles({provider: provider as never});

		expect(env.namedAccounts!.deployer).toBe(SAFE);
	});

	it('another environment name still needs an endpoint', async () => {
		await expect(loadEnvironmentFromFiles({environment: 'ephemeral'})).rejects.toThrow(
			'Could not find chainId for environment named "ephemeral"',
		);
	});

	it('a fork run of a network called memory dials its fork node', async () => {
		await withNode(async (rpcUrl, asked) => {
			writeProject({
				accounts: {deployer: {default: 0}},
				environments: {memory: {chain: 1, whenForked: {rpcUrl}}},
			});

			await expect(loadEnvironmentFromFiles({environment: {fork: 'memory'}})).rejects.toThrow(
				"Refusing to run as a fork of 'memory'",
			);
			expect(asked).toContain('eth_chainId');
		});
	});
});

describe('createInProcessChain', () => {
	const ask = (provider: unknown, method: string, params: unknown[] = []) =>
		(provider as AnyProvider).request({method, params});

	/** What a project does with Hardhat's in-process chain today: another environment name, saved to export it. */
	it('runs an environment of any name, which saves, and can be used afterwards', async () => {
		const chain = await createInProcessChain();

		const env = await loadAndExecuteDeploymentsFromFiles({provider: chain.provider, environment: 'ephemeral'});

		expect(fs.existsSync(path.join('deployments', 'ephemeral', 'Answer.json'))).toBe(true);
		expect(await ask(chain.provider, 'eth_call', [{to: env.get('Answer').address}, 'latest'])).toBe(FORTY_TWO);
		await chain.close();
	});

	it('gives its state as an alloc map, with the head block', async () => {
		const chain = await createInProcessChain();
		const env = await loadAndExecuteDeploymentsFromFiles({provider: chain.provider});

		const {allocs, blockNumber, timestamp} = await chain.dumpState();

		const deployed = allocs[env.get('Answer').address.toLowerCase() as `0x${string}`];
		expect(deployed).toMatchObject({code: RUNTIME, nonce: '0x1', storage: {[`0x${'0'.repeat(64)}`]: FORTY_TWO}});
		expect(allocs[ANVIL_FIRST].nonce).toBe('0x1');
		expect(BigInt(allocs[ANVIL_FIRST].balance)).toBeLessThan(10_000n * 10n ** 18n);
		// after the empty block the chain starts with
		expect(blockNumber).toBe(2n);
		expect(Math.abs(Number(timestamp) - Date.now() / 1000)).toBeLessThan(60);
	});

	it('takes a chain id, and accounts in the shape of `localAccounts`', async () => {
		vi.stubEnv('IN_PROCESS_TEST_MNEMONIC', 'test test test test test test test test test test test junk');

		const {provider} = await createInProcessChain({
			chainId: 1337,
			localAccounts: {mnemonic: configVariable('IN_PROCESS_TEST_MNEMONIC'), count: 2},
		});

		expect(await ask(provider, 'eth_chainId')).toBe('0x539');
		const accounts = (await ask(provider, 'eth_accounts')) as string[];
		expect(accounts).toHaveLength(2);
		expect(accounts[0]).toBe(ANVIL_FIRST);
		expect(BigInt((await ask(provider, 'eth_getBalance', [accounts[1], 'latest'])) as string)).toBeGreaterThan(0n);
	});

	it('says why its accounts cannot be used, without showing them', async () => {
		const creation = createInProcessChain({localAccounts: ['0xnotakey']});

		await expect(creation).rejects.toThrow('The `localAccounts` of the in-process chain cannot be used: its key 0');
		await expect(creation).rejects.not.toThrow('notakey');
	});
});

describe('when a package of the chain cannot be used', () => {
	const failing = (codes: Record<string, string>) => (module: string) => {
		if (module in codes) throw Object.assign(new Error(module), {code: codes[module]});
		return module;
	};

	it('says which to install', () => {
		const check = () =>
			assertInProcessChainAvailable(
				failing({'@webevm/devnode': 'MODULE_NOT_FOUND', 'evm2-wasm/evm2.wasm': 'MODULE_NOT_FOUND'}),
			);

		expect(check).toThrow(InProcessChainUnavailableError);
		expect(check).toThrow('npm install --save-dev @webevm/devnode evm2-wasm (or: pnpm add -D');
	});

	it.each(['webevm/evm2', 'webevm/console-log'])('asks for a newer webevm when it has no %s', (module) => {
		expect(() => assertInProcessChainAvailable(failing({[module]: 'ERR_PACKAGE_PATH_NOT_EXPORTED'}))).toThrow(
			/too old: webevm[^]*webevm@latest/,
		);
	});

	it('is reported by the CLI without a stack trace', async () => {
		const errors: string[] = [];
		const exits: number[] = [];

		await runFromCLI(() => Promise.reject(new InProcessChainUnavailableError(['webevm'], [])), {
			error: (message) => errors.push(message),
			exit: (code) => exits.push(code),
		});

		expect(exits).toEqual([1]);
		expect(errors).toEqual([expect.stringContaining('npm install --save-dev webevm')]);
		expect(errors[0]).not.toContain('    at ');
	});
});

describe('a run that does not need the chain', () => {
	it('loads without its packages', async () => {
		const hooks = `export async function resolve(specifier, context, next) {
			if (/^(webevm|@webevm|evm2-wasm)/.test(specifier)) throw new Error('loaded ' + specifier);
			return next(specifier, context);
		}`;
		const asModule = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
		const refuse = `import {register} from 'node:module'; register(${JSON.stringify(asModule(hooks))});`;
		const sources = ['index.ts', 'in-process-chain.ts'].map((file) => new URL(`../src/${file}`, import.meta.url).href);

		const {stdout} = await promisify(execFile)(
			process.execPath,
			[
				...['--import', import.meta.resolve('tsx'), '--import', asModule(refuse), '--input-type=module', '-e'],
				`${sources.map((source) => `await import(${JSON.stringify(source)});`).join('')}
				console.log(await import('webevm').then(() => 'not refused', (err) => err.message));`,
			],
			{cwd: fileURLToPath(new URL('..', import.meta.url)), timeout: 60_000},
		);

		expect(stdout).toContain('loaded webevm');
	}, 90_000);
});

describe('the `rocketh` command', () => {
	it('deploys with `-e memory` and ends by itself', async () => {
		const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

		const {stdout} = await promisify(execFile)(
			process.execPath,
			['--import', import.meta.resolve('tsx'), cli, '-e', 'memory'],
			{cwd: project, timeout: 60_000, env: {PATH: process.env.PATH, HOME: project, XDG_CONFIG_HOME: project}},
		);

		expect(stdout).toContain('newlyDeployed=true');
		expect(fs.existsSync(path.join(project, 'deployments'))).toBe(false);
	}, 90_000);
});
