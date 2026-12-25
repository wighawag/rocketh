/**
 * A project whose RPC URL is a secret of the keystore (ADR 0032): `rpcUrl: configVariable('<name>')` in
 * `rocketh/config.ts`, the value stored with `rocketh keystore set`. The project is in a temp folder, the
 * node a chain behind a real HTTP server whose URL has a key in it, and only the terminal is faked.
 */
import * as fs from 'node:fs';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspect} from 'node:util';
import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {runFromCLI} from '../src/cli-run.js';
import {createInProcessChain, type InProcessChain} from '../src/in-process-chain.js';
import {
	collectAllDeployments,
	exportConfiguredDeployments,
	exportDeployments,
	loadAndExecuteDeploymentsFromFiles,
	readAndResolveConfig,
	type ExportProviderConnector,
} from '../src/index.js';
import {runKeystoreCLI} from '../src/keystore-cli.js';
import {
	stateOfRealKeystores,
	useTemporaryHardhatConfig,
	type TemporaryHardhatConfig,
} from './support/hardhat-config-folder.js';

const promptsMock = vi.hoisted(() => vi.fn());
vi.mock('prompts', () => ({default: promptsMock}));

// A keystore's password is stretched slowly, on purpose, and a busy machine makes it slower.
vi.setConfig({testTimeout: 60_000});

const MNEMONIC = 'test test test test test test test test test test test junk';
const PASSWORD = 'a test password';
const KEY = 'a1B2c3D4e5F6g7H8';
/** A chain viem does not know. */
const CHAIN = 987654321;
const entry = (file: string) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..', file);

const realKeystoresBefore = stateOfRealKeystores();
const stdinIsTTY = process.stdin.isTTY;
let chain: InProcessChain;
let node: http.Server;
let secretUrl: string;
let requests: string[];
let folder: string;
let cwd: string;
let hardhatConfig: TemporaryHardhatConfig;
let printed: string[];

beforeEach(async () => {
	hardhatConfig = useTemporaryHardhatConfig();
	chain = await createInProcessChain({chainId: CHAIN});
	requests = [];
	node = http.createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', async () => {
			requests.push(request.url!);
			const {id, method, params} = JSON.parse(body);
			const answer = await chain.provider.request({method, params} as never).then(
				(result: unknown) => ({result}),
				({code, message, data}) => ({error: {code, message, data}}),
			);
			response.end(JSON.stringify({id, jsonrpc: '2.0', ...answer}));
		});
	});
	await new Promise<void>((resolve) => node.listen(0, '127.0.0.1', resolve));
	secretUrl = `http://127.0.0.1:${(node.address() as AddressInfo).port}/v3/${KEY}`;

	folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-secret-rpc-url-'));
	cwd = process.cwd();
	process.chdir(folder);
	fs.mkdirSync('rocketh');
	fs.mkdirSync('deploy');
	fs.writeFileSync('package.json', '{"type": "module"}');
	fs.writeFileSync(
		'deploy/001_box.js',
		`import {deploy} from ${JSON.stringify(entry('rocketh-deploy/dist/index.js'))};
export default async function (env) {
	await deploy(env)('Box', {account: 'deployer', artifact: {abi: [], bytecode: '0x600160005360016000f3', metadata: '{}'}});
}`,
	);
	process.stdin.isTTY = true;
	printed = [];
	for (const method of ['log', 'warn', 'error', 'info'] as const) {
		vi.spyOn(console, method).mockImplementation((...args) => void printed.push(inspect(args, {depth: 10})));
	}
	for (const [name, value] of [
		['TEST_RPC_URL', secretUrl],
		['TEST_MNEMONIC', MNEMONIC],
	]) {
		promptsMock.mockImplementation(async ({name, message}) => ({
			[name]: message.startsWith('Secret') ? value : PASSWORD,
		}));
		const quiet = {print: () => {}, error: () => {}};
		expect(await runKeystoreCLI(['set', name], undefined, quiet)).toBe(0);
	}
	promptsMock.mockReset();
	promptsMock.mockImplementation(async ({name}) => ({[name]: PASSWORD}));
});

afterEach(async () => {
	process.chdir(cwd);
	process.stdin.isTTY = stdinIsTTY;
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	hardhatConfig.remove();
	fs.rmSync(folder, {recursive: true, force: true});
	node.closeAllConnections();
	await new Promise((resolve) => node.close(resolve));
	await chain.close();
	expect(stateOfRealKeystores()).toEqual(realKeystoresBefore);
});

function project({environments, chains = '{}'}: {environments: string; chains?: string}) {
	fs.writeFileSync(
		'rocketh/config.ts',
		`import {configVariable} from ${JSON.stringify(entry('rocketh/src/index.ts'))};
const rpcUrl = configVariable('TEST_RPC_URL');
const localAccounts = {mnemonic: configVariable('TEST_MNEMONIC')};
export const config = {
	environments: ${environments},
	chains: ${chains},
	accounts: {deployer: 0},
	defaultPollingInterval: 0.001,
	export: [{path: 'generated/contracts.ts'}],
};`,
	);
}

/** Runs `rocketh <argv>`, returning what it printed as an error. */
async function rocketh(...argv: string[]): Promise<string[]> {
	const program = buildCLIProgram('0.0.0-test');
	program.exitOverride();
	program.parse([...argv, '--skip-prompts', '--skip-gas-report'], {from: 'user'});
	const errors: string[] = [];
	await runFromCLI(() => loadAndExecuteDeploymentsFromFiles(toExecutionParams(program.opts<RockethCLIOptions>())), {
		error: (message) => errors.push(message),
		exit: () => {},
	});
	return errors;
}

