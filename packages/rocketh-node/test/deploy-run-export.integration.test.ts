/**
 * `rocketh -e <env> --export deployments.ts` and `hardhat deploy --export deployments.ts`: the
 * END-OF-RUN EXPORT STEP (`runExportStep`, in `@rocketh/node`), which writes the environment's
 * deployments once the run's scripts have returned, with the writer `rocketh-export --out` uses.
 *
 * Driven from argv through the real `loadAndExecuteDeploymentsFromFiles` with only the node faked,
 * as `write-transactions.test.ts` drives the transactions sink beside it. `createTestEnvironment`
 * builds an environment directly and so never reaches this step, which lives in the Node entry point
 * both CLIs go through.
 *
 * What it pins, in the order the sections go:
 *
 * 1. the OPTION SURFACE: `--export` / `--named-exports` on the `rocketh` CLI, the shared parser
 *    hardhat-deploy's task also calls, and the refusals raised BEFORE the run starts;
 * 2. the EXPORT: after a successful run that saved, the very file `rocketh-export --out` writes for
 *    the same records, in every format;
 * 3. the SKIPS: a run that threw, a fork, an in-memory run, a run told not to save, an environment
 *    holding no deployment. Each prints why, leaves the previous file byte-identical, and changes
 *    nothing about the run's own outcome;
 * 4. the FAILURE rule: an export that fails in the step makes the run throw `RunExportError`, after
 *    every request was attempted, naming the path and saying the deployment was saved.
 *
 * Every file is written inside a per-test temp directory.
 */
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {buildCLIProgram, toExecutionParams, type RockethCLIOptions} from '../src/cli-options.js';
import {loadAndExecuteDeploymentsFromFiles, readAndResolveConfig} from '../src/executor/index.js';
import {
	exportDeployments,
	InvalidExportPathError,
	parseExportOption,
	RunExportError,
	type NodeExecutionParams,
} from '../src/index.js';
import {runFromCLI} from '../src/cli-run.js';

/** A node account: `eth_accounts` lists it, so the run can sign for it. */
const NODE_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as `0x${string}`;
/** An account the node does not list and rocketh holds no key for: `unsignable`. */
const SAFE_ACCOUNT = '0x00000000000000000000000000000000000005a5' as `0x${string}`;
const TOKEN_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as `0x${string}`;

const UNKNOWN_SIGNER_ENTRY = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	'../../rocketh-unknown-signer/src/index.ts',
);

let tmpDir: string;
let scriptDir: string;
let deploymentsDir: string;
let warnings: string[];

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-deploy-run-export-'));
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

/** Parse an argv the way the shell hands it over, without commander exiting the test process. */
function optionsFor(argv: string[]): RockethCLIOptions {
	const program = buildCLIProgram('0.0.0-test');
	program.exitOverride();
	program.configureOutput({writeOut: () => {}, writeErr: () => {}});
	program.parse(argv, {from: 'user'});
	return program.opts<RockethCLIOptions>();
}

