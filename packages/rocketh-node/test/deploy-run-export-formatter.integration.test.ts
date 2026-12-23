/**
 * A `format` function on a config export: a project with its own frontend schema gives rocketh the
 * code for that schema, and never reads `deployments/` itself.
 *
 * ```ts
 * import type {UserConfig, ExportedDeploymentsByChain} from 'rocketh/types';
 *
 * export const config = {
 * 	accounts: {deployer: {default: 0}},
 * 	export: [
 * 		{
 * 			path: 'web/src/contracts.json',
 * 			format: (deployments) => JSON.stringify(mySchema(deployments), null, 2),
 * 		},
 * 	],
 * } as const satisfies UserConfig;
 * ```
 *
 * What it pins:
 *
 * 1. the DATA: the keyed all-environment object (`{[chainId]: {[environmentName]: entry}}`), deep-equal
 *    to what the built-in formats serialize for the same records, `bytecode` / `devChainName` applied,
 *    and, as `context.environment`, the run's own entry (`chain`, `name`, `contracts`) of that object,
 *    so one environment's file is a format function;
 * 2. the OUTPUT: the returned string, written verbatim to every path, whatever the extension; a
 *    returned promise is awaited;
 * 3. the FAILURES: a `format` that throws, rejects or returns no string is an export failure of the
 *    step (`RunExportError`, after every export was attempted), naming the entry and its path, the
 *    previous file untouched;
 * 4. the REFUSALS at config load: the removed `namedExports` (with `format` too), a `format` that is
 *    not a function;
 * 5. flags still ADD to a `format` entry, and the usual SKIPS apply (the formatter is not even called).
 *
 * The config is a `rocketh.js` (so it can hold functions) in a per-test temp directory the test
 * `chdir`s into (how `readConfig` finds it); every file is written inside that directory. A formatter
 * hands what it received to the test through `globalThis.__formatted` (the data) and
 * `globalThis.__contexts` (the context).
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {loadAndExecuteDeploymentsFromFiles, readAndResolveConfig} from '../src/executor/index.js';
import {
	collectAllDeployments,
	collectDeployments,
	exportAllDeployments,
	exportDeployments,
	InvalidConfiguredExportError,
	RunExportError,
	type ExportFormatterContext,
	type ExportedDeploymentsByChain,
	type NodeExecutionParams,
} from '../src/index.js';

const NODE_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as `0x${string}`;
const TOKEN_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`;
const OTHER_ADDRESS = '0x00000000000000000000000000000000000000aa' as `0x${string}`;
/** A fresh id of the local dev range (ADR 0020), as a dev node restarted with a new id reports. */
const FRESH_DEV_ID = 313370000000001;

declare global {
	// eslint-disable-next-line no-var
	var __formatted: unknown[] | undefined;
	// eslint-disable-next-line no-var
	var __contexts: ExportFormatterContext[] | undefined;
}

let tmpDir: string;
let originalCwd: string;
let scriptDir: string;
let deploymentsDir: string;
let warnings: string[];

beforeEach(() => {
	tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-export-formatter-')));
	originalCwd = process.cwd();
	scriptDir = path.join(tmpDir, 'deploy');
	deploymentsDir = path.join(tmpDir, 'deployments');
	fs.mkdirSync(scriptDir, {recursive: true});
	warnings = [];
	globalThis.__formatted = [];
	globalThis.__contexts = [];
	vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
		warnings.push(args.map(String).join(' '));
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, {recursive: true, force: true});
	delete globalThis.__formatted;
	delete globalThis.__contexts;
});

/**
 * Write `rocketh.js` whose `export` list is the given JavaScript SOURCE (so entries can hold
 * functions), and move into its folder (where `readConfig` looks).
 */
function writeConfig(exportSource: string, rest: Record<string, unknown> = {}) {
	fs.writeFileSync(
		path.join(tmpDir, 'rocketh.js'),
		`const rest = ${JSON.stringify({...rest, deployments: deploymentsDir})};\n` +
			`export const config = {...rest, export: ${exportSource}};\n`,
	);
	process.chdir(tmpDir);
}

