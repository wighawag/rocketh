/**
 * `localAccounts` in a Hardhat project: `hardhat deploy` and `loadEnvironmentFromHardhat`.
 *
 * An environment that declares them signs with them, whatever accounts the Hardhat network of that name
 * configures; an environment that does not keeps the Hardhat network's. Their secret may be a
 * configuration variable, looked up as Hardhat does: the environment variable of that name, else its
 * plugins, so `npx hardhat keystore set DEPLOYER_MNEMONIC` is all a user does.
 *
 * Everything is real: Hardhat, its keystore plugin, its in-process network, the deploy task and the
 * project of `fixtures/local-accounts-project`. Only the folder Hardhat keeps its keystores in is
 * another one, and the last test checks that the user's own was left alone.
 */

import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, statSync} from 'node:fs';
import http from 'node:http';
import {createRequire} from 'node:module';
import {homedir, tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {configVariable} from 'hardhat/config';
import {createHardhatRuntimeEnvironment} from 'hardhat/hre';
import type {HttpNetworkUserConfig, NetworkUserConfig} from 'hardhat/types/config';
import type {HardhatRuntimeEnvironment} from 'hardhat/types/hre';
import type {NetworkConnection} from 'hardhat/types/network';
import hardhatKeystore from '@nomicfoundation/hardhat-keystore';
import {deploy} from '@rocketh/deploy';
import {loadEnvironmentFromFiles} from '@rocketh/node';
import {recoverTransactionAddress} from 'viem';
import hardhatDeploy from '../src/index.js';
import {addForkConfiguration, loadEnvironmentFromHardhat} from '../src/helpers.js';

/** The public test mnemonic and its first two accounts. */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const KEY_0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const KEY_1 = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

const PASSWORD = 'a test password';

/** What Hardhat's keystore refuses to be used with (`isCi`). */
const CI_VARIABLES = [
	'GITHUB_ACTIONS',
	'NOW',
	'DEPLOYMENT_ID',
	'CODEBUILD_BUILD_NUMBER',
	'CI',
	'CONTINUOUS_INTEGRATION',
	'BUILD_NUMBER',
	'RUN_ID',
];

/** Where Hardhat keeps the user's own keystores, worked out before any variable is changed. */
function realKeystoreFiles(): string[] {
	const folder =
		process.platform === 'darwin'
			? path.join(homedir(), 'Library', 'Preferences', 'hardhat-nodejs')
			: process.platform === 'win32'
				? path.join(process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'), 'hardhat-nodejs', 'Config')
				: path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'), 'hardhat-nodejs');
	return ['keystore.json', 'dev.keystore.json', 'hardhat.checksum'].map((name) => path.join(folder, name));
}

/** Their dates and sizes only: they are never opened. */
function stateOf(files: readonly string[]) {
	return files.map((file) => {
		const stats = statSync(file, {throwIfNoEntry: false});
		return stats && {modified: stats.mtimeMs, size: stats.size};
	});
}

// A keystore derives its key from the password slowly, on purpose, and a busy machine makes it slower.
vi.setConfig({testTimeout: 30_000, hookTimeout: 30_000});

const realFiles = realKeystoreFiles();
const realFilesBefore = stateOf(realFiles);
const originalDirectory = process.cwd();
let home: string;

beforeAll(() => {
	process.chdir(fileURLToPath(new URL('./fixtures/local-accounts-project/', import.meta.url)));
});

beforeEach(() => {
	// Hardhat finds its folder from these, depending on the platform, and from nothing else.
	home = mkdtempSync(path.join(tmpdir(), 'hardhat-deploy-local-accounts-'));
	for (const name of [
		'HOME',
		'USERPROFILE',
		'APPDATA',
		'LOCALAPPDATA',
		'XDG_CONFIG_HOME',
		'XDG_DATA_HOME',
		'XDG_CACHE_HOME',
	]) {
		vi.stubEnv(name, home);
	}
	for (const name of [...CI_VARIABLES, 'HH_TEST', 'HARDHAT_FORK', 'DEPLOYER_MNEMONIC']) {
		vi.stubEnv(name, undefined);
	}
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	rmSync(home, {recursive: true, force: true});
});

afterAll(() => {
	process.chdir(originalDirectory);
});

/**
 * A Hardhat network whose account 0 is NOT the local accounts': the same two accounts, swapped. Both
 * have funds, so a deployment by either goes through and its sender says which one was used.
 */
function network(chainId: number): NetworkUserConfig {
	return {
		type: 'edr-simulated',
		chainId,
		accounts: [KEY_1, KEY_0].map((privateKey) => ({privateKey, balance: 10n ** 20n})),
	};
}

const NETWORKS = {sepolia: network(11155111), holesky: network(17000), hoodi: network(560048)};

/**
 * Hardhat on one network, as `npx hardhat --network <name>` creates it. `prompts` are the secrets it
 * asked the user for, each answered with the next of `answers`.
 */
async function hardhat(
	networkName: string,
	{networks = NETWORKS, answers = []}: {networks?: Record<string, NetworkUserConfig>; answers?: string[]} = {},
) {
	const hre = await createHardhatRuntimeEnvironment(
		// The cache is where a fork stores what it fetched.
		{plugins: [hardhatKeystore, hardhatDeploy], networks, paths: {cache: path.join(home, 'cache')}},
		{network: networkName},
	);
	expect(hre.config.keystore.filePath.startsWith(home)).toBe(true);
	expect(hre.config.keystore.devFilePath.startsWith(home)).toBe(true);
	const remaining = [...answers];
	const prompts: string[] = [];
	hre.hooks.registerHandlers('userInterruptions', {
		requestSecretInput: async (_context, _interruptor, description) => {
			prompts.push(description);
			const answer = remaining.shift();
			if (answer === undefined) throw new Error(`the user was asked for one secret too many: ${description}`);
			return answer;
		},
	});
	return {hre, prompts};
}

/** `npx hardhat keystore set DEPLOYER_MNEMONIC`, with `--dev` or answering the password prompts. */
async function keystoreSet(
	value: string,
	{dev, password = PASSWORD}: {dev: boolean; password?: string},
): Promise<void> {
	const {hre} = await hardhat('sepolia', {answers: dev ? [value] : [password, password, value]});
	await hre.tasks.getTask(['keystore', 'set']).run({key: 'DEPLOYER_MNEMONIC', dev});
}

/** `npx hardhat deploy`, returning who signed each transaction that was sent raw, and how many were not. */
async function runDeployTask(hre: HardhatRuntimeEnvironment) {
	const raw: string[] = [];
	let sentByHardhat = 0;
	hre.hooks.registerHandlers('network', {
		onRequest: async (context, connection, request, next) => {
			if (request.method === 'eth_sendRawTransaction') raw.push((request.params as string[])[0]);
			if (request.method === 'eth_sendTransaction') sentByHardhat++;
			return next(context, connection, request);
		},
	});
	await hre.tasks.getTask('deploy').run({noCompile: true, skipPrompts: true, saveDeployments: 'false'});
	const signedByRocketh = await Promise.all(
		raw.map((serializedTransaction) =>
			recoverTransactionAddress({serializedTransaction: serializedTransaction as `0x02${string}`}),
		),
	);
	return {signedByRocketh, sentByHardhat};
}

/** The deployer `loadEnvironmentFromHardhat` resolves, and what signs for it. */
async function deployerOf(hre: HardhatRuntimeEnvironment) {
	const env = await loadEnvironmentFromHardhat({hre});
	return {address: env.namedAccounts.deployer, signer: env.namedSigners.deployer.type};
}

/** The message of a run refused for its accounts, which never holds the secret. */
async function refusalOf(run: Promise<unknown>): Promise<string> {
	const error = await run.then(
		() => undefined,
		(err) => err,
	);
	expect(error).toMatchObject({name: 'HardhatPluginError', pluginId: 'hardhat-deploy'});
	expect(error.message).not.toContain(TEST_MNEMONIC);
	return error.message;
}

describe('localAccounts under Hardhat', () => {
	it("wins over the hardhat network's accounts, in the deploy task and in loadEnvironmentFromHardhat", async () => {
		vi.stubEnv('DEPLOYER_MNEMONIC', TEST_MNEMONIC);
		const {hre} = await hardhat('sepolia');

		expect(await deployerOf(hre)).toEqual({address: LOCAL_0, signer: 'signerOnly'});
		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [LOCAL_0], sentByHardhat: 0});
		// both say so, since account 0 of that network is another one
		const notices = vi
			.mocked(console.warn)
			.mock.calls.flat()
			.filter((text) => String(text).includes('localAccounts'));
		expect(notices).toHaveLength(2);
		for (const notice of notices) {
			expect(notice).toMatch(
				new RegExp(
					`not one of the accounts of the hardhat network "sepolia", which differ \\(index 0 is ${LOCAL_0}, not`,
				),
			);
		}
	});

	it("leaves the hardhat network's accounts in use when none are declared", async () => {
		const {hre, prompts} = await hardhat('holesky');

		const {address, signer} = await deployerOf(hre);
		expect(address.toLowerCase()).toBe(LOCAL_1.toLowerCase());
		expect(signer).toBe('remote');
		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [], sentByHardhat: 1});
		expect(prompts).toEqual([]);
	});
});

