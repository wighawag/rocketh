/**
 * `rocketh-export` writes the exports declared in `rocketh/config.ts` (`export`), exactly as the end of
 * a deploy run does, `format` functions included (ADR 0026). A project whose generated contracts file
 * is not committed regenerates it on a fresh clone or in a web build with:
 *
 * ```bash
 * rocketh-export              # format functions get no environment
 * rocketh-export -e sepolia   # format functions get sepolia, as a deploy to sepolia hands them
 * ```
 *
 * and the file's path lives only in the config. Output flags (`--out`, `--ts`, ...) ADD to the
 * configured exports, as the deploy commands' `--export` does; `--only` writes just the flags' files.
 *
 * The config is a `rocketh.js` (so it can hold functions) in a per-test temp folder, the CLI's working
 * directory; every output goes to that folder.
 */
import {describe, it, expect, beforeEach, afterEach, beforeAll, afterAll} from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {execFile, execFileSync, spawnSync} from 'node:child_process';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readAndResolveConfig} from '@rocketh/node';
import {NoDeploymentsError, runConfigured} from '../src/index.js';

const SEPOLIA = 11155111;
const GENESIS_HASH = `0x${'4'.repeat(64)}`;

let tmpDir: string;
let deploymentsDir: string;
let originalCwd: string;

const address = (c: string) => `0x${c.repeat(40)}`;

function record(env: string, chainId: number, contracts: Record<string, string>) {
	fs.mkdirSync(path.join(deploymentsDir, env), {recursive: true});
	fs.writeFileSync(
		path.join(deploymentsDir, env, '.chain'),
		JSON.stringify({chainId: String(chainId), genesisHash: GENESIS_HASH}),
	);
	for (const [name, contractAddress] of Object.entries(contracts)) {
		fs.writeFileSync(
			path.join(deploymentsDir, env, `${name}.json`),
			JSON.stringify({
				abi: [{type: 'function', name: 'value', inputs: [], outputs: [{type: 'uint256'}], stateMutability: 'view'}],
				address: contractAddress,
				receipt: {blockNumber: '0x10'},
			}),
		);
	}
}

/** Write `rocketh.js` whose `export` list is the given JavaScript SOURCE (so entries can hold functions). */
function writeConfig(exportSource: string, rest: Record<string, unknown> = {}) {
	fs.writeFileSync(
		path.join(tmpDir, 'rocketh.js'),
		`const rest = ${JSON.stringify({
			deployments: deploymentsDir,
			chains: {[SEPOLIA]: {rpcUrl: 'http://127.0.0.1:9/unreachable'}},
			...rest,
		})};\n` + `export const config = {...rest, export: ${exportSource}};\n`,
	);
}

/** Every file written under the temp folder (other than the config and the records), with its bytes. */
function writtenFiles(): Record<string, string> {
	const result: Record<string, string> = {};
	const walk = (dir: string) => {
		for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
			const full = path.join(dir, entry.name);
			if (full === deploymentsDir || entry.name === 'rocketh.js') continue;
			if (entry.isDirectory()) walk(full);
			else result[path.relative(tmpDir, full)] = fs.readFileSync(full, 'utf-8');
		}
	};
	walk(tmpDir);
	return result;
}

/**
 * A config with a built-in entry and a `format` entry writing the environment it is handed, or nothing
 * (its previous file left as it is) when it is handed none.
 */
const MIXED = `[
	{path: 'web/contracts.ts'},
	{path: 'scripts/current.json', format: async (d, {environment}) => environment ? JSON.stringify(environment, null, 2) : undefined},
]`;

beforeEach(() => {
	tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-export-configured-')));
	deploymentsDir = path.join(tmpDir, 'deployments');
	record('sepolia', SEPOLIA, {Token: address('a')});
	record('staging', SEPOLIA, {Token: address('b')});
	originalCwd = process.cwd();
});

afterEach(() => {
	process.chdir(originalCwd);
	fs.rmSync(tmpDir, {recursive: true, force: true});
});

