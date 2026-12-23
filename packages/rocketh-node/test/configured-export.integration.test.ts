/**
 * The exports declared in config, written WITHOUT deploying: `exportConfiguredDeployments` (what
 * `rocketh-export` runs, and `@rocketh/export`'s `runConfigured`).
 *
 * A project whose generated contracts file is not committed (a fresh clone, a web build) regenerates
 * it from the records with:
 *
 * ```ts
 * import {exportConfiguredDeployments, readAndResolveConfig} from '@rocketh/node';
 *
 * await exportConfiguredDeployments(await readAndResolveConfig(), {environmentName: 'sepolia'});
 * ```
 *
 * and the file's path lives only in `rocketh/config.ts`. What it pins:
 *
 * 1. BYTE IDENTITY: for the same records, entries and environment, the files are exactly the ones the
 *    end of a deploy run writes, every built-in form and `format` functions (sync and async, using
 *    `context.environment` or not) included;
 * 2. the ENVIRONMENT: optional; when given it must hold a deployment (refused before any `format` is
 *    called), and every `format` receives it as `context.environment`; without it, `undefined`;
 * 3. ALL OR NOTHING: one entry that cannot be written (nothing to export, a `format` that throws,
 *    a failed verify) writes nothing for any entry, and the error names every failed entry;
 * 4. `verify` checks each entry against the chain before anything is written.
 *
 * The config is a `rocketh.js` (so it can hold functions) in a per-test temp directory the test
 * `chdir`s into (how `readConfig` finds it); every file is written inside that directory.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {EIP1193CoreProvider, EIP1193ProviderWithoutEvents} from 'eip-1193';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {loadAndExecuteDeploymentsFromFiles, readAndResolveConfig} from '../src/executor/index.js';
import {
	ConfiguredExportError,
	exportConfiguredDeployments,
	NoDeploymentsError,
	NoOutputPathError,
	OnChainVerificationError,
} from '../src/index.js';

const NODE_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as `0x${string}`;
const TOKEN_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`;
const OTHER_ADDRESS = '0x00000000000000000000000000000000000000aa' as `0x${string}`;

declare global {
	// eslint-disable-next-line no-var
	var __formatCalls: number | undefined;
}

let tmpDir: string;
let originalCwd: string;
let scriptDir: string;
let deploymentsDir: string;

beforeEach(() => {
	tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-configured-export-')));
	originalCwd = process.cwd();
	scriptDir = path.join(tmpDir, 'deploy');
	deploymentsDir = path.join(tmpDir, 'deployments');
	fs.mkdirSync(scriptDir, {recursive: true});
	globalThis.__formatCalls = 0;
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, {recursive: true, force: true});
	delete globalThis.__formatCalls;
});

/** Write `rocketh.js` whose `export` list is the given JavaScript SOURCE, and move into its folder. */
function writeConfig(exportSource: string, rest: Record<string, unknown> = {}) {
	fs.writeFileSync(
		path.join(tmpDir, 'rocketh.js'),
		`const rest = ${JSON.stringify({...rest, deployments: deploymentsDir})};\n` +
			`export const config = {...rest, export: ${exportSource}};\n`,
	);
	process.chdir(tmpDir);
}

/** The path `name` inside the temp directory, as a JavaScript string literal. */
const at = (name: string) => JSON.stringify(path.join(tmpDir, name));

function optionsFor(argv: string[]): RockethCLIOptions {
	const program = buildCLIProgram('0.0.0-test');
	program.exitOverride();
	program.configureOutput({writeOut: () => {}, writeErr: () => {}});
	program.parse(argv, {from: 'user'});
	return program.opts<RockethCLIOptions>();
}

function mockProvider(): EIP1193ProviderWithoutEvents {
	return {
		request: (async (args: {method: string; params?: unknown}) => {
			switch (args.method) {
				case 'eth_chainId':
					return '0x7a69';
				case 'eth_accounts':
					return [NODE_ACCOUNT];
				case 'eth_getBlockByNumber':
					return {number: '0x0', hash: '0x' + '0'.repeat(64)};
				case 'eth_blockNumber':
					return '0x1';
				case 'eth_feeHistory':
					return {
						oldestBlock: '0x1',
						baseFeePerGas: ['0x1', '0x1'],
						gasUsedRatio: [0.5],
						reward: [['0x1', '0x1', '0x1']],
					};
				default:
					throw new Error(`mock: ${args.method}`);
			}
		}) as never,
	} as EIP1193ProviderWithoutEvents;
}

