/**
 * `rocketh -e <env> --export-all all.ts` and `hardhat deploy --export-all all.ts`: v1's
 * `deploy --export-all`. At the end of a successful run that saved its deployments, the run writes
 * EVERY environment's deployments into one file, keyed by chain id then environment name (ADR 0024),
 * with the writer `rocketh-export --all --out` uses.
 *
 * It runs in the same END-OF-RUN EXPORT STEP as `--export` (`runExportStep`), as one more request in
 * the run's export list, so everything `deploy-run-export.integration.test.ts` pins about that step
 * (when it runs, its failure rule) holds for it too. Driven from argv through the real
 * `loadAndExecuteDeploymentsFromFiles` with only the node faked.
 *
 * What it pins:
 *
 * 1. the OPTION SURFACE: `--export-all` on the `rocketh` CLI, the shared parser hardhat-deploy's
 *    task also calls, and the refusals raised BEFORE the run starts (an unknown extension, and
 *    `--named-exports` whenever `--export-all` is given);
 * 2. the EXPORT: the very file `rocketh-export --all --out` writes, environments the run did not
 *    touch included; `--export` and `--export-all` together write both;
 * 3. the SKIPS: a run that threw, a fork, an in-memory run, a run told not to save, a deployments
 *    folder holding no deployment anywhere: a notice, the previous file byte-identical.
 *
 * Every file is written inside a per-test temp directory.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {loadAndExecuteDeploymentsFromFiles, readAndResolveConfig} from '../src/executor/index.js';
import {
	exportAllDeployments,
	exportDeployments,
	InvalidExportPathError,
	parseExportOption,
	RunExportError,
	type NodeExecutionParams,
} from '../src/index.js';

const NODE_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as `0x${string}`;
const TOKEN_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`;
const OTHER_ADDRESS = '0x00000000000000000000000000000000000000aa' as `0x${string}`;

let tmpDir: string;
let scriptDir: string;
let deploymentsDir: string;
let warnings: string[];

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-deploy-run-export-all-'));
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
	fs.rmSync(tmpDir, {recursive: true, force: true});
});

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
		bytecode: '0x00',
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

/**
 * An environment this run does not touch, recorded earlier (here by hand, as a previous deployment to
 * another chain would have left it): `sepolia`, chain 11155111, holding `Registry`.
 */
function recordOtherEnvironment() {
	const folder = path.join(deploymentsDir, 'sepolia');
	fs.mkdirSync(folder, {recursive: true});
	fs.writeFileSync(
		path.join(folder, '.chain'),
		JSON.stringify({chainId: '11155111', genesisHash: '0x' + '2'.repeat(64)}),
	);
	fs.writeFileSync(
		path.join(folder, 'Registry.json'),
		JSON.stringify({
			address: OTHER_ADDRESS,
			abi: [],
			bytecode: '0x00',
			argsData: '0x',
			metadata: '',
		}),
	);
}

const BASE_ARGV = ['--skip-prompts', '--skip-gas-report'];

function cliParams(argv: string[]): NodeExecutionParams {
	return {
		...toExecutionParams(optionsFor([...BASE_ARGV, '-s', scriptDir, '-d', deploymentsDir, ...argv])),
		provider: mockProvider(),
	};
}

/** `rocketh -e localhost <argv>`: a run against a node that SAVES its deployments. */
function runCLI(argv: string[]) {
	return loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'localhost', ...argv]));
}

/** What `rocketh-export --all --out <paths>` writes for the same records. */
async function rockethExportAll(out: string[]) {
	const config = await readAndResolveConfig({deployments: deploymentsDir});
	await exportAllDeployments(config, {out});
}

const PREVIOUS = '// the previous export\n';

// ---------------------------------------------------------------------------------------------
// 1. the option surface
// ---------------------------------------------------------------------------------------------