/** A formatter (as source) that hands its data to the test, then returns `returns` (a JS expression). */
function recordingFormat(returns: string, options: {async?: boolean} = {}): string {
	return `${options.async ? 'async ' : ''}(data, context) => { globalThis.__formatted.push(data); globalThis.__contexts.push(context); return ${returns}; }`;
}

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
				// Core refuses a fork run whose node does not confirm it is a fork (ADR 0029).
				case 'hardhat_metadata':
					return {forkedNetwork: {}};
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

/** A deploy script recording one deployment (`Token`), then optionally failing. */
function writeDeployScript(options?: {thenThrow?: boolean}) {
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
	${options?.thenThrow ? `throw new Error('the deployment failed halfway');` : ''}
}`,
	);
}

/** A deploy script that deploys nothing. */
function writeIdempotentScript() {
	fs.writeFileSync(path.join(scriptDir, '001_nothing.js'), `export default async function () {}`);
}

/** An environment this run does not touch, recorded earlier: `sepolia`, chain 11155111, holding `Registry`. */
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

const BASE_ARGV = ['--skip-prompts', '--skip-gas-report'];

function cliParams(argv: string[]): NodeExecutionParams {
	return {
		...toExecutionParams(optionsFor([...BASE_ARGV, '-s', scriptDir, ...argv])),
		provider: mockProvider(),
	};
}

/** `rocketh -e localhost <argv>`: a run against a node that SAVES its deployments. */
function runCLI(argv: string[] = []) {
	return loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'localhost', ...argv]));
}

/** What the built-in `.json` format writes for the same records, parsed. */
async function builtInJson(
	options: {all?: boolean; includeBytecode?: boolean; devChainName?: string} = {},
): Promise<unknown> {
	return JSON.parse(await builtInJsonText(options));
}

/** The bytes the built-in `.json` format writes for the same records. */
async function builtInJsonText(
	options: {all?: boolean; includeBytecode?: boolean; devChainName?: string} = {},
): Promise<string> {
	const config = await readAndResolveConfig();
	const out = path.join(tmpDir, `expected-${Math.random().toString(36).slice(2)}.json`);
	const {all, ...rest} = options;
	if (all) {
		await exportAllDeployments(config, {out: [out], ...rest});
	} else {
		await exportDeployments(config, 'localhost', {out: [out], ...rest});
	}
	const text = fs.readFileSync(out, 'utf-8');
	fs.rmSync(out);
	return text;
}

/** The data a formatter received, in call order. */
function formatted(): unknown[] {
	return globalThis.__formatted ?? [];
}

/** The context a formatter received, in call order. */
function contexts(): ExportFormatterContext[] {
	return globalThis.__contexts ?? [];
}

const PREVIOUS = '// the previous export\n';

// ---------------------------------------------------------------------------------------------
// 1. what a formatter receives, and what is written
// ---------------------------------------------------------------------------------------------

describe('a configured export with a format function', () => {
	/**
	 * THE DEFAULT: the formatter receives every environment, keyed by chain id then environment name
	 * (ADR 0024), exactly the object the built-in formats serialize, and the string it returns is the
	 * file, byte for byte, at every path, whatever the extension.
	 */
	it('receives the keyed all-environment object, and its string is written verbatim to each path', async () => {
		const paths = [path.join(tmpDir, 'web/contracts.txt'), path.join(tmpDir, 'web/contracts.ts')];
		writeConfig(
			`[{path: ${JSON.stringify(paths)}, format: ${recordingFormat(`'// my schema\\n' + Object.keys(data).join(',')`)}}]`,
		);
		writeDeployScript();
		recordOtherEnvironment();

		await runCLI();

		expect(formatted()).toHaveLength(1);
		const data = formatted()[0] as ExportedDeploymentsByChain;
		expect(data['31337'].localhost.contracts.Token.address).toBe(TOKEN_ADDRESS);
		expect(data['11155111'].sepolia.contracts.Registry.address).toBe(OTHER_ADDRESS);
		// the data the built-in formats write, deep-equal
		expect(data).toEqual(await collectAllDeployments(await readAndResolveConfig()));
		expect(JSON.parse(JSON.stringify(data))).toEqual(await builtInJson({all: true}));
		for (const p of paths) {
			expect(fs.readFileSync(p, 'utf-8')).toBe('// my schema\n31337,11155111');
		}
		// no `.d.ts` beside a `.ts` path: only the built-in `.js` format writes one, and nothing else
		expect(fs.readdirSync(path.join(tmpDir, 'web')).sort()).toEqual(['contracts.ts', 'contracts.txt']);
		expect(warnings).toEqual([]);
	});

	/**
	 * ONE ENVIRONMENT'S FILE: the formatter also receives the environment the export is written for, the
	 * run's own (`context.environment`): its entry of the keyed object, the same object. Writing it as
	 * JSON gives, byte for byte, what `rocketh-export -e localhost --json` writes.
	 */
	it('hands the run`s environment as context.environment, so one environment`s file is a format function', async () => {
		const target = path.join(tmpDir, 'localhost.json');
		writeConfig(
			`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`JSON.stringify(context.environment, null, 2)`)}}]`,
		);
		writeDeployScript();
		recordOtherEnvironment();

		await runCLI();

		const data = formatted()[0] as ExportedDeploymentsByChain;
		const {environment} = contexts()[0];
		expect(environment).toBe(data['31337'].localhost);
		expect(environment?.name).toBe('localhost');
		expect(environment).toEqual(await collectDeployments(await readAndResolveConfig(), 'localhost'));
		expect(fs.readFileSync(target, 'utf-8')).toBe(await builtInJsonText());
	});

	/**
	 * Named exports, one per deployment, are a format function too: the deployments' names collide
	 * across environments, so they come from the one environment the export is written for.
	 */
	it('writes named exports of the run`s environment from a format function', async () => {
		const target = path.join(tmpDir, 'current.ts');
		writeConfig(
			`[{path: ${JSON.stringify(target)}, format: (deployments, {environment}) => Object.entries(environment.contracts).map(([name, c]) => 'export const ' + name + ' = ' + JSON.stringify(c) + ' as const;\\n').join('')}]`,
		);
		writeDeployScript();

		await runCLI();

		expect(fs.readFileSync(target, 'utf-8')).toMatch(/^export const Token = \{"abi":.*\} as const;\n$/);
	});

	/**
	 * Returning `undefined` writes nothing for this run: the previous file stays, silently (the
	 * function's own choice, not a failure), and the other exports are written.
	 */
	it('writes nothing for a format that returns undefined, leaving the previous file', async () => {
		const target = path.join(tmpDir, 'contracts.txt');
		const other = path.join(tmpDir, 'other.json');
		fs.writeFileSync(target, PREVIOUS);
		writeConfig(
			`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`undefined`)}}, {path: ${JSON.stringify(other)}}]`,
		);
		writeDeployScript();

		await runCLI();

		expect(formatted()).toHaveLength(1);
		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(fs.existsSync(other)).toBe(true);
		expect(warnings).toEqual([]);
	});

	/**
	 * A run whose environment holds no deployment still writes the entry when another environment holds
	 * one; `context.environment` is then `undefined`, and what the formatter does about it is its call.
	 */
	it('hands no environment when the run`s holds no deployment', async () => {
		const target = path.join(tmpDir, 'contracts.txt');
		writeConfig(
			`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`context.environment === undefined ? 'none' : 'some'`)}}]`,
		);
		writeIdempotentScript();
		recordOtherEnvironment();

		await runCLI();

		expect(contexts()).toEqual([{environment: undefined}]);
		expect(fs.readFileSync(target, 'utf-8')).toBe('none');
	});

	/** `bytecode` and `devChainName` shape the data as they shape a built-in format's. */
	it('applies bytecode and devChainName to the data, as for a built-in format', async () => {
		const target = path.join(tmpDir, 'contracts.out');
		writeConfig(
			`[{path: ${JSON.stringify(target)}, bytecode: true, devChainName: 'my-project (dev)', format: ${recordingFormat(`'ok'`)}}]`,
			{environments: {devnet: {chain: 31337}}},
		);
		writeDeployScript();
		const devnet = path.join(deploymentsDir, 'devnet');
		fs.mkdirSync(devnet, {recursive: true});
		fs.writeFileSync(
			path.join(devnet, '.chain'),
			JSON.stringify({chainId: String(FRESH_DEV_ID), genesisHash: '0x' + '4'.repeat(64)}),
		);
		fs.writeFileSync(path.join(devnet, 'Token.json'), JSON.stringify({abi: [], address: OTHER_ADDRESS}));

		await runCLI();

		const data = formatted()[0] as ExportedDeploymentsByChain;
		expect(data['31337'].localhost.contracts.Token.bytecode).toBe('0x6001');
		expect(data[String(FRESH_DEV_ID)].devnet.chain.name).toBe('my-project (dev)');
		// the run's environment is found whichever chain id its records are keyed under
		expect(contexts()[0].environment).toBe(data['31337'].localhost);
		expect(JSON.parse(JSON.stringify(data))).toEqual(
			await builtInJson({all: true, includeBytecode: true, devChainName: 'my-project (dev)'}),
		);
	});

	/**
	 * A formatter may be ASYNC (a project pretty-printing its file with prettier 3, whose `format`
	 * returns a promise): the step awaits it and writes the resolved string.
	 */
	it('awaits a format function that returns a promise', async () => {
		const target = path.join(tmpDir, 'contracts.ts');
		writeConfig(
			`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(
				`new Promise((resolve) => setTimeout(() => resolve('resolved later'), 10))`,
				{async: true},
			)}}]`,
		);
		writeDeployScript();

		await runCLI();

		expect(fs.readFileSync(target, 'utf-8')).toBe('resolved later');
	});

	/** A worked example: a project's own schema, built from the data, as the documentation shows it. */
	it('writes a project`s own schema built from the data', async () => {
		const target = path.join(tmpDir, 'web/deployedContracts.ts');
		writeConfig(`[{
			path: ${JSON.stringify(target)},
			format: (deployments) => {
				const byChain = {};
				for (const [chainId, environments] of Object.entries(deployments)) {
					for (const {contracts} of Object.values(environments)) {
						for (const [name, {address, abi}] of Object.entries(contracts)) {
							(byChain[chainId] ??= {})[name] = {address, abi};
						}
					}
				}
				return 'const deployedContracts = ' + JSON.stringify(byChain, null, 2) + ' as const;\\n' +
					'export default deployedContracts;\\n';
			},
		}]`);
		writeDeployScript();
		recordOtherEnvironment();

		await runCLI();

		const written = fs.readFileSync(target, 'utf-8');
		expect(written).toMatch(/^const deployedContracts = /);
		const json = JSON.parse(written.slice('const deployedContracts = '.length, written.indexOf(' as const;')));
		expect(json['31337'].Token.address).toBe(TOKEN_ADDRESS);
		expect(json['11155111'].Registry.address).toBe(OTHER_ADDRESS);
	});
});