/** A deploy script recording one deployment (`Token`). */
function writeDeployScript() {
	fs.writeFileSync(
		path.join(scriptDir, '001_deploy.js'),
		`export default async function (env) {
	await env.save('Token', {
		address: ${JSON.stringify(TOKEN_ADDRESS)},
		abi: [{type: 'function', name: 'totalSupply', inputs: [], outputs: [{type: 'uint256', name: ''}], stateMutability: 'view'}],
		bytecode: '0x6001',
		argsData: '0x',
		metadata: '',
		linkedData: {prefix: 'hello'},
		receipt: {blockHash: '0x' + '1'.repeat(64), blockNumber: '0x1', transactionIndex: '0x0'},
	});
}`,
	);
}

/** An environment recorded earlier: `sepolia`, chain 11155111, holding `Registry`. */
function recordOtherEnvironment() {
	const folder = path.join(deploymentsDir, 'sepolia');
	fs.mkdirSync(folder, {recursive: true});
	fs.writeFileSync(
		path.join(folder, '.chain'),
		JSON.stringify({chainId: '11155111', genesisHash: '0x' + '2'.repeat(64)}),
	);
	fs.writeFileSync(
		path.join(folder, 'Registry.json'),
		JSON.stringify({address: OTHER_ADDRESS, abi: [], bytecode: '0x00', argsData: '0x', metadata: ''}),
	);
}

/** `rocketh -e localhost`: a deploy run that saves, and so runs the configured exports at its end. */
function deployLocalhost() {
	return loadAndExecuteDeploymentsFromFiles({
		...toExecutionParams(optionsFor(['--skip-prompts', '--skip-gas-report', '-s', scriptDir, '-e', 'localhost'])),
		provider: mockProvider(),
	});
}

/** Every file under the temp directory except the config, the scripts and the records, with its bytes. */
function writtenFiles(): Record<string, string> {
	const result: Record<string, string> = {};
	const walk = (dir: string) => {
		for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
			const full = path.join(dir, entry.name);
			if (full === scriptDir || full === deploymentsDir || entry.name === 'rocketh.js') continue;
			if (entry.isDirectory()) walk(full);
			else result[path.relative(tmpDir, full)] = fs.readFileSync(full, 'utf-8');
		}
	};
	walk(tmpDir);
	return result;
}

/** Remove every file `writtenFiles` lists. */
function removeWrittenFiles() {
	for (const file of Object.keys(writtenFiles())) {
		fs.rmSync(path.join(tmpDir, file));
	}
}

/** A config with one entry of every kind: each built-in form, sync and async `format`, with and without the environment. */
const everyKind = () => `[
	{path: [${at('web/all.ts')}, ${at('web/all.js')}, ${at('web/all.json')}]},
	{path: ${at('web/all-bytecode.json')}, bytecode: true, devChainName: 'my-project (dev)'},
	{path: ${at('web/schema.txt')}, format: (byChain) => { globalThis.__formatCalls++; return Object.keys(byChain).join(',') + '\\n'; }},
	{path: [${at('scripts/current.json')}, ${at('scripts/current.txt')}], format: (byChain, {environment}) => { globalThis.__formatCalls++; return JSON.stringify(environment, null, 2); }},
	{path: ${at('scripts/addresses.env')}, format: async (byChain, {environment}) => { globalThis.__formatCalls++; return Object.entries(environment.contracts).map(([n, c]) => n + '=' + c.address + '\\n').join(''); }},
]`;