/** Nothing the run printed or left in the project holds the URL. */
function expectNoSecretLeft(...texts: string[]) {
	const files = fs
		.readdirSync(folder, {recursive: true, withFileTypes: true})
		.filter((file) => file.isFile())
		.map((file) => fs.readFileSync(path.join(file.parentPath, file.name), 'utf8'));
	for (const text of [...files, ...printed, ...texts]) {
		expect(text).not.toContain(KEY);
		expect(text).not.toContain(new URL(secretUrl).host);
	}
}

const connectProvider: ExportProviderConnector = (url) => new JSONRPCHTTPProvider(url) as never;

describe('an RPC URL kept in the keystore', () => {
	it.each([
		['of a chain viem does not know', `{live: {chain: ${CHAIN}}}`, `{${CHAIN}: {rpcUrl, localAccounts}}`],
		[
			'of an environment, on a chain with an endpoint of its own',
			`{live: {chain: ${CHAIN}, overrides: {rpcUrl, localAccounts}}}`,
			`{${CHAIN}: {rpcUrl: 'http://127.0.0.1:1/public'}}`,
		],
	])(
		'%s: a deploy asks for the password once, and saves and exports nothing of it',
		async (_, environments, chains) => {
			project({environments, chains});

			expect(await rocketh('-e', 'live')).toEqual([]);

			expect(promptsMock).toHaveBeenCalledTimes(1);
			expect(new Set(requests)).toEqual(new Set([`/v3/${KEY}`]));
			expect(fs.existsSync('deployments/live/Box.json')).toBe(true);
			expect(fs.existsSync('generated/contracts.ts')).toBe(true);
			expectNoSecretLeft();

			// `rocketh-export --verify`, one environment, then every one through the configured exports
			promptsMock.mockClear();
			requests = [];
			const config = await readAndResolveConfig();
			await exportDeployments(config, 'live', {out: ['verified.json'], verify: true, connectProvider});
			expect(promptsMock).toHaveBeenCalledTimes(1);
			expect(new Set(requests)).toEqual(new Set([`/v3/${KEY}`]));
			requests = [];
			await exportConfiguredDeployments(config, {verify: true, connectProvider});
			expect(new Set(requests)).toEqual(new Set([`/v3/${KEY}`]));
			expectNoSecretLeft();
		},
	);

	it('is asked for once by an export that verifies several environments', async () => {
		project({
			environments: `{live: {chain: ${CHAIN}, overrides: {rpcUrl, localAccounts}}, other: {chain: ${CHAIN}, overrides: {rpcUrl, localAccounts}}}`,
			chains: `{${CHAIN}: {rpcUrl}}`,
		});
		expect(await rocketh('-e', 'live')).toEqual([]);
		expect(await rocketh('-e', 'other')).toEqual([]);
		promptsMock.mockClear();

		const all = await collectAllDeployments(await readAndResolveConfig(), {verify: true, connectProvider});

		expect(Object.keys(all[CHAIN])).toEqual(['live', 'other']);
		expect(promptsMock).toHaveBeenCalledTimes(1);
	});

	it('is not asked for by a run on another network', async () => {
		project({
			environments: `{live: {chain: ${CHAIN}, overrides: {rpcUrl}}, memory: {}}`,
			chains: `{${CHAIN}: {rpcUrl}}`,
		});

		expect(await rocketh('-e', 'memory')).toEqual([]);

		expect(promptsMock).not.toHaveBeenCalled();
		expect(requests).toEqual([]);
	});

	it('stops the run with what to do when it is not stored', async () => {
		project({environments: `{live: {chain: 1, overrides: {rpcUrl: configVariable('NOT_STORED')}}}`});
		const fetched = vi.spyOn(globalThis, 'fetch');

		const [error, ...others] = await rocketh('-e', 'live');

		expect(others).toEqual([]);
		expect(error).toBe(
			'Cannot connect to the node of "live": its `rpcUrl` is the configuration variable "NOT_STORED", which was not ' +
				'found. Set it where this run looks it up (for the `rocketh` command, an environment variable of that name or, ' +
				"except on CI, Hardhat's keystore, which `rocketh keystore set <name>` fills). No other endpoint was tried.",
		);
		expect(fetched).not.toHaveBeenCalled();
	});

	it('is not shown by a verify that cannot reach the node', async () => {
		project({
			environments: `{live: {chain: ${CHAIN}, overrides: {rpcUrl, localAccounts}}}`,
			chains: `{${CHAIN}: {rpcUrl}}`,
		});
		expect(await rocketh('-e', 'live')).toEqual([]);
		node.closeAllConnections();
		await new Promise((resolve) => node.close(resolve));

		const verified = exportDeployments(await readAndResolveConfig(), 'live', {
			out: ['verified.json'],
			verify: true,
			connectProvider,
		});

		const error = await verified.then(
			() => undefined,
			(thrown) => thrown as Error,
		);
		expect(error?.message).toContain("Failed To Fetch at configVariable('TEST_RPC_URL')");
		expectNoSecretLeft(inspect(error, {depth: 20, showHidden: true}));
	});
});