// ---------------------------------------------------------------------------------------------
// 2. a formatter that fails: the step's failure rule
// ---------------------------------------------------------------------------------------------

describe('a format function that fails', () => {
	const cases: {name: string; format: string; message: RegExp}[] = [
		{name: 'throws', format: `() => { throw new Error('my schema broke'); }`, message: /threw: my schema broke/},
		{
			name: 'returns a rejected promise',
			format: `async () => { throw new Error('prettier refused'); }`,
			message: /threw: prettier refused/,
		},
		{name: 'returns no string', format: `() => ({not: 'a string'})`, message: /returned object, not a string/},
	];

	for (const {name, format, message} of cases) {
		/**
		 * An export failure like any other in the step: every export is attempted, then the run throws
		 * `RunExportError` naming the entry and its path; the previous file is untouched. The deployment
		 * itself was saved.
		 */
		it(`that ${name} fails the run after every export, naming the entry and path, the previous file untouched`, async () => {
			const target = path.join(tmpDir, 'contracts.ts');
			fs.writeFileSync(target, PREVIOUS);
			const other = path.join(tmpDir, 'other.json');
			const flag = path.join(tmpDir, 'flag.json');
			writeConfig(`[{path: ${JSON.stringify(target)}, format: ${format}}, {path: ${JSON.stringify(other)}}]`);
			writeDeployScript();

			const error = (await runCLI(['--export', flag]).catch((err: unknown) => err)) as RunExportError;

			expect(error).toBeInstanceOf(RunExportError);
			expect(error.failures.map((failure) => failure.configIndex)).toEqual([0]);
			expect(error.failures[0].formatted).toBe(true);
			expect(error.message).toContain(`configured export[0], export of every environment to ${target}`);
			expect(error.message).toMatch(message);
			// the fix is the export, not a new deployment: `rocketh-export` with no output flag runs the function
			expect(error.message).toContain('there is no need to deploy again');
			// with the deployments folder the run saved to, as it is not the default one
			expect(error.message).toContain(
				`rocketh-export -d ${deploymentsDir} -e localhost   (writes every configured export`,
			);
			expect(error.message).not.toMatch(/run the deploy again/);
			expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
			// the other exports were still written, and the deployment was saved
			expect(fs.existsSync(other)).toBe(true);
			expect(fs.existsSync(flag)).toBe(true);
			expect(fs.existsSync(path.join(deploymentsDir, 'localhost', 'Token.json'))).toBe(true);
		});
	}
});

