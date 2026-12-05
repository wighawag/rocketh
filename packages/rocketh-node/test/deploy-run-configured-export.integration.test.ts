/**
 * Exports declared in `rocketh/config.ts`: a project declares its frontend's contracts file ONCE,
 *
 * ```ts
 * export const config = {
 * 	accounts: {deployer: {default: 0}},
 * 	export: [{path: 'web/src/contracts.ts'}],
 * } as const satisfies UserConfig;
 * ```
 *
 * and every successful deploy run that saved its deployments regenerates it, under `rocketh` and
 * `hardhat deploy` alike (both reach `loadAndExecuteDeploymentsFromFiles`), with no wrapper and no task
 * override. The entries run in the same END-OF-RUN EXPORT STEP as `--export` / `--export-all`
 * (`runExportStep`), so they share its skip rules and its failure rule.
 *
 * What it pins:
 *
 * 1. the DEFAULT: an entry with no `all` writes EVERY environment (what `rocketh-export --all --out`
 *    writes), because a standing file scoped to the run's environment would be overwritten by the
 *    next deploy to another network; `all: false` writes the run's environment only (what
 *    `rocketh-export -e <env> --out` writes), with `namedExports` what `--named-exports` writes;
 *    `bytecode` and `devChainName` mean what `rocketh-export --bytecode` / `--dev-chain-name` mean;
 * 2. FLAGS ADD: `--export` / `--export-all` on the same run write their files too;
 * 3. the REFUSALS, when the config is LOADED, before any run: an unknown extension, `namedExports`
 *    with a `.json` path, `namedExports` without `all: false`, each naming the entry;
 * 4. the SKIPS, exactly `--export`'s, with the previous file left untouched: a run that threw, a
 *    fork, nothing to write (a notice); a run that does not save (in-memory, `saveDeployments: false`,
 *    as `@rocketh/forge` runs every fixture) is logged at DEBUG only, so it prints nothing.
 *
 * The config is a `rocketh.js` in a per-test temp directory the test `chdir`s into (how `readConfig`
 * finds it); every file is written inside that directory.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import type {ExportUserConfig} from '@rocketh/core/types';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {loadAndExecuteDeploymentsFromFiles, readAndResolveConfig} from '../src/executor/index.js';
import {
	exportAllDeployments,
	exportDeployments,
	InvalidConfiguredExportError,
	parseExportOption,
	RunExportError,
	type NodeExecutionParams,
} from '../src/index.js';

const NODE_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as `0x${string}`;
const TOKEN_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`;
const OTHER_ADDRESS = '0x00000000000000000000000000000000000000aa' as `0x${string}`;
/** A fresh id of the local dev range (ADR 0020), as a dev node restarted with a new id reports. */
const FRESH_DEV_ID = 313370000000001;

let tmpDir: string;
let originalCwd: string;
let scriptDir: string;
let deploymentsDir: string;
let warnings: string[];

beforeEach(() => {
	tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-configured-export-')));
	originalCwd = process.cwd();
	scriptDir = path.join(tmpDir, 'deploy');
	deploymentsDir = path.join(tmpDir, 'deployments');
	fs.mkdirSync(scriptDir, {recursive: true});
	warnings = [];
	vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
		warnings.push(args.map(String).join(' '));
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, {recursive: true, force: true});
});

