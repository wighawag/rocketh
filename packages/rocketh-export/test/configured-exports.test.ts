/**
 * `rocketh-export` with NO output flag writes the exports declared in `rocketh/config.ts` (`export`),
 * exactly as the end of a deploy run does, `format` functions included (ADR 0026). A project whose
 * generated contracts file is not committed regenerates it on a fresh clone or in a web build with:
 *
 * ```bash
 * rocketh-export              # every entry exports every environment (the default)
 * rocketh-export -e sepolia   # some entry has `all: false`: it exports sepolia
 * ```
 *
 * and the file's path lives only in the config. An output flag (`--out`, `--ts`, ...) REPLACES the
 * configured exports: the command then writes only what its flags ask for, as it always did.
 *
 * The config is a `rocketh.js` (so it can hold functions) in a per-test temp folder, the CLI's working
 * directory; every output goes to that folder.
 */
import {describe, it, expect, beforeEach, afterEach, beforeAll, afterAll} from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {execFileSync, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readAndResolveConfig} from '@rocketh/node';
import {ConfiguredExportError, runConfigured} from '../src/index.js';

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

/** A config holding one entry of every scope: every environment, `format`, and the run's own environment. */
const MIXED = `[
	{path: 'web/contracts.ts'},
	{path: 'web/schema.txt', format: async (byChain) => Object.keys(byChain).join(',') + '\\n'},
	{path: 'scripts/current.json', all: false},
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

describe('@rocketh/export - rocketh-export with no output flag', () => {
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

	/**
	 * THE HEADLINE: with `-e`, every configured export is written, each file what the matching output
	 * flag writes for the same records (a built-in entry) or what the entry's `format` returns.
	 */
	it('writes every configured export, as the output flags would', () => {
		writeConfig(MIXED);

		const result = runCLI(['-e', 'sepolia']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);

		const configured = writtenFiles();
		expect(Object.keys(configured).sort()).toEqual(
			[path.join('scripts', 'current.json'), path.join('web', 'contracts.ts'), path.join('web', 'schema.txt')].sort(),
		);
		expect(configured[path.join('web', 'schema.txt')]).toBe(`${SEPOLIA}\n`);

		// the same bytes the output flags write
		expect(runCLI(['--all', '--out', 'flags/contracts.ts']).status).toBe(0);
		expect(runCLI(['-e', 'sepolia', '--out', 'flags/current.json']).status).toBe(0);
		expect(configured[path.join('web', 'contracts.ts')]).toBe(
			fs.readFileSync(path.join(tmpDir, 'flags', 'contracts.ts'), 'utf-8'),
		);
		expect(configured[path.join('scripts', 'current.json')]).toBe(
			fs.readFileSync(path.join(tmpDir, 'flags', 'current.json'), 'utf-8'),
		);
	});

	/** Entries exporting every environment need no `-e`: a web build just runs `rocketh-export`. */
	it('needs no -e when every entry exports every environment', () => {
		writeConfig(`[{path: 'web/contracts.json'}, {path: 'web/schema.txt', format: (d) => Object.keys(d).join(',')}]`);

		const result = runCLI([]);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(Object.keys(writtenFiles()).sort()).toEqual([
			path.join('web', 'contracts.json'),
			path.join('web', 'schema.txt'),
		]);
	});

	/**
	 * `-e` is accepted, and unused, by an entry that exports every environment: `rocketh-export -e <env>`
	 * fits every config, which is why a failed deploy step suggests it.
	 */
	it('accepts -e when every entry exports every environment', () => {
		writeConfig(`[{path: 'web/contracts.json'}]`);

		const result = runCLI(['-e', 'sepolia']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(Object.keys(JSON.parse(fs.readFileSync(path.join(tmpDir, 'web', 'contracts.json'), 'utf-8')))).toEqual([
			String(SEPOLIA),
		]);
	});

	/** A config entry that could not be written is refused when the config is read: a message, not a stack trace. */
	it('reports an invalid configured export as a message', () => {
		writeConfig(`[{path: 'web/contracts.txt'}]`);

		const result = runCLI([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/^rocketh-export: invalid export in the config: export\[0\]/);
		expect(result.stderr).not.toContain('    at ');
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * An entry with `all: false` follows an environment: without `-e` the command refuses, naming the
	 * entry, and writes NOTHING (the all-environment entries included).
	 */
	it('refuses an all: false entry without -e, writing nothing', () => {
		writeConfig(MIXED);

		const result = runCLI([]);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('rocketh-export: a configured export could not be written');
		expect(result.stderr).toContain(`configured export[2], export to scripts/current.json`);
		expect(result.stderr).toContain('rocketh-export -e <environment>');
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
		expect(result.stderr).toContain('configured export[0]');
		expect(result.stderr).toContain('could not reach the node to verify the export');
		expect(writtenFiles()).toEqual({});
	});

	/**
	 * An output flag REPLACES the configured exports: an existing `rocketh-export -e <env> --ts <path>`
	 * script keeps writing that one file and nothing else.
	 */
	it('writes only the output flags when one is given', () => {
		writeConfig(MIXED);

		const result = runCLI(['-e', 'sepolia', '--ts', 'only.ts']);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);
		expect(Object.keys(writtenFiles())).toEqual(['only.ts']);
	});

	/**
	 * The flags that shape an output flag's file are refused with the configured exports, which declare
	 * their own: applying them to some entries, or ignoring them, would both surprise someone.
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

		await expect(runConfigured(config)).rejects.toBeInstanceOf(ConfiguredExportError);
		expect(writtenFiles()).toEqual({});

		const written = await runConfigured(config, {environmentName: 'staging'});
		expect(written).toEqual(['web/contracts.ts', 'web/schema.txt', 'scripts/current.json']);
		expect(JSON.parse(fs.readFileSync(path.join(tmpDir, 'scripts', 'current.json'), 'utf-8')).name).toBe('staging');
	});
});