describe('@rocketh/export - rocketh-export and the configured exports', () => {
	const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	// Its own folder: the test files may run in parallel and each removes its own.
	const cliBuildDir = path.join(packageDir, '.cli-build-for-configured-test');
	const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');

	beforeAll(() => {
		execFileSync(process.execPath, [TSC, '-p', path.join(packageDir, 'tsconfig.build.json'), '--outDir', cliBuildDir], {
			encoding: 'utf-8',
			stdio: 'pipe',
		});
	}, 120_000);

	afterAll(() => {
		fs.rmSync(cliBuildDir, {recursive: true, force: true});
	});

	function runCLI(args: string[]) {
		return spawnSync(process.execPath, [path.join(cliBuildDir, 'cli.js'), ...args], {cwd: tmpDir, encoding: 'utf-8'});
	}

	it('verifies the output flags and the configured exports through a secret endpoint, and writes none of it', async () => {
		/** Example: `overrides: {rpcUrl: configVariable('X')}` and `rocketh-export -e sepolia --out ... --verify`. */
		const KEY = 'a1B2c3D4e5F6g7H8';
		const urls: string[] = [];
		const methods: string[] = [];
		const node = http.createServer((request, response) => {
			urls.push(request.url!);
			let body = '';
			request.on('data', (chunk) => (body += chunk));
			request.on('end', () => {
				const {id, method} = JSON.parse(body);
				methods.push(method);
				const result = method === 'eth_chainId' ? `0x${SEPOLIA.toString(16)}` : '0x60';
				response.end(JSON.stringify({id, jsonrpc: '2.0', result}));
			});
		});
		await new Promise<void>((resolve) => node.listen(0, '127.0.0.1', resolve));
		try {
			record('sepolia', SEPOLIA, {Registry: address('a')});
			const rpcUrl = {_type: 'ConfigurationVariable', name: 'EXPORT_TEST_RPC_URL'};
			writeConfig(`[{path: 'configured.json'}]`, {
				environments: {sepolia: {chain: SEPOLIA, overrides: {rpcUrl}}},
			});
			const args = ['-e', 'sepolia', '--out', 'flag.json', '--verify'];
			const env = {
				...process.env,
				EXPORT_TEST_RPC_URL: `http://127.0.0.1:${(node.address() as AddressInfo).port}/v3/${KEY}`,
			};

			const {code, output} = await new Promise<{code: unknown; output: string}>((resolve) =>
				execFile(
					process.execPath,
					[path.join(cliBuildDir, 'cli.js'), ...args],
					{cwd: tmpDir, env},
					(error, stdout, stderr) => resolve({code: error?.code ?? 0, output: stdout + stderr}),
				),
			);

			expect({code, output}).toMatchObject({code: 0});
			expect(output).not.toContain(KEY);
			expect(new Set(urls)).toEqual(new Set([`/v3/${KEY}`]));
			// for the flag's file, then for the configured one
			expect(methods.filter((method) => method === 'eth_chainId')).toHaveLength(2);
			for (const file of ['flag.json', 'configured.json']) {
				expect(fs.readFileSync(path.join(tmpDir, file), 'utf-8')).not.toContain(KEY);
			}
		} finally {
			node.closeAllConnections();
			node.close();
		}
	});

	it('prints a thrown value that is not an error, with exit code 1', () => {
		/** Example: a config that asks a node something, and the node refuses. */
		fs.writeFileSync(path.join(tmpDir, 'package.json'), '{"type": "module"}');
		fs.writeFileSync(
			path.join(tmpDir, 'rocketh.js'),
			`throw {code: -32005, message: 'daily limit reached for https://rpc.example/v3/hunter2'};`,
		);
		const result = runCLI(['-e', 'sepolia']);
		expect(result.stderr).toBe(
			'rocketh-export: daily limit reached for https://rpc.example/<redacted> (code -32005)\n',
		);
		expect(result.status).toBe(1);
	});

	/**
	 * THE HEADLINE: with no output flag, every configured export is written: a built-in entry is what
	 * `--all --out` writes for the same records, and a `format` entry receives the environment `-e`
	 * names, as a deploy to it would hand it (here, one environment's file, what `-e <env> --json` writes).
	 */
	it('writes every configured export, as the output flags would', () => {
		writeConfig(MIXED);

		const result = runCLI(['-e', 'sepolia']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);

		const configured = writtenFiles();
		expect(Object.keys(configured).sort()).toEqual([
			path.join('scripts', 'current.json'),
			path.join('web', 'contracts.ts'),
		]);

		// the same bytes the output flags write
		expect(runCLI(['--only', '--all', '--out', 'flags/contracts.ts']).status).toBe(0);
		expect(runCLI(['--only', '-e', 'sepolia', '--out', 'flags/current.json']).status).toBe(0);
		expect(configured[path.join('web', 'contracts.ts')]).toBe(
			fs.readFileSync(path.join(tmpDir, 'flags', 'contracts.ts'), 'utf-8'),
		);
		expect(configured[path.join('scripts', 'current.json')]).toBe(
			fs.readFileSync(path.join(tmpDir, 'flags', 'current.json'), 'utf-8'),
		);
	});

	/**
	 * No `-e` needed: a web build just runs `rocketh-export`. A `format` then gets no environment, and
	 * this one returns `undefined`, so its file is left as it was while the other is regenerated.
	 */
	it('needs no -e', () => {
		writeConfig(MIXED);

		const result = runCLI([]);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(Object.keys(writtenFiles())).toEqual([path.join('web', 'contracts.ts')]);
	});

	/** `-e` naming an environment with no deployment is refused, as everywhere in `rocketh-export`. */
	it('refuses -e naming an environment with no deployment, writing nothing', () => {
		writeConfig(MIXED);

		const result = runCLI(['-e', 'mainnet']);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(`rocketh-export: no deployments to export for environment 'mainnet'`);
		expect(writtenFiles()).toEqual({});
	});

	/** A config entry that could not be written is refused when the config is read: a message, not a stack trace. */
	it('reports an invalid configured export as a message', () => {
		writeConfig(`[{path: 'web/contracts.ts', all: false}]`);

		const result = runCLI([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/^rocketh-export: invalid export in the config: export\[0\]/);
		expect(result.stderr).toContain(`'all' was removed`);
		expect(result.stderr).not.toContain('    at ');
		expect(writtenFiles()).toEqual({});
	});

	/** One entry that cannot be written writes nothing, for any entry: the previous files are untouched. */
	it('writes nothing when a format function fails', () => {
		writeConfig(
			`[{path: 'web/contracts.ts'}, {path: 'web/schema.txt', format: () => { throw new Error('schema mismatch'); }}]`,
		);
		fs.mkdirSync(path.join(tmpDir, 'web'));
		fs.writeFileSync(path.join(tmpDir, 'web', 'contracts.ts'), '// previous\n');

		const result = runCLI([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(
			`configured export[1], export of every environment to web/schema.txt (format function)`,
		);
		expect(result.stderr).toContain('the format function threw: schema mismatch');
		expect(writtenFiles()).toEqual({[path.join('web', 'contracts.ts')]: '// previous\n'});
	});

	/** `--verify` asks the chain about every entry before writing any: an unreachable node writes nothing. */
	it('--verify checks every entry before writing any', () => {
		writeConfig(`[{path: 'web/contracts.ts'}]`);

		const result = runCLI(['--verify']);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('could not reach the node to verify the export');
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * Output flags ADD to the configured exports, as `--export` does on a deploy: the frontend's files
	 * are regenerated by every export, and the `format` entries get the `-e` environment.
	 */
	it('writes the output flags AND the configured exports', () => {
		writeConfig(MIXED);

		const result = runCLI(['-e', 'sepolia', '--ts', 'only.ts']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(Object.keys(writtenFiles()).sort()).toEqual(
			['only.ts', path.join('scripts', 'current.json'), path.join('web', 'contracts.ts')].sort(),
		);
		expect(JSON.parse(fs.readFileSync(path.join(tmpDir, 'scripts', 'current.json'), 'utf-8')).name).toBe('sepolia');
	});

	/** All or nothing across both: a configured export that fails keeps the flags' file from being written. */
	it('writes no flag output when a configured export fails', () => {
		writeConfig(`[{path: 'web/schema.txt', format: () => 42}]`);

		const result = runCLI(['-e', 'sepolia', '--ts', 'only.ts']);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('the format function returned number, not a string');
		expect(writtenFiles()).toEqual({});
	});

	/** `--all --out` adds to the configured exports too, all or nothing: a failing entry keeps the `--all` file out. */
	it('writes --all --out AND the configured exports, or neither', () => {
		writeConfig(MIXED);

		const result = runCLI(['--all', '--out', 'all.json']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		// no -e: the format got no environment, and wrote nothing
		expect(Object.keys(writtenFiles()).sort()).toEqual(['all.json', path.join('web', 'contracts.ts')].sort());

		fs.rmSync(path.join(tmpDir, 'all.json'));
		writeConfig(`[{path: 'web/schema.txt', format: () => { throw new Error('schema mismatch'); }}]`);
		const failed = runCLI(['--all', '--out', 'all.json']);
		expect(failed.status).toBe(1);
		expect(fs.existsSync(path.join(tmpDir, 'all.json'))).toBe(false);
	});

	/** `--only` writes just the output flags, as `rocketh-export` did before the config declared exports. */
	it('--only writes the output flags only', () => {
		writeConfig(MIXED);

		const result = runCLI(['--only', '--all', '--ts', 'only.ts']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(Object.keys(writtenFiles())).toEqual(['only.ts']);
	});

	/** `--only` without an output flag would write nothing: refused. */
	it('refuses --only without an output flag', () => {
		writeConfig(MIXED);

		const result = runCLI(['--only', '-e', 'sepolia']);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('--only writes the output flags');
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * The flags that shape an output flag's file are refused without one: the configured exports
	 * declare their own shape, and applying them to the entries, or ignoring them, would surprise someone.
	 */
	it.each([['--all'], ['--bytecode'], ['--named-exports'], ['--dev-chain-name', 'my-project (dev)']])(
		'refuses %s without an output flag',
		(...flag: string[]) => {
			writeConfig(`[{path: 'web/contracts.ts'}]`);

			const result = runCLI(flag);
			expect(result.status).toBe(1);
			expect(result.stderr).toContain(`${flag[0]} applies to the output flags`);
			expect(writtenFiles()).toEqual({});
		},
	);

	/** Without a configured export, nothing changes: no output and no -e is still the same error. */
	it('keeps its errors when the config declares no export', () => {
		writeConfig(`undefined`);

		const bare = runCLI([]);
		expect(bare.status).toBe(1);
		expect(bare.stderr).toContain('pass -e <environment> to export one environment, or --all');

		const noOutput = runCLI(['-e', 'sepolia']);
		expect(noOutput.status).toBe(1);
		expect(noOutput.stderr).toContain(`no output file specified for the export of environment 'sepolia'`);
		expect(writtenFiles()).toEqual({});
	});
});

describe('@rocketh/export - runConfigured', () => {
	/** The same from code: every configured export, all or nothing, returning the paths written. */
	it('writes every configured export and returns the paths', async () => {
		writeConfig(MIXED);
		process.chdir(tmpDir);
		const config = await readAndResolveConfig();

		await expect(runConfigured(config, {environmentName: 'mainnet'})).rejects.toBeInstanceOf(NoDeploymentsError);
		expect(writtenFiles()).toEqual({});

		const written = await runConfigured(config, {environmentName: 'staging'});
		expect(written).toEqual(['web/contracts.ts', 'scripts/current.json']);
		expect(JSON.parse(fs.readFileSync(path.join(tmpDir, 'scripts', 'current.json'), 'utf-8')).name).toBe('staging');
	});
});