/** Write `rocketh.js` declaring these exports, and move into its folder (where `readConfig` looks). */
function writeConfig(exports: readonly ExportUserConfig[], rest: Record<string, unknown> = {}) {
	fs.writeFileSync(
		path.join(tmpDir, 'rocketh.js'),
		`export const config = ${JSON.stringify({...rest, export: exports, deployments: deploymentsDir})};`,
	);
	process.chdir(tmpDir);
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

/** The file `rocketh-export` writes for the same records, to compare against byte for byte. */
async function rockethExport(
	out: string,
	options: {all?: boolean; namedExports?: boolean; includeBytecode?: boolean; devChainName?: string} = {},
): Promise<string> {
	const config = await readAndResolveConfig();
	const {all, ...rest} = options;
	if (all) {
		await exportAllDeployments(config, {out: [out], ...rest});
	} else {
		await exportDeployments(config, 'localhost', {out: [out], ...rest});
	}
	return fs.readFileSync(out, 'utf-8');
}

const PREVIOUS = '// the previous export\n';

// ---------------------------------------------------------------------------------------------
// 1. what a configured export writes
// ---------------------------------------------------------------------------------------------

describe('a configured export, after a successful run that saved its deployments', () => {
	/**
	 * THE DEFAULT: `{path}` alone writes EVERY environment, keyed by chain id then environment name,
	 * byte for byte what `rocketh-export --all --out` writes, environments the run did not touch
	 * included. A frontend file scoped to one environment would follow whichever network was deployed
	 * to last.
	 */
	it('writes every environment by default, as rocketh-export --all --out does', async () => {
		const target = path.join(tmpDir, 'web/contracts.json');
		writeConfig([{path: target}]);
		writeDeployScript();
		recordOtherEnvironment();

		await runCLI();

		const written = fs.readFileSync(target, 'utf-8');
		expect(written).toBe(await rockethExport(path.join(tmpDir, 'expected.json'), {all: true}));
		const all = JSON.parse(written);
		expect(all['31337'].localhost.contracts.Token.address).toBe(TOKEN_ADDRESS);
		expect(all['11155111'].sepolia.contracts.Registry.address).toBe(OTHER_ADDRESS);
		expect(warnings).toEqual([]);
	});

	/**
	 * `hardhat deploy` reads the same `rocketh/config.ts` and calls the same
	 * `loadAndExecuteDeploymentsFromFiles`, so the parameters its task builds (here with no export flag)
	 * write the same file.
	 */
	it('writes the same file from the parameters hardhat deploy builds', async () => {
		const target = path.join(tmpDir, 'contracts.ts');
		writeConfig([{path: target}]);
		writeDeployScript();

		await runCLI();
		const fromRocketh = fs.readFileSync(target, 'utf-8');
		fs.rmSync(target);
		await loadAndExecuteDeploymentsFromFiles({
			provider: mockProvider(),
			environment: 'localhost',
			saveDeployments: true,
			askBeforeProceeding: false,
			reportGasUse: false,
			config: {scripts: scriptDir},
			export: parseExportOption({}),
		});

		expect(fs.readFileSync(target, 'utf-8')).toBe(fromRocketh);
	});

	/** Every path of an entry gets the format its extension picks, as with `--out`. */
	it('writes each path of an entry in the format its extension picks', async () => {
		const paths = ['all.ts', 'all.js', 'all.json'].map((p) => path.join(tmpDir, p));
		writeConfig([{path: paths}]);
		writeDeployScript();

		await runCLI();

		for (const [i, p] of paths.entries()) {
			const ext = path.extname(p);
			expect(fs.readFileSync(p, 'utf-8')).toBe(
				await rockethExport(path.join(tmpDir, `expected-${i}${ext}`), {all: true}),
			);
		}
		expect(fs.existsSync(path.join(tmpDir, 'all.d.ts'))).toBe(true);
	});

	/** `all: false`: the run's own environment, as `rocketh-export -e localhost --out`. */
	it('writes the run`s environment only with all: false, as rocketh-export -e <env> --out does', async () => {
		const target = path.join(tmpDir, 'localhost.ts');
		writeConfig([{path: target, all: false}]);
		writeDeployScript();
		recordOtherEnvironment();

		await runCLI();

		expect(fs.readFileSync(target, 'utf-8')).toBe(await rockethExport(path.join(tmpDir, 'expected.ts')));
		expect(fs.readFileSync(target, 'utf-8')).not.toContain(OTHER_ADDRESS);
	});

	/** `all: false, namedExports: true`: one named export per deployment, as `--named-exports`. */
	it('writes named exports with all: false and namedExports, as --named-exports does', async () => {
		const target = path.join(tmpDir, 'localhost.ts');
		writeConfig([{path: target, all: false, namedExports: true}]);
		writeDeployScript();

		await runCLI();

		const written = fs.readFileSync(target, 'utf-8');
		expect(written).toBe(await rockethExport(path.join(tmpDir, 'expected.ts'), {namedExports: true}));
		expect(written).toContain('export const Token');
	});

	/** `bytecode: true` is `rocketh-export --bytecode`: the deployments' bytecode is in the file. */
	it('includes the bytecode with bytecode: true, as rocketh-export --bytecode does', async () => {
		const withBytecode = path.join(tmpDir, 'with.json');
		const without = path.join(tmpDir, 'without.json');
		writeConfig([{path: withBytecode, bytecode: true}, {path: without}]);
		writeDeployScript();

		await runCLI();

		expect(fs.readFileSync(withBytecode, 'utf-8')).toBe(
			await rockethExport(path.join(tmpDir, 'expected.json'), {all: true, includeBytecode: true}),
		);
		expect(JSON.parse(fs.readFileSync(withBytecode, 'utf-8'))['31337'].localhost.contracts.Token.bytecode).toBe(
			'0x6001',
		);
		expect(JSON.parse(fs.readFileSync(without, 'utf-8'))['31337'].localhost.contracts.Token.bytecode).toBeUndefined();
	});

	/**
	 * `devChainName` is `rocketh-export --dev-chain-name`: the name a dev folder recorded with a fresh
	 * id of the local dev range (ADR 0020) is exported under. Here `devnet`, a dev node restarted with
	 * a fresh id, recorded earlier.
	 */
	it('names a dev chain with devChainName, as rocketh-export --dev-chain-name does', async () => {
		const target = path.join(tmpDir, 'contracts.json');
		writeConfig([{path: target, devChainName: 'my-project (dev)'}], {environments: {devnet: {chain: 31337}}});
		writeDeployScript();
		const devnet = path.join(deploymentsDir, 'devnet');
		fs.mkdirSync(devnet, {recursive: true});
		fs.writeFileSync(
			path.join(devnet, '.chain'),
			JSON.stringify({chainId: String(FRESH_DEV_ID), genesisHash: '0x' + '4'.repeat(64)}),
		);
		fs.writeFileSync(path.join(devnet, 'Token.json'), JSON.stringify({abi: [], address: OTHER_ADDRESS}));

		await runCLI();

		expect(fs.readFileSync(target, 'utf-8')).toBe(
			await rockethExport(path.join(tmpDir, 'expected.json'), {all: true, devChainName: 'my-project (dev)'}),
		);
		expect(JSON.parse(fs.readFileSync(target, 'utf-8'))[String(FRESH_DEV_ID)].devnet.chain.name).toBe(
			'my-project (dev)',
		);
	});
});

// ---------------------------------------------------------------------------------------------
// 2. flags add to the configured exports
// ---------------------------------------------------------------------------------------------

describe('with --export / --export-all on the same run', () => {
	/**
	 * A configured export is the project's standing output; a flag is usually a one-off. The flags
	 * ADD: a run that also asks for another file still regenerates the frontend's.
	 */
	it('writes the configured exports AND the flags` files', async () => {
		const configured = path.join(tmpDir, 'configured.json');
		const one = path.join(tmpDir, 'one.json');
		const all = path.join(tmpDir, 'all.json');
		writeConfig([{path: configured}]);
		writeDeployScript();

		await runCLI(['--export', one, '--export-all', all]);

		expect(fs.readFileSync(configured, 'utf-8')).toBe(await rockethExport(path.join(tmpDir, 'e1.json'), {all: true}));
		expect(fs.readFileSync(all, 'utf-8')).toBe(fs.readFileSync(configured, 'utf-8'));
		expect(fs.readFileSync(one, 'utf-8')).toBe(await rockethExport(path.join(tmpDir, 'e2.json')));
	});
});

// ---------------------------------------------------------------------------------------------
// 3. refused when the config is loaded
// ---------------------------------------------------------------------------------------------

describe('an entry the step could not write', () => {
	const cases: {name: string; entry: ExportUserConfig; message: RegExp}[] = [
		{name: 'an unknown extension', entry: {path: 'contracts.mjs'}, message: /an export path must end in/},
		{
			name: 'namedExports with a .json path',
			entry: {path: 'contracts.json', all: false, namedExports: true},
			message: /cannot apply to a JSON file/,
		},
		{
			name: 'namedExports without all: false',
			entry: {path: 'contracts.ts', namedExports: true},
			message: /'namedExports: true' requires 'all: false'/,
		},
		{name: 'a blank devChainName', entry: {path: 'contracts.ts', devChainName: ' '}, message: /'devChainName'/},
	];

	for (const {name, entry, message} of cases) {
		/** Refused when the config is LOADED: nothing is deployed, the message names the entry. */
		it(`refuses ${name} when the config is loaded, before any run`, async () => {
			writeConfig([{path: 'fine.ts'}, entry]);
			writeDeployScript();

			const error = (await runCLI().catch((err: unknown) => err)) as InvalidConfiguredExportError;

			expect(error).toBeInstanceOf(InvalidConfiguredExportError);
			expect(error.index).toBe(1);
			expect(error.message).toContain(`export[1] (path: ${JSON.stringify(entry.path)})`);
			expect(error.message).toMatch(message);
			expect(fs.existsSync(deploymentsDir)).toBe(false);
			// any reader of the config refuses it, `rocketh-export` included
			await expect(readAndResolveConfig()).rejects.toThrow(InvalidConfiguredExportError);
		});
	}
});

// ---------------------------------------------------------------------------------------------
// 4. the skips: the previous file untouched, the run's outcome unchanged
// ---------------------------------------------------------------------------------------------

describe('when a configured export is skipped', () => {
	let target: string;
	beforeEach(() => {
		target = path.join(tmpDir, 'contracts.ts');
		fs.writeFileSync(target, PREVIOUS);
	});

	it('skips after a run that threw, with a notice, and rethrows the run`s own error', async () => {
		writeConfig([{path: target}]);
		writeDeployScript({thenThrow: true});

		await expect(runCLI()).rejects.toThrow(/the deployment failed halfway/);

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([
			expect.stringMatching(
				/configured export\[0\], export of every environment to .*contracts\.ts skipped: the run failed/,
			),
		]);
	});

	it('skips on a fork run, with a notice', async () => {
		writeConfig([{path: target}]);
		writeDeployScript();

		await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'mainnet', '--is-fork']));

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([
			expect.stringMatching(/configured export\[0\].*skipped: this run is a fork of 'mainnet'/),
		]);
	});

	/**
	 * A run that does not save is usually a test, so a configured export it skips is logged at debug
	 * level only: nothing is printed. (A `--export` flag on the same run still gets its notice.)
	 */
	it('skips on an in-memory run silently (debug level), the flag`s request still noticed', async () => {
		writeConfig([{path: target}]);
		writeDeployScript();

		await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'memory', '--export', path.join(tmpDir, 'flag.ts')]));

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/^export to .*flag\.ts skipped: this run did not save/)]);
	});

	/** `saveDeployments: false`, as `@rocketh/forge` runs every fixture: silent, even when the run throws. */
	it('skips on a run told not to save silently, even when the run throws', async () => {
		writeConfig([{path: target}]);
		writeDeployScript();

		await loadAndExecuteDeploymentsFromFiles({...cliParams(['-e', 'localhost']), saveDeployments: false});
		fs.writeFileSync(
			path.join(scriptDir, '002_fail.js'),
			`export default async function () { throw new Error('the deployment failed halfway'); }`,
		);
		await expect(
			loadAndExecuteDeploymentsFromFiles({...cliParams(['-e', 'localhost']), saveDeployments: false}),
		).rejects.toThrow(/the deployment failed halfway/);

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([]);
	});

	it('skips when there is nothing to write, with a notice', async () => {
		writeConfig([{path: target}, {path: path.join(tmpDir, 'one.ts'), all: false}]);
		writeIdempotentScript();

		await runCLI();

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([
			expect.stringMatching(/configured export\[0\].*skipped: no environment holds a deployment/),
			expect.stringMatching(/configured export\[1\].*skipped: environment 'localhost' holds no deployment/),
		]);
	});
});

// ---------------------------------------------------------------------------------------------
// 5. a configured export that FAILS: the step's failure rule
// ---------------------------------------------------------------------------------------------

describe('when a configured export fails in the step', () => {
	it('throws RunExportError naming the entry, after attempting every export', async () => {
		writeDeployScript();
		const blocker = path.join(tmpDir, 'blocker');
		fs.writeFileSync(blocker, 'a file, not a folder');
		const broken = path.join(blocker, 'contracts.json');
		const one = path.join(tmpDir, 'one.json');
		writeConfig([{path: broken}]);

		const error = (await runCLI(['--export', one]).catch((err: unknown) => err)) as RunExportError;

		expect(error).toBeInstanceOf(RunExportError);
		expect(error.failures.map((failure) => failure.configIndex)).toEqual([0]);
		expect(error.message).toContain('configured export[0]');
		expect(error.message).toContain(broken);
		expect(JSON.parse(fs.readFileSync(one, 'utf-8')).contracts.Token.address).toBe(TOKEN_ADDRESS);
	});
});