describe('exportConfiguredDeployments: the configured exports, without deploying', () => {
	/**
	 * THE HEADLINE: a fresh clone (the generated files are not committed) regenerates exactly what the
	 * last deploy wrote, byte for byte, for every kind of entry, from the records alone.
	 */
	it('writes the same bytes the deploy step writes, for every kind of entry', async () => {
		writeConfig(everyKind());
		writeDeployScript();
		recordOtherEnvironment();

		await deployLocalhost();
		const fromDeploy = writtenFiles();
		expect(Object.keys(fromDeploy).sort()).toEqual(
			[
				'scripts/addresses.env',
				'scripts/current.json',
				'scripts/current.txt',
				'web/all-bytecode.json',
				'web/all.d.ts',
				'web/all.js',
				'web/all.json',
				'web/all.ts',
				'web/schema.txt',
			].map((p) => path.join(...p.split('/'))),
		);
		expect(fromDeploy[path.join('web', 'schema.txt')]).toBe('31337,11155111\n');
		expect(fromDeploy[path.join('scripts', 'addresses.env')]).toBe(`Token=${TOKEN_ADDRESS}\n`);

		// the fresh clone: no generated file, the records only
		removeWrittenFiles();
		globalThis.__formatCalls = 0;

		const written = await exportConfiguredDeployments(await readAndResolveConfig(), {environmentName: 'localhost'});

		expect(writtenFiles()).toEqual(fromDeploy);
		expect(written.map((p) => path.relative(tmpDir, p)).sort()).toEqual(Object.keys(fromDeploy).sort());
		expect(globalThis.__formatCalls).toBe(3);
	});

	/**
	 * A chain's settings are where local accounts are declared (`localAccounts`), next to the chain
	 * information an export carries: the secrets must reach neither the exports nor the records.
	 */
	it('writes no secret of the local accounts, in an export or a record', async () => {
		const phrase = 'test test test test test test test test test test test junk';
		const key = '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
		writeConfig(everyKind(), {
			accounts: {deployer: 0},
			chains: {31337: {localAccounts: {mnemonic: phrase}}, 11155111: {localAccounts: [`0x${key}`]}},
			environments: {
				localhost: {chain: 31337, overrides: {localAccounts: {mnemonic: phrase}}},
				sepolia: {chain: 11155111, overrides: {localAccounts: [`0x${key}`]}},
			},
		});
		writeDeployScript();
		recordOtherEnvironment();

		await deployLocalhost();

		const records = fs.readdirSync(path.join(deploymentsDir, 'localhost'));
		expect(records).toContain('Token.json');
		const contents = [
			...Object.values(writtenFiles()),
			...records.map((name) => fs.readFileSync(path.join(deploymentsDir, 'localhost', name), 'utf-8')),
		].join('\n');
		expect(contents).toContain(TOKEN_ADDRESS);
		expect(contents).not.toContain('test test');
		expect(contents).not.toContain(key);
		expect(contents).not.toContain('localAccounts');
	});

	/**
	 * The entries cover every environment, so a web build that regenerates them needs no `-e`. The
	 * built-in formats never use the environment.
	 */
	it('needs no environment', async () => {
		writeConfig(
			`[{path: ${at('web/all.ts')}}, {path: ${at('web/schema.txt')}, format: (d) => Object.keys(d).join(',')}]`,
		);
		recordOtherEnvironment();

		await exportConfiguredDeployments(await readAndResolveConfig());

		expect(Object.keys(writtenFiles()).sort()).toEqual([path.join('web', 'all.ts'), path.join('web', 'schema.txt')]);
		expect(fs.readFileSync(path.join(tmpDir, 'web', 'schema.txt'), 'utf-8')).toBe('11155111');
	});

	/**
	 * Without an environment, a `format` gets `context.environment === undefined`, and what it does
	 * about it is its call: here it writes a placeholder, and `-e sepolia` writes sepolia's addresses.
	 */
	it('hands format functions the environment given, or none', async () => {
		writeConfig(
			`[{path: ${at('addresses.env')}, format: (d, {environment}) => environment ? environment.name + ':' + Object.keys(environment.contracts).join(',') : 'none'}]`,
		);
		recordOtherEnvironment();
		const config = await readAndResolveConfig();

		await exportConfiguredDeployments(config);
		expect(fs.readFileSync(path.join(tmpDir, 'addresses.env'), 'utf-8')).toBe('none');

		await exportConfiguredDeployments(config, {environmentName: 'sepolia'});
		expect(fs.readFileSync(path.join(tmpDir, 'addresses.env'), 'utf-8')).toBe('sepolia:Registry');
	});

	/**
	 * The environment is found whichever chain id its records are keyed under: a dev node restarted with
	 * a fresh id (ADR 0020) keys it under that id, named by `devChainName`.
	 */
	it('hands the environment recorded under a fresh dev chain id', async () => {
		writeConfig(
			`[{path: ${at('dev.txt')}, devChainName: 'my-project (dev)', format: (d, {environment}) => environment.chain.id + ' ' + environment.chain.name}]`,
			{environments: {devnet: {chain: 31337}}},
		);
		const devnet = path.join(deploymentsDir, 'devnet');
		fs.mkdirSync(devnet, {recursive: true});
		fs.writeFileSync(
			path.join(devnet, '.chain'),
			JSON.stringify({chainId: '313370000000001', genesisHash: '0x' + '4'.repeat(64)}),
		);
		fs.writeFileSync(path.join(devnet, 'Token.json'), JSON.stringify({abi: [], address: TOKEN_ADDRESS}));

		await exportConfiguredDeployments(await readAndResolveConfig(), {environmentName: 'devnet'});

		expect(fs.readFileSync(path.join(tmpDir, 'dev.txt'), 'utf-8')).toBe('313370000000001 my-project (dev)');
	});

	/**
	 * An environment that holds no deployment is refused, as `rocketh-export -e` refuses it everywhere,
	 * before any `format` is called and with nothing written: a typo in `-e` would otherwise hand every
	 * format `undefined` and ship a file for no network.
	 */
	it('refuses an environment holding no deployment, before calling any format, writing nothing', async () => {
		writeConfig(
			`[{path: ${at('web/all.ts')}}, {path: ${at('current.txt')}, format: () => { globalThis.__formatCalls++; return 'x'; }}]`,
		);
		recordOtherEnvironment();

		const error = await exportConfiguredDeployments(await readAndResolveConfig(), {environmentName: 'mainnet'}).catch(
			(err: unknown) => err,
		);

		expect(error).toBeInstanceOf(NoDeploymentsError);
		expect((error as Error).message).toContain(`no deployments to export for environment 'mainnet'`);
		expect(globalThis.__formatCalls).toBe(0);
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * Nothing to export at all is a FAILURE here, not the deploy step's skip: there is no run whose
	 * outcome a skip protects, and a build that "succeeded" without its contracts file is the silence
	 * `rocketh-export` refuses everywhere else.
	 */
	it('fails when no environment holds a deployment, writing nothing', async () => {
		writeConfig(`[{path: ${at('web/all.ts')}}]`);

		const error = await exportConfiguredDeployments(await readAndResolveConfig()).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(ConfiguredExportError);
		const [failure] = (error as ConfiguredExportError).failures;
		expect(failure.index).toBe(0);
		expect(failure.error).toBeInstanceOf(NoDeploymentsError);
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * A `format` that throws, or returns no string, fails its entry; every entry is still rendered, so
	 * one message names them all, and nothing is written. The previous file stays as it was.
	 */
	it('names every failed entry, format functions included, and leaves every previous file untouched', async () => {
		writeConfig(
			`[{path: ${at('web/a.txt')}, format: () => { throw new Error('schema mismatch'); }}, {path: ${at('web/b.txt')}, format: () => 42}, {path: ${at('web/all.ts')}}]`,
		);
		recordOtherEnvironment();
		fs.mkdirSync(path.join(tmpDir, 'web'));
		fs.writeFileSync(path.join(tmpDir, 'web', 'all.ts'), '// previous\n');

		const error = await exportConfiguredDeployments(await readAndResolveConfig()).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(ConfiguredExportError);
		expect((error as ConfiguredExportError).failures.map((failure) => [failure.index, failure.formatted])).toEqual([
			[0, true],
			[1, true],
		]);
		const message = (error as Error).message;
		expect(message).toContain('nothing was written');
		expect(message).toContain(
			`configured export[0], export of every environment to ${path.join(tmpDir, 'web', 'a.txt')} (format function)`,
		);
		expect(message).toContain('the format function threw: schema mismatch');
		expect(message).toContain('the format function returned number, not a string');
		expect(writtenFiles()).toEqual({[path.join('web', 'all.ts')]: '// previous\n'});
	});

	/**
	 * `verify` asks the chain ONCE, before any entry is rendered or ANYTHING written: without an
	 * environment, every environment the files hold, each against its own chain. A chain that disagrees
	 * leaves every file as it was, and no `format` is called.
	 */
	it('verifies every environment once, before rendering any entry', async () => {
		writeConfig(
			`[{path: ${at('all.json')}}, {path: ${at('schema.txt')}, format: (d) => { globalThis.__formatCalls++; return 'x'; }}]`,
			{chains: {11155111: {rpcUrl: 'https://sepolia.example'}}},
		);
		recordOtherEnvironment();
		const asked: string[] = [];
		const connectProvider = (endpoint: string) => {
			asked.push(endpoint);
			return {
				request: async ({method}: {method: string}) => {
					if (method === 'eth_chainId') return '0xaa36a7';
					if (method === 'eth_getCode') return '0x';
					throw new Error(`unexpected ${method}`);
				},
			} as unknown as EIP1193CoreProvider;
		};

		const error = await exportConfiguredDeployments(await readAndResolveConfig(), {
			verify: true,
			connectProvider,
		}).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(OnChainVerificationError);
		expect((error as Error).message).toContain('Registry');
		expect(asked).toEqual(['https://sepolia.example']);
		expect(globalThis.__formatCalls).toBe(0);
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * With an environment, `verify` checks THAT environment only: the export is about it, and the other
	 * environments' nodes (here a local node that was reset, with no code) need not be reachable.
	 */
	it('verifies only the environment given', async () => {
		writeConfig(`[{path: ${at('all.json')}}]`, {
			chains: {11155111: {rpcUrl: 'https://sepolia.example'}, 31337: {rpcUrl: 'http://dev.example'}},
		});
		recordOtherEnvironment();
		const local = path.join(deploymentsDir, 'localhost');
		fs.mkdirSync(local, {recursive: true});
		fs.writeFileSync(
			path.join(local, '.chain'),
			JSON.stringify({chainId: '31337', genesisHash: '0x' + '3'.repeat(64)}),
		);
		fs.writeFileSync(path.join(local, 'Token.json'), JSON.stringify({abi: [], address: TOKEN_ADDRESS}));
		const asked: string[] = [];
		const connectProvider = (endpoint: string) => {
			asked.push(endpoint);
			const sepolia = endpoint === 'https://sepolia.example';
			return {
				request: async ({method}: {method: string}) => {
					if (method === 'eth_chainId') return sepolia ? '0xaa36a7' : '0x7a69';
					// sepolia has code; the local node was reset and has none
					return sepolia ? '0x6001' : '0x';
				},
			} as unknown as EIP1193CoreProvider;
		};
		const config = await readAndResolveConfig();

		await exportConfiguredDeployments(config, {environmentName: 'sepolia', verify: true, connectProvider});
		expect(asked).toEqual(['https://sepolia.example']);
		expect(Object.keys(writtenFiles())).toEqual(['all.json']);

		// without an environment, every one is checked, and the reset local node fails the export
		fs.rmSync(path.join(tmpDir, 'all.json'));
		const error = await exportConfiguredDeployments(config, {verify: true, connectProvider}).catch(
			(err: unknown) => err,
		);
		expect(error).toBeInstanceOf(OnChainVerificationError);
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * A `format` that returns `undefined` writes nothing for that call: a file of one environment leaves
	 * its previous content when no environment is given, while the other entries are written.
	 */
	it('leaves an entry whose format returns undefined untouched, writing the others', async () => {
		writeConfig(
			`[{path: ${at('web/all.json')}}, {path: ${at('scripts/current.txt')}, format: (d, {environment}) => environment ? environment.name : undefined}]`,
		);
		recordOtherEnvironment();
		fs.mkdirSync(path.join(tmpDir, 'scripts'));
		fs.writeFileSync(path.join(tmpDir, 'scripts', 'current.txt'), 'sepolia (previous)');
		const config = await readAndResolveConfig();

		const written = await exportConfiguredDeployments(config);
		expect(written).toEqual([path.join(tmpDir, 'web', 'all.json')]);
		expect(fs.readFileSync(path.join(tmpDir, 'scripts', 'current.txt'), 'utf-8')).toBe('sepolia (previous)');

		await exportConfiguredDeployments(config, {environmentName: 'sepolia'});
		expect(fs.readFileSync(path.join(tmpDir, 'scripts', 'current.txt'), 'utf-8')).toBe('sepolia');
	});

	/** With code at every address, `verify` passes and the files are the same as without it. */
	it('writes the same files with a passing verify', async () => {
		writeConfig(`[{path: ${at('all.json')}}, {path: ${at('schema.txt')}, format: (d) => JSON.stringify(d)}]`, {
			chains: {11155111: {rpcUrl: 'https://sepolia.example'}},
		});
		recordOtherEnvironment();
		const config = await readAndResolveConfig();
		await exportConfiguredDeployments(config);
		const unverified = writtenFiles();
		removeWrittenFiles();

		await exportConfiguredDeployments(config, {
			verify: true,
			connectProvider: () =>
				({
					request: async ({method}: {method: string}) => (method === 'eth_chainId' ? '0xaa36a7' : '0x6001'),
				}) as unknown as EIP1193CoreProvider,
		});

		expect(writtenFiles()).toEqual(unverified);
	});

	/** A config with no `export` entry has nothing to write: refused, saying so. */
	it('refuses a config with no export entry', async () => {
		writeConfig(`undefined`);
		recordOtherEnvironment();

		const error = await exportConfiguredDeployments(await readAndResolveConfig(), {environmentName: 'sepolia'}).catch(
			(err: unknown) => err,
		);
		expect(error).toBeInstanceOf(NoOutputPathError);
		expect((error as Error).message).toContain('no export declared in the config');
	});
});