describe("a secret in Hardhat's keystore", () => {
	it('signs a deployment from the development keystore', async () => {
		/** `npx hardhat keystore set DEPLOYER_MNEMONIC --dev`, whose password Hardhat keeps itself. */
		await keystoreSet(TEST_MNEMONIC, {dev: true});
		const {hre, prompts} = await hardhat('sepolia');

		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [LOCAL_0], sentByHardhat: 0});
		expect(prompts).toEqual([]);
	});

	it('is not used when the environment variable of that name is set', async () => {
		await keystoreSet('not even a mnemonic', {dev: true});
		vi.stubEnv('DEPLOYER_MNEMONIC', TEST_MNEMONIC);
		const {hre} = await hardhat('sepolia');

		expect(await deployerOf(hre)).toEqual({address: LOCAL_0, signer: 'signerOnly'});
	});

	it('asks for the password once, even when the hardhat network uses the variable too', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		const accounts = {mnemonic: configVariable('DEPLOYER_MNEMONIC'), initialIndex: 1};
		const {hre, prompts} = await hardhat('sepolia', {
			networks: {...NETWORKS, sepolia: {type: 'edr-simulated', chainId: 11155111, accounts}},
			answers: [PASSWORD],
		});

		expect(await deployerOf(hre)).toEqual({address: LOCAL_0, signer: 'signerOnly'});
		expect(prompts).toHaveLength(1);
	});

	it('asks for the password once when two environments are loaded at the same time', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		const {hre, prompts} = await hardhat('sepolia', {answers: [PASSWORD]});

		const [sepolia, hoodi] = await Promise.all(
			['sepolia', 'hoodi'].map(async (name) =>
				loadEnvironmentFromHardhat({hre, connection: await hre.network.create(name)}),
			),
		);
		expect([sepolia.namedAccounts.deployer, hoodi.namedAccounts.deployer]).toEqual([LOCAL_0, LOCAL_0]);
		expect(prompts).toHaveLength(1);
	});

	it('is not asked for by a run whose environment does not use it', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		const {hre, prompts} = await hardhat('holesky');

		await runDeployTask(hre);
		expect(prompts).toEqual([]);
	});
});