// ---------------------------------------------------------------------------------------------
// 3. refused when the config is loaded
// ---------------------------------------------------------------------------------------------

describe('a format entry the step could not write', () => {
	it('refuses the removed namedExports, with format too, when the config is loaded, before any run', async () => {
		writeConfig(`[{path: 'contracts.ts', namedExports: true, format: () => ''}]`);
		writeDeployScript();

		const error = (await runCLI().catch((err: unknown) => err)) as InvalidConfiguredExportError;

		expect(error).toBeInstanceOf(InvalidConfiguredExportError);
		expect(error.index).toBe(0);
		expect(error.message).toContain(`export[0] (path: "contracts.ts")`);
		expect(error.message).toMatch(/'namedExports' was removed/);
		expect(fs.existsSync(deploymentsDir)).toBe(false);
	});

	it('refuses a format that is not a function', async () => {
		writeConfig(`[{path: 'contracts.ts', format: 'json'}]`);

		await expect(readAndResolveConfig()).rejects.toThrow(/'format' must be a function/);
	});

	/** With `format` the extension picks nothing, so any extension is accepted. */
	it('accepts any extension with format', async () => {
		writeConfig(`[{path: ['contracts.mjs', 'contracts'], format: () => ''}]`);

		await expect(readAndResolveConfig()).resolves.toBeDefined();
	});
});