function mockProvider(): EIP1193ProviderWithoutEvents {
	let sent = 0;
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
				case 'eth_sendTransaction':
				case 'eth_sendRawTransaction':
					return `0x${(++sent).toString(16).padStart(64, '0')}`;
				case 'eth_getTransactionByHash':
					return null;
				case 'eth_getTransactionReceipt':
					return {
						transactionHash: (args.params as string[])[0],
						blockHash: '0x' + '1'.repeat(64),
						blockNumber: '0x1',
						transactionIndex: '0x0',
						status: '0x1',
						logs: [],
					};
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

const SAVE_TOKEN = `await env.save(${JSON.stringify('Token')}, {
		address: ${JSON.stringify(TOKEN_ADDRESS)},
		abi: [{type: 'function', name: 'totalSupply', inputs: [], outputs: [{type: 'uint256', name: ''}], stateMutability: 'view'}],
		bytecode: '0x00',
		argsData: '0x',
		metadata: '',
		receipt: {blockHash: '0x' + '1'.repeat(64), blockNumber: '0x1', transactionIndex: '0x0'},
	});`;

/** A deploy script recording one deployment (`Token`), named `name`, then optionally failing. */
function writeDeployScript(options?: {name?: string; thenThrow?: boolean}) {
	const save = options?.name ? SAVE_TOKEN.replace('"Token"', JSON.stringify(options.name)) : SAVE_TOKEN;
	fs.writeFileSync(
		path.join(scriptDir, '001_deploy.js'),
		`export default async function (env) {
	${save}
	${options?.thenThrow ? `throw new Error('the deployment failed halfway');` : ''}
}`,
	);
}

/** A deploy script that deploys nothing: the re-run of an already-deployed environment. */
function writeIdempotentScript() {
	fs.writeFileSync(path.join(scriptDir, '001_nothing.js'), `export default async function () {}`);
}

const BASE_ARGV = ['--skip-prompts', '--skip-gas-report'];

/** The run parameters the `rocketh` CLI builds for an argv, with only the node added. */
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

/** What `rocketh-export -e localhost --out <paths>` writes for the same records. */
async function rockethExport(out: string[], namedExports?: boolean) {
	const config = await readAndResolveConfig({deployments: deploymentsDir});
	await exportDeployments(config, 'localhost', {out, namedExports});
}

const PREVIOUS = '// the previous export\n';

// ---------------------------------------------------------------------------------------------
// 1. the option surface
// ---------------------------------------------------------------------------------------------

describe('--export and --named-exports on the rocketh CLI', () => {
	it('turns the comma separated paths into one export request', () => {
		expect(toExecutionParams(optionsFor(['-e', 'localhost', '--export', 'a.ts, web/b.json'])).export).toEqual([
			{out: ['a.ts', 'web/b.json']},
		]);
		expect(toExecutionParams(optionsFor(['-e', 'localhost', '--export', 'a.ts', '--named-exports'])).export).toEqual([
			{out: ['a.ts'], namedExports: true},
		]);
	});

	it('asks for no export when the flag is absent', () => {
		expect(toExecutionParams(optionsFor(['-e', 'localhost'])).export).toBeUndefined();
	});

	/**
	 * Refused BEFORE the run starts (here, before config is even read): a typo in an extension must
	 * not surface only after the deployments went out. hardhat-deploy's task calls the same parser.
	 */
	it('refuses an unknown extension, and --named-exports with .json, before the run', () => {
		expect(() => toExecutionParams(optionsFor(['-e', 'localhost', '--export', 'out.mjs']))).toThrow(
			InvalidExportPathError,
		);
		expect(() =>
			toExecutionParams(optionsFor(['-e', 'localhost', '--export', 'out.json', '--named-exports'])),
		).toThrowError(expect.objectContaining({reason: 'named-exports-with-json'}));
		expect(() => parseExportOption({namedExports: true})).toThrow(/--named-exports applies to the --export paths/);
		expect(() => parseExportOption({export: ' , '})).toThrow(/--export needs a file path/);
	});

	/** A programmatic caller handing the run a bad request is refused before any script runs. */
	it('refuses a bad request in the run parameters before any script runs', async () => {
		writeDeployScript();
		await expect(
			loadAndExecuteDeploymentsFromFiles({...cliParams(['-e', 'localhost']), export: [{out: ['out.txt']}]}),
		).rejects.toThrow(InvalidExportPathError);
		expect(fs.existsSync(deploymentsDir)).toBe(false);
	});
});

// ---------------------------------------------------------------------------------------------
// 2. the export, after a successful run that saved
// ---------------------------------------------------------------------------------------------

describe('after a successful run that saved its deployments', () => {
	/** THE HEADLINE: `--export` writes what `rocketh-export --out` writes, in every format. */
	it('writes the same files as rocketh-export --out for the same records (.ts, .js, .json)', async () => {
		writeDeployScript();
		const fromRun = ['run/out.ts', 'run/out.js', 'run/out.json'].map((p) => path.join(tmpDir, p));
		const fromExport = ['cli/out.ts', 'cli/out.js', 'cli/out.json'].map((p) => path.join(tmpDir, p));

		await runCLI(['--export', fromRun.join(',')]);
		await rockethExport(fromExport);

		for (const [i, file] of fromRun.entries()) {
			expect(fs.readFileSync(file, 'utf-8')).toBe(fs.readFileSync(fromExport[i], 'utf-8'));
		}
		expect(fs.readFileSync(path.join(tmpDir, 'run/out.d.ts'), 'utf-8')).toBe(
			fs.readFileSync(path.join(tmpDir, 'cli/out.d.ts'), 'utf-8'),
		);
		expect(JSON.parse(fs.readFileSync(fromRun[2], 'utf-8')).contracts.Token.address).toBe(TOKEN_ADDRESS);
		expect(warnings).toEqual([]);
	});

	/**
	 * The `.d.ts` takes the place of the `.js` EXTENSION only: a folder whose name contains `.js`
	 * (`web.js-app/`) is left as it is, rather than turned into `web.d.ts-app/`.
	 */
	it('writes the .d.ts beside a .js output whose folder name contains .js', async () => {
		writeDeployScript();
		const fromRun = path.join(tmpDir, 'web.js-app/run.js');
		const fromExport = path.join(tmpDir, 'web.js-app/cli.js');

		await runCLI(['--export', fromRun]);
		await rockethExport([fromExport]);

		expect(fs.readdirSync(path.join(tmpDir, 'web.js-app')).sort()).toEqual([
			'cli.d.ts',
			'cli.js',
			'run.d.ts',
			'run.js',
		]);
		expect(fs.existsSync(path.join(tmpDir, 'web.d.ts-app'))).toBe(false);
		expect(fs.readFileSync(path.join(tmpDir, 'web.js-app/run.d.ts'), 'utf-8')).toContain('export default _default;');
		expect(warnings).toEqual([]);
	});

	/** `--js` does not check the extension: the `.d.ts` still goes beside the file, never over it. */
	it('writes the .d.ts beside a --js output with another extension, not over it', async () => {
		writeDeployScript();
		await runCLI([]);
		const config = await readAndResolveConfig({deployments: deploymentsDir});
		await exportDeployments(config, 'localhost', {tojs: [path.join(tmpDir, 'out.mjs')]});

		expect(fs.readFileSync(path.join(tmpDir, 'out.mjs'), 'utf-8')).toMatch(/^export default /);
		expect(fs.readFileSync(path.join(tmpDir, 'out.d.ts'), 'utf-8')).toContain('export default _default;');
	});

	it('writes one named export per deployment with --named-exports, as rocketh-export does', async () => {
		writeDeployScript();
		const fromRun = [path.join(tmpDir, 'run/out.ts'), path.join(tmpDir, 'run/out.js')];
		const fromExport = [path.join(tmpDir, 'cli/out.ts'), path.join(tmpDir, 'cli/out.js')];

		await runCLI(['--export', fromRun.join(','), '--named-exports']);
		await rockethExport(fromExport, true);

		expect(fs.readFileSync(fromRun[0], 'utf-8')).toContain('export const Token = ');
		expect(fs.readFileSync(fromRun[0], 'utf-8')).toBe(fs.readFileSync(fromExport[0], 'utf-8'));
		expect(fs.readFileSync(fromRun[1], 'utf-8')).toBe(fs.readFileSync(fromExport[1], 'utf-8'));
	});

	/**
	 * `hardhat deploy --export` builds its request with the same `parseExportOption`, so the run
	 * receives the same parameters and writes the same file. (The task's own mapping is pinned in
	 * hardhat-deploy's `deploy-task-export-options.test.ts`.)
	 */
	it('writes the same file from the parameters hardhat deploy builds', async () => {
		writeDeployScript();
		const fromRocketh = path.join(tmpDir, 'rocketh.ts');
		const fromHardhat = path.join(tmpDir, 'hardhat.ts');

		await runCLI(['--export', fromRocketh]);
		await loadAndExecuteDeploymentsFromFiles({
			provider: mockProvider(),
			environment: 'localhost',
			saveDeployments: true,
			askBeforeProceeding: false,
			reportGasUse: false,
			config: {scripts: scriptDir, deployments: deploymentsDir},
			export: parseExportOption({export: fromHardhat}),
		});

		expect(fs.readFileSync(fromHardhat, 'utf-8')).toBe(fs.readFileSync(fromRocketh, 'utf-8'));
	});

	/**
	 * The rule is about what the folder HOLDS, not what this run deployed: adding `--export` to an
	 * already-deployed environment, whose re-run deploys nothing new, still produces the file.
	 */
	it('still exports on a re-run that deploys nothing new over existing records', async () => {
		writeDeployScript();
		await runCLI([]);
		fs.rmSync(path.join(scriptDir, '001_deploy.js'));
		writeIdempotentScript();
		const target = path.join(tmpDir, 'out.json');

		await runCLI(['--export', target]);

		expect(JSON.parse(fs.readFileSync(target, 'utf-8')).contracts.Token.address).toBe(TOKEN_ADDRESS);
	});

	/**
	 * A run in which `catchUnknownSigner` caught a deferral RETURNED normally, so it counts as
	 * succeeded and exports what is recorded (the deferral itself is printed where it was caught).
	 */
	it('exports what is recorded after catchUnknownSigner caught a deferral', async () => {
		fs.writeFileSync(
			path.join(scriptDir, '001_deploy.ts'),
			`import {catchUnknownSigner} from ${JSON.stringify(UNKNOWN_SIGNER_ENTRY)};
export default async function (env) {
	${SAVE_TOKEN}
	const deferred = await catchUnknownSigner(env)(
		() => env.broadcastExecution({type: 'object', data: {type: '0x2', from: ${JSON.stringify(SAFE_ACCOUNT)}, to: ${JSON.stringify(TOKEN_ADDRESS)}, data: '0xaaaa', chainId: '0x7a69'}}),
		{log: false},
	);
	if (!deferred) throw new Error('expected a deferral');
}`,
		);
		const target = path.join(tmpDir, 'out.json');

		await runCLI(['--export', target]);

		expect(JSON.parse(fs.readFileSync(target, 'utf-8')).contracts.Token.address).toBe(TOKEN_ADDRESS);
	});

	/** No provider reaches the writer: a run does no on-chain verification of what it exports. */
	it('asks the node nothing on behalf of the export', async () => {
		writeDeployScript();
		const provider = mockProvider();
		const requests: string[] = [];
		const request = provider.request.bind(provider);
		provider.request = (async (args: {method: string}) => {
			requests.push(args.method);
			return request(args as never);
		}) as never;
		await loadAndExecuteDeploymentsFromFiles({...cliParams(['-e', 'localhost']), provider});
		const withoutExport = [...requests];
		fs.rmSync(deploymentsDir, {recursive: true});
		requests.length = 0;

		await loadAndExecuteDeploymentsFromFiles({
			...cliParams(['-e', 'localhost', '--export', path.join(tmpDir, 'out.ts')]),
			provider,
		});

		expect(requests).toEqual(withoutExport);
		expect(requests).not.toContain('eth_getCode');
	});
});

// ---------------------------------------------------------------------------------------------
// 3. the skips: a notice, the previous file untouched, the run's outcome unchanged
// ---------------------------------------------------------------------------------------------

describe('when the export is skipped', () => {
	let target: string;
	beforeEach(() => {
		target = path.join(tmpDir, 'out.ts');
		fs.writeFileSync(target, PREVIOUS);
	});

	/** An unfinished deployment's addresses are not published; the run's own error is what surfaces. */
	it('skips after a run that threw, and rethrows the run`s own error', async () => {
		writeDeployScript({thenThrow: true});

		await expect(runCLI(['--export', target])).rejects.toThrow(/the deployment failed halfway/);

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/export to .*out\.ts skipped: the run failed/)]);
	});

	/** A fork's records are a rehearsal (and a fork never saves, ADR 0023). */
	it('skips on a fork run, which still succeeds', async () => {
		writeDeployScript();

		const env = await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'mainnet', '--is-fork', '--export', target]));

		expect(env.network.fork).toBeDefined();
		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: this run is a fork of 'mainnet'/)]);
	});

	/** An in-memory run does not save, so there is nothing recorded to export (unlike v1). */
	it('skips on an in-memory run, which still succeeds', async () => {
		writeDeployScript();

		await loadAndExecuteDeploymentsFromFiles(cliParams(['-e', 'memory', '--export', target]));

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: this run did not save its deployments/)]);
	});

	/** `hardhat deploy --save-deployments false`: the run's resolved `saveDeployments` decides. */
	it('skips on a run told not to save, which still succeeds', async () => {
		writeDeployScript();

		await loadAndExecuteDeploymentsFromFiles({
			...cliParams(['-e', 'localhost', '--export', target]),
			saveDeployments: false,
		});

		expect(fs.existsSync(deploymentsDir)).toBe(false);
		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: this run did not save its deployments/)]);
	});

	/** A run that deployed nothing into an environment that had nothing: skipped, not fatal. */
	it('skips when the environment holds no deployment after the run, which still succeeds', async () => {
		writeIdempotentScript();

		await runCLI(['--export', target]);

		expect(fs.readFileSync(target, 'utf-8')).toBe(PREVIOUS);
		expect(warnings).toEqual([expect.stringMatching(/skipped: environment 'localhost' holds no deployment/)]);
	});
});