describe('the same keystore, read by `@rocketh/node` without Hardhat', () => {
	/**
	 * What the `rocketh` command does in this project, or in one without Hardhat: `loadEnvironmentFromFiles`
	 * reads the files `npx hardhat keystore set` just wrote, from the folder Hardhat keeps them in.
	 */
	async function withoutHardhat(...passwords: string[]) {
		const {hre} = await hardhat('sepolia');
		const {provider} = await hre.network.create('sepolia');
		const prompts: string[] = [];
		const env = await loadEnvironmentFromFiles({
			environment: 'sepolia',
			provider: provider as never,
			saveDeployments: false,
			promptExecutor: {
				prompt: async () => ({proceed: true}),
				exit() {},
				promptSecret: async ({message}) => {
					prompts.push(message);
					return {value: passwords.shift() ?? ''};
				},
			},
		});
		return {deployer: env.namedAccounts.deployer, prompts};
	}

	it('gives the secret of the development keystore, asking nothing', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: true});
		expect(await withoutHardhat()).toEqual({deployer: LOCAL_0, prompts: []});
	});

	it('gives the secret of the production keystore for its password, whatever way that is typed', async () => {
		/** Hardhat normalises the password (NFKC): an `é` is the same as `e` and its accent. */
		await keystoreSet(TEST_MNEMONIC, {dev: false, password: 'mot de passe \u00e9'});
		const {deployer, prompts} = await withoutHardhat('mot de passe e\u0301');
		expect(deployer).toBe(LOCAL_0);
		expect(prompts).toHaveLength(1);
	});

	it('refuses it for another password', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		await expect(withoutHardhat('another password')).rejects.toThrow(
			/"DEPLOYER_MNEMONIC", which could not be read: the password is wrong/,
		);
	});

	it.each(['linux', 'darwin', 'win32'])("is looked for in Hardhat's folder on %s", async (platform) => {
		/** `env-paths` is what Hardhat finds its folder with; both are asked in a process of their own. */
		const plugin = createRequire(fileURLToPath(import.meta.resolve('@nomicfoundation/hardhat-keystore/package.json')));
		const utils = createRequire(plugin.resolve('@nomicfoundation/hardhat-utils/fs'));
		const node = fileURLToPath(new URL('./environment/hardhat-keystore.js', import.meta.resolve('@rocketh/node')));
		const script = `
			Object.defineProperty(process, 'platform', {value: '${platform}'});
			const {default: envPaths} = await import(${JSON.stringify(pathToFileURL(utils.resolve('env-paths')).href)});
			const {hardhatConfigFolder} = await import(${JSON.stringify(pathToFileURL(node).href)});
			console.log(JSON.stringify([hardhatConfigFolder(), envPaths('hardhat').config]));`;
		for (const variables of [{}, {XDG_CONFIG_HOME: '/xdg', APPDATA: '/roaming'}, {XDG_CONFIG_HOME: '', APPDATA: ''}]) {
			const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
				env: {HOME: '/home/me', USERPROFILE: '/home/me', ...variables},
				encoding: 'utf8',
			});
			const [rocketh, itsOwn] = JSON.parse(output);
			expect(rocketh).toBe(itsOwn);
			expect(rocketh).toContain('hardhat-nodejs');
		}
	});
});