describe('--export-all on the rocketh CLI', () => {
	it('turns the comma separated paths into one all-environment export request', () => {
		expect(toExecutionParams(optionsFor(['-e', 'localhost', '--export-all', 'all.ts, web/all.json'])).export).toEqual([
			{out: ['all.ts', 'web/all.json'], all: true},
		]);
	});

	/** Both flags in one run: two requests, `--export` first. */
	it('keeps --export and --export-all as two requests', () => {
		expect(
			toExecutionParams(optionsFor(['-e', 'localhost', '--export', 'one.ts', '--export-all', 'all.ts'])).export,
		).toEqual([{out: ['one.ts']}, {out: ['all.ts'], all: true}]);
	});

	it('refuses an unknown extension before the run', () => {
		expect(() => toExecutionParams(optionsFor(['-e', 'localhost', '--export-all', 'all.mjs']))).toThrow(
			InvalidExportPathError,
		);
		expect(() => parseExportOption({exportAll: ' , '})).toThrow(/--export-all needs a file path/);
	});

	/**
	 * Named exports take the deployments' names, which collide across environments. `--named-exports`
	 * is one run-wide switch, so it is refused whenever `--export-all` is given, even alongside an
	 * `--export` path it could have applied to.
	 */
	it('refuses --named-exports with --export-all, even alongside --export, before the run', () => {
		expect(() =>
			toExecutionParams(optionsFor(['-e', 'localhost', '--export-all', 'all.ts', '--named-exports'])),
		).toThrow(/--named-exports cannot apply to --export-all/);
		expect(() =>
			toExecutionParams(
				optionsFor(['-e', 'localhost', '--export', 'one.ts', '--export-all', 'all.ts', '--named-exports']),
			),
		).toThrow(/--named-exports cannot apply to --export-all/);
	});

	/** A programmatic caller handing the run an all-environment request with named exports: refused first. */
	it('refuses a named all-environment request in the run parameters before any script runs', async () => {
		writeDeployScript();
		await expect(
			loadAndExecuteDeploymentsFromFiles({
				...cliParams(['-e', 'localhost']),
				export: [{out: ['all.ts'], all: true, namedExports: true}],
			}),
		).rejects.toThrowError(expect.objectContaining({reason: 'named-exports-with-all'}));
		expect(fs.existsSync(deploymentsDir)).toBe(false);
	});
});

// ---------------------------------------------------------------------------------------------
// 2. the export, after a successful run that saved
// ---------------------------------------------------------------------------------------------

describe('after a successful run that saved its deployments', () => {
	/**
	 * THE HEADLINE: `--export-all` writes what `rocketh-export --all --out` writes, every environment
	 * included, not only the one the run deployed to.
	 */
	it('writes the same files as rocketh-export --all --out, including environments the run did not touch', async () => {
		writeDeployScript();
		recordOtherEnvironment();
		const fromRun = ['run/all.ts', 'run/all.js', 'run/all.json'].map((p) => path.join(tmpDir, p));
		const fromExport = ['cli/all.ts', 'cli/all.js', 'cli/all.json'].map((p) => path.join(tmpDir, p));

		await runCLI(['--export-all', fromRun.join(',')]);
		await rockethExportAll(fromExport);

		for (const [i, file] of fromRun.entries()) {
			expect(fs.readFileSync(file, 'utf-8')).toBe(fs.readFileSync(fromExport[i], 'utf-8'));
		}
		expect(fs.readFileSync(path.join(tmpDir, 'run/all.d.ts'), 'utf-8')).toBe(
			fs.readFileSync(path.join(tmpDir, 'cli/all.d.ts'), 'utf-8'),
		);
		const all = JSON.parse(fs.readFileSync(fromRun[2], 'utf-8'));
		expect(all['31337'].localhost.contracts.Token.address).toBe(TOKEN_ADDRESS);
		expect(all['11155111'].sepolia.contracts.Registry.address).toBe(OTHER_ADDRESS);
		expect(warnings).toEqual([]);
	});

	/**
	 * `hardhat deploy --export-all` builds its request with the same `parseExportOption`, so the run
	 * receives the same parameters and writes the same file. (The task's own mapping is pinned in
	 * hardhat-deploy's `deploy-task-export-options.test.ts`.)
	 */
	it('writes the same file from the parameters hardhat deploy builds', async () => {
		writeDeployScript();
		recordOtherEnvironment();
		const fromRocketh = path.join(tmpDir, 'rocketh.ts');
		const fromHardhat = path.join(tmpDir, 'hardhat.ts');

		await runCLI(['--export-all', fromRocketh]);
		await loadAndExecuteDeploymentsFromFiles({
			provider: mockProvider(),
			environment: 'localhost',
			saveDeployments: true,
			askBeforeProceeding: false,
			reportGasUse: false,
			config: {scripts: scriptDir, deployments: deploymentsDir},
			export: parseExportOption({exportAll: fromHardhat}),
		});

		expect(fs.readFileSync(fromHardhat, 'utf-8')).toBe(fs.readFileSync(fromRocketh, 'utf-8'));
	});

	/** v1 allowed both in one deploy; so does rocketh: both files are written. */
	it('writes both files when --export and --export-all are given together', async () => {
		writeDeployScript();
		recordOtherEnvironment();
		const one = path.join(tmpDir, 'one.json');
		const all = path.join(tmpDir, 'all.json');

		await runCLI(['--export', one, '--export-all', all]);

		const config = await readAndResolveConfig({deployments: deploymentsDir});
		await exportDeployments(config, 'localhost', {out: [path.join(tmpDir, 'expected-one.json')]});
		await rockethExportAll([path.join(tmpDir, 'expected-all.json')]);
		expect(fs.readFileSync(one, 'utf-8')).toBe(fs.readFileSync(path.join(tmpDir, 'expected-one.json'), 'utf-8'));
		expect(fs.readFileSync(all, 'utf-8')).toBe(fs.readFileSync(path.join(tmpDir, 'expected-all.json'), 'utf-8'));
	});
});