// ---------------------------------------------------------------------------------------------
// 4. flags add, and the usual skips
// ---------------------------------------------------------------------------------------------

describe('with flags, and when skipped', () => {
	it('writes the format entry AND the flags` files', async () => {
		const target = path.join(tmpDir, 'mine.txt');
		const one = path.join(tmpDir, 'one.json');
		const all = path.join(tmpDir, 'all.json');
		writeConfig(`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`'mine'`)}}]`);
		writeDeployScript();

		await runCLI(['--export', one, '--export-all', all]);

		expect(fs.readFileSync(target, 'utf-8')).toBe('mine');
		expect(JSON.parse(fs.readFileSync(all, 'utf-8'))).toEqual(JSON.parse(JSON.stringify(formatted()[0])));
		expect(JSON.parse(fs.readFileSync(one, 'utf-8')).contracts.Token.address).toBe(TOKEN_ADDRESS);
	});

	describe('the formatter is not called, and the previous file is untouched', () => {
		let target: string;
		beforeEach(() => {
			target = path.join(tmpDir, 'contracts.ts');
			fs.writeFileSync(target, PREVIOUS);
		});

		it('after a run that threw', async () => {
			writeConfig(`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`'new'`)}}]`);
			writeDeployScript({thenThrow: true});

			await expect(runCLI()).rejects.toThrow(/the deployment failed halfway/);

			expect(formatted()).toEqual([]);
			expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
			expect(warnings).toEqual([expect.stringMatching(/configured export\[0\].*skipped: the run failed/)]);
		});

		it('on a fork run', async () => {
			writeConfig(`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`'new'`)}}]`);
			writeDeployScript();

			await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'mainnet', '--is-fork']));

			expect(formatted()).toEqual([]);
			expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
			expect(warnings).toEqual([expect.stringMatching(/configured export\[0\].*skipped: this run is a fork/)]);
		});

		it('on an in-memory run (silently, at debug level)', async () => {
			writeConfig(`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`'new'`)}}]`);
			writeDeployScript();

			await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'memory']));

			expect(formatted()).toEqual([]);
			expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
			expect(warnings).toEqual([]);
		});

		it('when there is nothing to write', async () => {
			writeConfig(`[{path: ${JSON.stringify(target)}, format: ${recordingFormat(`'new'`)}}]`);
			writeIdempotentScript();

			await runCLI();

			expect(formatted()).toEqual([]);
			expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
			expect(warnings).toEqual([
				expect.stringMatching(/configured export\[0\].*skipped: no environment holds a deployment/),
			]);
		});
	});
});