describe('a Hardhat test run', () => {
	/** `hardhat test` sets `HH_TEST`, so that no test waits for the password of the production keystore. */
	const loadedBy = {
		loadEnvironmentFromHardhat: async (hre: HardhatRuntimeEnvironment) => loadEnvironmentFromHardhat({hre}),
		'`@rocketh/node`': async (hre: HardhatRuntimeEnvironment) =>
			loadEnvironmentFromFiles({
				environment: 'sepolia',
				provider: (await hre.network.create('sepolia')).provider as never,
				saveDeployments: false,
			}),
	};

	it.each(Object.entries(loadedBy))('is refused a secret of the production keystore, by %s', async (_name, load) => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		vi.stubEnv('HH_TEST', 'true');
		const {hre, prompts} = await hardhat('sepolia');

		await expect(load(hre)).rejects.toThrow(
			/"DEPLOYER_MNEMONIC", which could not be read: .*(not found in the development keystore|not read during a Hardhat test run)/,
		);
		expect(prompts).toEqual([]);
	});

	it.each(Object.entries(loadedBy))('is given one of the development keystore, by %s', async (_name, load) => {
		await keystoreSet(TEST_MNEMONIC, {dev: true});
		vi.stubEnv('HH_TEST', 'true');
		const {hre, prompts} = await hardhat('sepolia');

		expect((await load(hre)).namedAccounts.deployer).toBe(LOCAL_0);
		expect(prompts).toEqual([]);
	});

	it.each(Object.entries(loadedBy))(
		'is not needed for the development keystore to come first, by %s',
		async (_name, load) => {
			await keystoreSet('not even a mnemonic', {dev: false});
			await keystoreSet(TEST_MNEMONIC, {dev: true});
			const {hre, prompts} = await hardhat('sepolia');

			expect((await load(hre)).namedAccounts.deployer).toBe(LOCAL_0);
			expect(prompts).toEqual([]);
		},
	);
});

