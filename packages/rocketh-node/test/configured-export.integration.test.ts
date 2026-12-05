/**
 * The exports declared in config, written WITHOUT deploying: `exportConfiguredDeployments` (what
 * `rocketh-export` runs when given no output flag, and `@rocketh/export`'s `runConfigured`).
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
 * 1. BYTE IDENTITY: for the same records and entries, the files are exactly the ones the end of a
 *    deploy run writes, every built-in form and `format` functions (sync and async) included;
 * 2. `all: false` entries need the environment, refused before any record is read or any `format`
 *    called; all-environment entries do not;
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

/** A config with one entry of every kind: each built-in form, both scopes, sync and async `format`. */
const everyKind = () => `[
	{path: [${at('web/all.ts')}, ${at('web/all.js')}, ${at('web/all.json')}]},
	{path: ${at('web/all-bytecode.json')}, bytecode: true, devChainName: 'my-project (dev)'},
	{path: [${at('scripts/current.ts')}, ${at('scripts/current.js')}], all: false, namedExports: true},
	{path: ${at('scripts/current.json')}, all: false},
	{path: ${at('web/schema.txt')}, format: (byChain) => { globalThis.__formatCalls++; return Object.keys(byChain).join(',') + '\\n'; }},
	{path: ${at('scripts/addresses.env')}, all: false, format: async (data) => { globalThis.__formatCalls++; return Object.entries(data.contracts).map(([n, c]) => n + '=' + c.address + '\\n').join(''); }},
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
				'scripts/current.js',
				'scripts/current.json',
				'scripts/current.ts',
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
		expect(globalThis.__formatCalls).toBe(2);
	});

	/**
	 * Entries that export every environment do not depend on one, so a web build that regenerates the
	 * all-environment file needs no `-e`.
	 */
	it('needs no environment when every entry exports every environment', async () => {
		writeConfig(
			`[{path: ${at('web/all.ts')}}, {path: ${at('web/schema.txt')}, format: (d) => Object.keys(d).join(',')}]`,
		);
		recordOtherEnvironment();

		await exportConfiguredDeployments(await readAndResolveConfig());

		expect(Object.keys(writtenFiles()).sort()).toEqual([path.join('web', 'all.ts'), path.join('web', 'schema.txt')]);
		expect(fs.readFileSync(path.join(tmpDir, 'web', 'schema.txt'), 'utf-8')).toBe('11155111');
	});

	/**
	 * An entry with `all: false` follows an environment: without one it is REFUSED, naming the entry,
	 * before any record is read or any `format` called, and NOTHING is written (the all-environment
	 * entry included). A silent skip would leave a stale file behind a green build.
	 */
	it('refuses an all: false entry without an environment, before calling any format, writing nothing', async () => {
		writeConfig(
			`[{path: ${at('web/all.ts')}}, {path: ${at('web/all.txt')}, format: (d) => { globalThis.__formatCalls++; return 'x'; }}, {path: ${at('current.ts')}, all: false}]`,
		);
		recordOtherEnvironment();

		const error = await exportConfiguredDeployments(await readAndResolveConfig()).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(ConfiguredExportError);
		const failures = (error as ConfiguredExportError).failures;
		expect(failures.map((failure) => failure.index)).toEqual([2]);
		expect((error as Error).message).toContain(`configured export[2], export to ${path.join(tmpDir, 'current.ts')}`);
		expect((error as Error).message).toContain('rocketh-export -e <environment>');
		expect(globalThis.__formatCalls).toBe(0);
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * Nothing to export is a FAILURE here, not the deploy step's skip: there is no run whose outcome a
	 * skip protects, and a build that "succeeded" without its contracts file is the silence
	 * `rocketh-export` refuses everywhere else. The other entries are not written either.
	 */
	it('fails on an environment holding no deployment, writing no entry', async () => {
		writeConfig(`[{path: ${at('web/all.ts')}}, {path: ${at('current.ts')}, all: false}]`);
		recordOtherEnvironment();

		const error = await exportConfiguredDeployments(await readAndResolveConfig(), {environmentName: 'mainnet'}).catch(
			(err: unknown) => err,
		);

		expect(error).toBeInstanceOf(ConfiguredExportError);
		const [failure] = (error as ConfiguredExportError).failures;
		expect(failure.index).toBe(1);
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
	 * `verify` asks the chain about each entry before ANYTHING is written: a chain that disagrees for
	 * one entry leaves every file as it was.
	 */
	it('verifies every entry against the chain before writing any', async () => {
		writeConfig(`[{path: ${at('all.json')}}, {path: ${at('schema.txt')}, format: (d) => 'x'}]`, {
			chains: {11155111: {rpcUrl: 'https://sepolia.example'}},
		});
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

		expect(error).toBeInstanceOf(ConfiguredExportError);
		const failures = (error as ConfiguredExportError).failures;
		expect(failures.map((failure) => failure.index)).toEqual([0, 1]);
		for (const failure of failures) {
			expect(failure.error).toBeInstanceOf(OnChainVerificationError);
		}
		expect(asked).toEqual(['https://sepolia.example', 'https://sepolia.example']);
		expect(writtenFiles()).toEqual({});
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

	/**
	 * The check is per ENTRY: one entry failing its verify keeps the others, which passed, from being
	 * written too. Here the all-environment entry covers a chain whose node has no code at the address,
	 * while the `all: false` entry's chain is fine.
	 */
	it('writes no entry when only one fails its verify', async () => {
		writeConfig(`[{path: ${at('current.json')}, all: false}, {path: ${at('all.json')}}]`, {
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
			return {
				request: async ({method}: {method: string}) => {
					const sepolia = endpoint === 'https://sepolia.example';
					if (method === 'eth_chainId') return sepolia ? '0xaa36a7' : '0x7a69';
					// sepolia has code; the local node was reset and has none
					return sepolia ? '0x6001' : '0x';
				},
			} as unknown as EIP1193CoreProvider;
		};

		const error = await exportConfiguredDeployments(await readAndResolveConfig(), {
			environmentName: 'sepolia',
			verify: true,
			connectProvider,
		}).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(ConfiguredExportError);
		const failures = (error as ConfiguredExportError).failures;
		expect(failures.map((failure) => failure.index)).toEqual([1]);
		expect(failures[0].error).toBeInstanceOf(OnChainVerificationError);
		// the `all: false` entry was checked, passed, and was not written either
		expect(asked).toContain('https://sepolia.example');
		expect(writtenFiles()).toEqual({});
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