// ---------------------------------------------------------------------------------------------
// 4. an export that FAILS: the run exits non-zero, the deployment itself is saved
// ---------------------------------------------------------------------------------------------

describe('when an export fails in the step', () => {
	/**
	 * `--named-exports` over a deployment name that cannot be an identifier: the writer refuses it
	 * before writing. Every request is still attempted, the deployment stays saved, and the run
	 * throws `RunExportError`, naming the path and saying no re-deploy is needed.
	 */
	it('throws RunExportError naming the path, after attempting every request', async () => {
		writeDeployScript({name: 'Token-V2'});
		const named = path.join(tmpDir, 'named.ts');
		fs.writeFileSync(named, PREVIOUS);
		const plain = path.join(tmpDir, 'plain.json');
		const transactions = path.join(tmpDir, 'batch.json');

		const run = loadAndExecuteDeploymentsFromFiles({
			...cliParams(['-e', 'localhost', '--write-transactions', transactions]),
			export: [{out: [named], namedExports: true}, {out: [plain]}],
		});

		const error = (await run.catch((err: unknown) => err)) as RunExportError;
		expect(error).toBeInstanceOf(RunExportError);
		expect(error.failures.map((failure) => failure.request.out)).toEqual([[named]]);
		expect(error.message).toContain(named);
		expect(error.message).toContain('succeeded and was saved');
		expect(fs.readFileSync(named, 'utf-8')).toBe(PREVIOUS);
		// the other request and the transactions sink were still written, and the deployment saved
		expect(JSON.parse(fs.readFileSync(plain, 'utf-8')).contracts['Token-V2'].address).toBe(TOKEN_ADDRESS);
		expect(fs.existsSync(transactions)).toBe(true);
		expect(fs.existsSync(path.join(deploymentsDir, 'localhost', 'Token-V2.json'))).toBe(true);
	});

	/** The `rocketh` bin reports it as a message on stderr and exit code 1, without a stack trace. */
	it('makes the rocketh command exit non-zero with the message', async () => {
		writeDeployScript({name: 'Token-V2'});
		const reported: {errors: string[]; exit?: number} = {errors: []};

		await runFromCLI(
			() =>
				loadAndExecuteDeploymentsFromFiles(
					cliParams(['-e', 'localhost', '--export', path.join(tmpDir, 'named.ts'), '--named-exports']),
				),
			{error: (message) => reported.errors.push(message), exit: (code) => (reported.exit = code)},
		);

		expect(reported.exit).toBe(1);
		expect(reported.errors.join('\n')).toMatch(/named\.ts/);
	});
});