describe('the same keystore, written by `rocketh keystore` without Hardhat', () => {
	/** `rocketh keystore <argv>`, from the build the `rocketh` command runs. */
	async function rockethKeystore(argv: string[], ...answers: string[]) {
		const url = new URL('./keystore-cli.js', import.meta.resolve('@rocketh/node')).href;
		const {runKeystoreCLI}: typeof import('../../rocketh-node/dist/keystore-cli.js') = await import(url);
		const said: string[] = [];
		const keep = (message: string) => said.push(message);
		const promptSecret = async () => ({value: answers.shift() ?? ''});
		const code = await runKeystoreCLI(argv, {promptSecret}, {print: keep, error: keep});
		if (code !== 0) throw new Error(said.join('\n'));
		return said.join('\n');
	}

	/** `npx hardhat keystore <command>`, returning what it printed. */
	async function hardhatKeystoreTask(command: string, args: {key?: string; dev: boolean}, ...answers: string[]) {
		const {hre} = await hardhat('sepolia', {answers});
		vi.mocked(console.log).mockClear();
		await hre.tasks.getTask(['keystore', command]).run(args);
		return vi.mocked(console.log).mock.calls.flat().join('\n');
	}

	const KEYSTORES = [
		{dev: true, flags: ['--dev'], unlock: []},
		{dev: false, flags: [], unlock: [PASSWORD]},
	];

	it.each(KEYSTORES)('is read, added to and deleted from by Hardhat ($flags)', async ({dev, flags, unlock}) => {
		/** rocketh creates it, the password typed twice; Hardhat checks its HMAC on every one of these. */
		await rockethKeystore(['set', 'DEPLOYER_MNEMONIC', ...flags], ...unlock, ...unlock, TEST_MNEMONIC);
		expect(await hardhatKeystoreTask('get', {key: 'DEPLOYER_MNEMONIC', dev}, ...unlock)).toBe(TEST_MNEMONIC);

		const {hre} = await hardhat('sepolia', {answers: unlock});
		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [LOCAL_0], sentByHardhat: 0});

		await hardhatKeystoreTask('set', {key: 'BY_HARDHAT', dev}, ...unlock, 'a phrase \u00e9');
		await rockethKeystore(['delete', 'DEPLOYER_MNEMONIC', ...flags], ...unlock);
		expect(await hardhatKeystoreTask('list', {dev})).not.toContain('DEPLOYER_MNEMONIC');
		expect(await hardhatKeystoreTask('get', {key: 'BY_HARDHAT', dev}, ...unlock)).toBe('a phrase \u00e9');
		await hardhatKeystoreTask('delete', {key: 'BY_HARDHAT', dev}, ...unlock);
		expect(await rockethKeystore(['list', ...flags])).toContain('does not contain any keys');
	});

	it.each(KEYSTORES)('is added to when Hardhat made it, every other secret kept ($flags)', async (keystore) => {
		const {dev, flags, unlock} = keystore;
		await keystoreSet(TEST_MNEMONIC, {dev});
		await rockethKeystore(['set', 'BY_ROCKETH', ...flags], ...unlock, 'a phrase \u00e9');

		expect(await hardhatKeystoreTask('get', {key: 'BY_ROCKETH', dev}, ...unlock)).toBe('a phrase \u00e9');
		expect(await hardhatKeystoreTask('get', {key: 'DEPLOYER_MNEMONIC', dev}, ...unlock)).toBe(TEST_MNEMONIC);
		expect(await rockethKeystore(['list', ...flags])).toMatch(/DEPLOYER_MNEMONIC\nBY_ROCKETH$/);
	});

	it('is where Hardhat says it is', async () => {
		for (const {dev, flags} of KEYSTORES) {
			expect(await rockethKeystore(['path', ...flags])).toBe(await hardhatKeystoreTask('path', {dev}));
		}
	});
});