// ---------------------------------------------------------------------------------------------
// 3. the skips: a notice, the previous file untouched, the run's outcome unchanged
// ---------------------------------------------------------------------------------------------

describe('when the all-environment export is skipped', () => {
	let target: string;
	beforeEach(() => {
		target = path.join(tmpDir, 'all.ts');
		fs.writeFileSync(target, PREVIOUS);
	});

	it('skips after a run that threw, and rethrows the run`s own error', async () => {
		writeDeployScript({thenThrow: true});
		recordOtherEnvironment();

		await expect(runCLI(['--export-all', target])).rejects.toThrow(/the deployment failed halfway/);

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([
			expect.stringMatching(/export of every environment to .*all\.ts skipped: the run failed/),
		]);
	});

	it('skips on a fork run, which still succeeds', async () => {
		writeDeployScript();

		await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'mainnet', '--is-fork', '--export-all', target]));

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/every environment .*skipped: this run is a fork of 'mainnet'/)]);
	});

	it('skips on an in-memory run, which still succeeds', async () => {
		writeDeployScript();
		recordOtherEnvironment();

		await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'memory', '--export-all', target]));

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: this run did not save its deployments/)]);
	});

	/** `--save-deployments false`: other environments may hold records, but this run saved nothing. */
	it('skips on a run told not to save, which still succeeds', async () => {
		writeDeployScript();
		recordOtherEnvironment();

		await loadAndExecuteDeploymentsFromFiles({
			...cliParams(['-e', 'localhost', '--export-all', target]),
			saveDeployments: false,
		});

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: this run did not save its deployments/)]);
	});

	/** A deployments folder with no deployment anywhere: skipped with a notice, not fatal. */
	it('skips when no environment holds a deployment after the run, which still succeeds', async () => {
		writeIdempotentScript();

		await runCLI(['--export-all', target]);

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: no environment holds a deployment/)]);
	});
});

// ---------------------------------------------------------------------------------------------
// 4. an all-environment export that FAILS: the step's failure rule, unchanged
// ---------------------------------------------------------------------------------------------

describe('when the all-environment export fails in the step', () => {
	/** A path the file system refuses (its parent is a file): reported with the path, the run non-zero. */
	it('throws RunExportError naming the path and the rocketh-export --all re-run', async () => {
		writeDeployScript();
		const blocker = path.join(tmpDir, 'blocker');
		fs.writeFileSync(blocker, 'a file, not a folder');
		const target = path.join(blocker, 'all.json');
		const one = path.join(tmpDir, 'one.json');

		const error = (await runCLI(['--export', one, '--export-all', target]).catch(
			(err: unknown) => err,
		)) as RunExportError;

		expect(error).toBeInstanceOf(RunExportError);
		expect(error.failures.map((failure) => failure.request)).toEqual([{out: [target], all: true}]);
		expect(error.message).toContain(target);
		expect(error.message).toContain('succeeded and was saved');
		// the re-run reads the deployments folder this run saved to (here not the default one)
		expect(error.message).toContain(`rocketh-export -d ${deploymentsDir} --all --out <path>`);
		// the other request was still written, and the deployment saved
		expect(JSON.parse(fs.readFileSync(one, 'utf-8')).contracts.Token.address).toBe(TOKEN_ADDRESS);
	});
});