describe('a variable Hardhat cannot give', () => {
	it('is reported with where to set it, and what an index would mean without it', async () => {
		const {hre} = await hardhat('sepolia');

		const message = await refusalOf(runDeployTask(hre));
		expect(message).toBe(await refusalOf(loadEnvironmentFromHardhat({hre})));
		expect(message).toBe(
			[
				`cannot resolve the named account "deployer" for environment "sepolia" (chain 11155111, endpoint hardhat's in-process network):`,
				`  - "deployer" is configured as index 0, one of the local accounts declared in \`environments.sepolia.overrides.localAccounts\`, but its \`mnemonic\` is the configuration variable "DEPLOYER_MNEMONIC", which was not found.`,
				`An account given by index in "sepolia" is one of the local accounts it declares. To fix it, set the configuration variable where Hardhat looks it up: an environment variable of that name or, with the hardhat-keystore plugin, \`npx hardhat keystore set <name>\` (a keystore is not read on CI). To use the accounts of the hardhat network "sepolia" instead, set \`localAccounts: null\` in \`environments.sepolia.overrides\` (or in its \`whenForked\`, for fork runs only).`,
			].join('\n'),
		);
	});

	it("is reported with the keystore's own reason when that fails", async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		const {hre} = await hardhat('sepolia', {answers: ['another password']});

		const message = await refusalOf(loadEnvironmentFromHardhat({hre}));
		expect(message).toMatch(/"DEPLOYER_MNEMONIC", which could not be read: HHE\d+: Invalid password/);
		expect(message).toContain('run again and give the right one');
		expect(message).not.toContain('another password');
	});
});

/** `npx hardhat node --network <name>`, on a free port. */
async function startNode(hre: HardhatRuntimeEnvironment, networkName: string) {
	const createServer = vi.spyOn(http, 'createServer');
	const node = await hre.network.createServer(networkName, '127.0.0.1');
	const httpServer = createServer.mock.results[0].value as http.Server;
	createServer.mockRestore();
	const {address, port} = await node.listen();
	return {
		url: `http://${address}:${port}`,
		/**
		 * Hardhat's own `close` waits for every connection that has not carried a request yet, and a fork in
		 * this process keeps such spare ones to the node it forks: the wait can last a minute.
		 */
		async close() {
			const closed = node.close();
			httpServer.closeAllConnections();
			await closed;
		},
	};
}

describe('HARDHAT_FORK', () => {
	let node: Awaited<ReturnType<typeof startNode>>;
	let url: string;

	/** The live network, which is another Hardhat node here. */
	beforeEach(async () => {
		const {hre} = await hardhat('sepolia');
		node = await startNode(hre, 'sepolia');
		url = node.url;
	});
	afterEach(() => node.close());

	/** `HARDHAT_FORK=<name> npx hardhat ...`; without `localAccounts` the fork deploys from LOCAL_1. */
	function forking(name: string) {
		vi.stubEnv('HARDHAT_FORK', name);
		return hardhat(name, {
			networks: addForkConfiguration({
				[name]: {type: 'http', url, accounts: {mnemonic: TEST_MNEMONIC, initialIndex: 1}},
			}),
		});
	}

	it('sends as the localAccounts of the environment it forks, without signing', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: true});
		const {hre} = await forking('sepolia');

		expect(await deployerOf(hre)).toEqual({address: LOCAL_0, signer: 'signerOnly'});
		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [], sentByHardhat: 1});
	});

	it('signs with them when `whenForked.signTransactions` asks for it, since a Hardhat fork reports 31337', async () => {
		vi.stubEnv('DEPLOYER_MNEMONIC', TEST_MNEMONIC);
		const {hre} = await forking('hoodi-signed');

		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [LOCAL_0], sentByHardhat: 0});
	});

	it('deploys what the live run deploys: same address, sender, nonce and gas', async () => {
		vi.stubEnv('DEPLOYER_MNEMONIC', TEST_MNEMONIC);
		async function deployOn({provider}: NetworkConnection, environment: 'sepolia' | {fork: 'sepolia'}) {
			const env = await loadEnvironmentFromFiles({
				environment,
				provider: provider as never,
				saveDeployments: false,
			});
			const deployment = await deploy(env)('Empty', {
				account: 'deployer',
				artifact: {abi: [], bytecode: '0x600160005360016000f3', metadata: ''},
				args: [],
			});
			const hash = deployment.transaction!.hash;
			const transaction = await env.network.provider.request({method: 'eth_getTransactionByHash', params: [hash]});
			const receipt = await env.network.provider.request({method: 'eth_getTransactionReceipt', params: [hash]});
			return {
				address: deployment.address,
				from: receipt!.from,
				nonce: transaction!.nonce,
				gas: transaction!.gas,
				gasUsed: receipt!.gasUsed,
				signer: env.addressSignability[LOCAL_0.toLowerCase() as `0x${string}`],
			};
		}
		const {hre} = await forking('sepolia');
		const connection = await hre.network.create('fork');
		const rehearsed = await deployOn(connection, {fork: 'sepolia'});
		// the fork network's own accounts start at LOCAL_1, and once done nobody else can send as LOCAL_0
		await expect(
			connection.provider.request({method: 'eth_sendTransaction', params: [{from: LOCAL_0, to: LOCAL_1}]}),
		).rejects.toThrow();

		vi.stubEnv('HARDHAT_FORK', undefined);
		const {hre: liveHre} = await hardhat('sepolia', {
			networks: {sepolia: {type: 'http', url, accounts: 'remote'}},
		});
		expect(await deployOn(await liveHre.network.create('sepolia'), 'sepolia')).toEqual(rehearsed);
	});

	/** A `networks.fork` that gives the fork the live network's chain id. */
	it('refuses to sign on a fork given a real chain id, before asking for any secret', async () => {
		vi.stubEnv('HARDHAT_FORK', 'hoodi-signed');
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		const {hre, prompts} = await hardhat('hoodi-signed', {
			networks: addForkConfiguration({
				'hoodi-signed': {type: 'http', url},
				fork: {type: 'edr-simulated', chainType: 'l1', chainId: 560048},
			}),
		});

		const message = await refusalOf(runDeployTask(hre));
		expect(message).toBe(await refusalOf(loadEnvironmentFromHardhat({hre})));
		expect(message).toContain("Refusing to sign on this fork of 'hoodi-signed'");
		expect(message).toContain('chain id 560048');
		expect(prompts).toEqual([]);
	});

	/**
	 * A `fork` network written by hand for a fork node that is already running. With `accounts`, Hardhat
	 * signs what is sent through it, for the real chain id such a node reports.
	 */
	describe('on a `fork` network of type http', () => {
		let forkNode: Awaited<ReturnType<typeof startNode>>;
		let forkUrl: string;
		/** What the fork node was sent: `[method, params]`, transactions and impersonations only. */
		let received: [string, unknown][];

		beforeEach(async () => {
			vi.stubEnv('DEPLOYER_MNEMONIC', TEST_MNEMONIC);
			vi.stubEnv('HARDHAT_FORK', 'sepolia');
			const {hre} = await hardhat('sepolia', {
				networks: addForkConfiguration({
					sepolia: {type: 'http', url},
					fork: {type: 'edr-simulated', chainType: 'l1', chainId: 11155111},
				}),
			});
			received = [];
			hre.hooks.registerHandlers('network', {
				onRequest: async (context, connection, request, next) => {
					if (/^eth_send|mpersonat/.test(request.method)) received.push([request.method, request.params]);
					return next(context, connection, request);
				},
			});
			forkNode = await startNode(hre, 'fork');
			forkUrl = forkNode.url;
		});
		afterEach(() => forkNode.close());

		function onTheForkNode(accounts: HttpNetworkUserConfig['accounts'], name = 'sepolia') {
			vi.stubEnv('HARDHAT_FORK', name);
			return hardhat(name, {
				networks: {[name]: {type: 'http', url}, fork: {type: 'http', url: forkUrl, accounts}},
			});
		}

		it.each<[string, HttpNetworkUserConfig['accounts']]>([
			['the same key', [KEY_0]],
			['another key', [KEY_1]],
			['a mnemonic', {mnemonic: TEST_MNEMONIC}],
		])('refuses to send as the localAccounts when Hardhat has %s to sign with', async (_what, accounts) => {
			const {hre} = await onTheForkNode(accounts);
			const connection = await hre.network.create('fork');
			const env = await loadEnvironmentFromHardhat({hre, connection});
			expect(env.network.chain.id).toBe(11155111);

			for (const run of [
				() => runDeployTask(hre),
				() =>
					deploy(env)('Empty', {account: 'deployer', artifact: {abi: [], bytecode: '0x00', metadata: ''}, args: []}),
			]) {
				const error = await run().then(
					() => undefined,
					(err) => err,
				);
				expect(error?.message).toContain(`Could not send a transaction from ${LOCAL_0.toLowerCase()}`);
				expect(error.message).toContain('the hardhat network "fork" has `accounts` of its own');
				expect(error.message).toContain('Set `accounts: \'remote\'` on "fork"');
			}
			expect(received).toEqual([]);
		});

		it("has the fork node send as them with `accounts: 'remote'`", async () => {
			const {hre} = await onTheForkNode('remote');
			expect(await runDeployTask(hre)).toEqual({signedByRocketh: [], sentByHardhat: 1});
			expect(received).toEqual([
				['hardhat_impersonateAccount', [LOCAL_0.toLowerCase()]],
				['eth_sendTransaction', [expect.objectContaining({from: LOCAL_0.toLowerCase()})]],
				['hardhat_stopImpersonatingAccount', [LOCAL_0.toLowerCase()]],
			]);
		});

		it('leaves to Hardhat the accounts it alone has the key of', async () => {
			// 'holesky' declares no `localAccounts`, so an index is one of the hardhat network's
			const {hre} = await onTheForkNode([KEY_1], 'holesky');
			await runDeployTask(hre);
			expect(received.map(([method]) => method)).toEqual(['eth_sendRawTransaction']);
			const [raw] = received[0][1] as [`0x02${string}`];
			expect(await recoverTransactionAddress({serializedTransaction: raw})).toBe(LOCAL_1);
		});
	});

	it("goes back to the fork network's accounts with `whenForked: {localAccounts: null}`", async () => {
		const {hre, prompts} = await forking('hoodi');

		const {address, signer} = await deployerOf(hre);
		expect(address.toLowerCase()).toBe(LOCAL_1.toLowerCase());
		expect(signer).toBe('remote');
		expect(await runDeployTask(hre)).toEqual({signedByRocketh: [], sentByHardhat: 1});
		expect(prompts).toEqual([]);
	});

	/**
	 * A script or a test that opens its own connection, to the live network instead of the `fork` one:
	 * the run would sign on it with the production accounts. No secret is looked up first.
	 */
	it('is refused on a connection that is not a fork, before asking for any secret', async () => {
		await keystoreSet(TEST_MNEMONIC, {dev: false});
		const {hre, prompts} = await forking('sepolia');

		const message = await refusalOf(
			(async () => loadEnvironmentFromHardhat({hre, connection: await hre.network.create('sepolia')}))(),
		);
		expect(message).toContain(`Refusing to run as a fork of 'sepolia': the node at ${url} did not confirm`);
		expect(message).toContain('the hardhat network "sepolia"');
		expect(message).toContain('addForkConfiguration');
		expect(prompts).toEqual([]);
	});

	/** `networks.fork` written by hand, without `addForkConfiguration` and without a `forking`. */
	it('is refused by the deploy task when the `fork` network forks nothing', async () => {
		vi.stubEnv('HARDHAT_FORK', 'sepolia');
		vi.stubEnv('DEPLOYER_MNEMONIC', TEST_MNEMONIC);
		const {hre} = await hardhat('sepolia', {networks: {...NETWORKS, fork: network(31337)}});

		const message = await refusalOf(runDeployTask(hre));
		expect(message).toContain(`Refusing to run as a fork of 'sepolia'`);
		expect(message).toContain('the hardhat network "fork"');
	});
});

it("never touches the user's own keystores", () => {
	expect(stateOf(realFiles)).toEqual(realFilesBefore);
});
