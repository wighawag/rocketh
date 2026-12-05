/**
 * `--out <path>` and `--named-exports`: the format vocabulary the deploy commands will share.
 *
 * The EXTENSION of an `--out` path picks the object form (`.ts` a default export `as const`, `.js`
 * a default export with its `.d.ts`, `.json` plain JSON), and `--named-exports` turns a `.ts` /
 * `.js` path into one named export per deployment. They are not new formats: each pins byte for
 * byte to the flag it stands for (`--ts`, `--js`, `--json`, `--tsm`, `--jsm`), which keep working.
 *
 * The writer itself lives in `@rocketh/node`; this package re-exports it, so the first block pins
 * that an existing importer still finds the very same classes here.
 */
import {describe, it, expect, beforeEach, afterEach, beforeAll, afterAll} from 'vitest';
import * as exportPackage from '../src/index.js';
import {InvalidExportPathError, InvalidModuleExportNameError, run} from '../src/index.js';
import * as nodePackage from '@rocketh/node';
import {resolveConfig} from 'rocketh';
import type {ResolvedUserConfig} from '@rocketh/core/types';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {execFileSync, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const ENV_NAME = 'testenv';

let tmpDir: string;
let deploymentsDir: string;
let config: ResolvedUserConfig;

function writeDeployment(name: string, content: Record<string, unknown>) {
	fs.writeFileSync(path.join(deploymentsDir, ENV_NAME, `${name}.json`), JSON.stringify(content));
}

function bytes(file: string): Buffer {
	return fs.readFileSync(file);
}

/** Everything written under the temp folder, other than the deployments. */
function writtenFiles(): string[] {
	return fs.readdirSync(tmpDir).filter((entry) => entry !== 'deployments');
}

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-export-out-'));
	deploymentsDir = path.join(tmpDir, 'deployments');
	fs.mkdirSync(path.join(deploymentsDir, ENV_NAME), {recursive: true});
	fs.writeFileSync(
		path.join(deploymentsDir, ENV_NAME, '.chain'),
		JSON.stringify({chainId: '31337', genesisHash: '0x' + '42'.padStart(64, '0')}),
	);
	writeDeployment('Token', {
		abi: [{type: 'function', name: 'getValue', inputs: [], outputs: [{type: 'uint256'}], stateMutability: 'view'}],
		address: '0x' + 'a'.repeat(40),
		receipt: {blockNumber: '0x10'},
	});
	writeDeployment('Vault', {abi: [], address: '0x' + 'b'.repeat(40)});

	config = resolveConfig({
		deployments: deploymentsDir,
		chains: {
			[31337]: {
				info: {
					id: 31337,
					name: 'hardhat',
					nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
					rpcUrls: {default: {http: ['http://localhost:8545']}},
				},
			},
		},
	});
});

afterEach(() => {
	fs.rmSync(tmpDir, {recursive: true, force: true});
});

describe('@rocketh/export - the writer moved to @rocketh/node, the public API did not change', () => {
	it('re-exports the very same error classes as @rocketh/node', () => {
		// Same CLASS, not a look-alike: an importer's `instanceof` against either package must hold.
		expect(exportPackage.ExportError).toBe(nodePackage.ExportError);
		expect(exportPackage.NoOutputPathError).toBe(nodePackage.NoOutputPathError);
		expect(exportPackage.InvalidDevChainNameError).toBe(nodePackage.InvalidDevChainNameError);
		expect(exportPackage.NoDeploymentsError).toBe(nodePackage.NoDeploymentsError);
		expect(exportPackage.InvalidModuleExportNameError).toBe(nodePackage.InvalidModuleExportNameError);
		expect(exportPackage.OnChainVerificationError).toBe(nodePackage.OnChainVerificationError);
		expect(exportPackage.InvalidExportPathError).toBe(nodePackage.InvalidExportPathError);
	});

	it('keeps run and logger', () => {
		expect(typeof exportPackage.run).toBe('function');
		expect(exportPackage.logger).toBeDefined();
	});

	it('checks the module names before writing ANY output, the object ones included', async () => {
		// Before the move, `--ts` / `--js` / `--json` were written first and the module check came
		//  after, so a refused export still replaced the object files.
		writeDeployment('Token-V2', {abi: [], address: '0x' + 'c'.repeat(40)});
		const tsFile = path.join(tmpDir, 'object.ts');
		const tsmFile = path.join(tmpDir, 'module.ts');

		const error = await run(config, ENV_NAME, {tots: [tsFile], totsm: [tsmFile]}).catch((err) => err);

		expect(error).toBeInstanceOf(InvalidModuleExportNameError);
		expect(writtenFiles()).toEqual([]);
	});
});

describe('@rocketh/export - run with out and namedExports', () => {
	it('writes for a .ts path byte for byte what tots writes', async () => {
		await run(config, ENV_NAME, {out: [path.join(tmpDir, 'out.ts')], tots: [path.join(tmpDir, 'legacy.ts')]});
		expect(bytes(path.join(tmpDir, 'out.ts')).equals(bytes(path.join(tmpDir, 'legacy.ts')))).toBe(true);
	});

	it('writes for a .js path (and its .d.ts) byte for byte what tojs writes', async () => {
		await run(config, ENV_NAME, {out: [path.join(tmpDir, 'out.js')], tojs: [path.join(tmpDir, 'legacy.js')]});
		expect(bytes(path.join(tmpDir, 'out.js')).equals(bytes(path.join(tmpDir, 'legacy.js')))).toBe(true);
		expect(bytes(path.join(tmpDir, 'out.d.ts')).equals(bytes(path.join(tmpDir, 'legacy.d.ts')))).toBe(true);
	});

	it('writes for a .json path byte for byte what tojson writes', async () => {
		await run(config, ENV_NAME, {out: [path.join(tmpDir, 'out.json')], tojson: [path.join(tmpDir, 'legacy.json')]});
		expect(bytes(path.join(tmpDir, 'out.json')).equals(bytes(path.join(tmpDir, 'legacy.json')))).toBe(true);
	});

	it('writes with namedExports what totsm and tojsm write', async () => {
		await run(config, ENV_NAME, {
			out: [path.join(tmpDir, 'out.ts'), path.join(tmpDir, 'out.js')],
			namedExports: true,
		});
		await run(config, ENV_NAME, {totsm: [path.join(tmpDir, 'legacy.ts')], tojsm: [path.join(tmpDir, 'legacy.js')]});

		expect(bytes(path.join(tmpDir, 'out.ts')).equals(bytes(path.join(tmpDir, 'legacy.ts')))).toBe(true);
		expect(bytes(path.join(tmpDir, 'out.js')).equals(bytes(path.join(tmpDir, 'legacy.js')))).toBe(true);
		expect(fs.readFileSync(path.join(tmpDir, 'out.ts'), 'utf-8')).toContain('export const Token');
	});

	it('gives each of several paths its own format, by extension', async () => {
		await run(config, ENV_NAME, {
			out: [path.join(tmpDir, 'a.ts'), path.join(tmpDir, 'b.json'), path.join(tmpDir, 'c.js')],
		});
		await run(config, ENV_NAME, {
			tots: [path.join(tmpDir, 'ref.ts')],
			tojson: [path.join(tmpDir, 'ref.json')],
			tojs: [path.join(tmpDir, 'ref.js')],
		});

		expect(bytes(path.join(tmpDir, 'a.ts')).equals(bytes(path.join(tmpDir, 'ref.ts')))).toBe(true);
		expect(bytes(path.join(tmpDir, 'b.json')).equals(bytes(path.join(tmpDir, 'ref.json')))).toBe(true);
		expect(bytes(path.join(tmpDir, 'c.js')).equals(bytes(path.join(tmpDir, 'ref.js')))).toBe(true);
	});

	it('refuses an unknown extension and writes nothing, the other paths included', async () => {
		const error = await run(config, ENV_NAME, {
			out: [path.join(tmpDir, 'a.ts'), path.join(tmpDir, 'b.mjs')],
		}).catch((err) => err);

		expect(error).toBeInstanceOf(InvalidExportPathError);
		expect(error.reason).toBe('unknown-extension');
		expect(writtenFiles()).toEqual([]);
	});

	it('refuses namedExports with a .json path and writes nothing', async () => {
		const error = await run(config, ENV_NAME, {
			out: [path.join(tmpDir, 'a.ts'), path.join(tmpDir, 'b.json')],
			namedExports: true,
		}).catch((err) => err);

		expect(error).toBeInstanceOf(InvalidExportPathError);
		expect(error.reason).toBe('named-exports-with-json');
		expect(writtenFiles()).toEqual([]);
	});

	it('refuses namedExports without an out path, rather than silently ignoring it', async () => {
		const error = await run(config, ENV_NAME, {
			tots: [path.join(tmpDir, 'a.ts')],
			namedExports: true,
		}).catch((err) => err);

		expect(error).toBeInstanceOf(InvalidExportPathError);
		expect(error.reason).toBe('named-exports-without-paths');
		expect(writtenFiles()).toEqual([]);
	});
});

describe('@rocketh/export - the CLI with --out and --named-exports', () => {
	const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	// Its own folder, not export.test.ts's: the two files may run in parallel and each removes its own.
	const cliBuildDir = path.join(packageDir, '.cli-build-for-out-test');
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
		return spawnSync(
			process.execPath,
			[path.join(cliBuildDir, 'cli.js'), '-e', ENV_NAME, '-d', deploymentsDir, ...args],
			{
				cwd: tmpDir,
				encoding: 'utf-8',
			},
		);
	}

	it('--out x.ts,x.js,x.json writes what --ts, --js and --json write', () => {
		const out = runCLI(['--out', ['o.ts', 'o.js', 'o.json'].map((f) => path.join(tmpDir, f)).join(',')]);
		const legacy = runCLI([
			'--ts',
			path.join(tmpDir, 'l.ts'),
			'--js',
			path.join(tmpDir, 'l.js'),
			'--json',
			path.join(tmpDir, 'l.json'),
		]);

		expect(out.stderr).toBe('');
		expect(out.status).toBe(0);
		expect(legacy.status).toBe(0);
		for (const [a, b] of [
			['o.ts', 'l.ts'],
			['o.js', 'l.js'],
			['o.d.ts', 'l.d.ts'],
			['o.json', 'l.json'],
		]) {
			expect(bytes(path.join(tmpDir, a)).equals(bytes(path.join(tmpDir, b)))).toBe(true);
		}
	});

	it('--out x.ts,x.js --named-exports writes what --tsm and --jsm write', () => {
		const out = runCLI(['--out', `${path.join(tmpDir, 'o.ts')},${path.join(tmpDir, 'o.js')}`, '--named-exports']);
		const legacy = runCLI(['--tsm', path.join(tmpDir, 'l.ts'), '--jsm', path.join(tmpDir, 'l.js')]);

		expect(out.stderr).toBe('');
		expect(out.status).toBe(0);
		expect(legacy.status).toBe(0);
		expect(bytes(path.join(tmpDir, 'o.ts')).equals(bytes(path.join(tmpDir, 'l.ts')))).toBe(true);
		expect(bytes(path.join(tmpDir, 'o.js')).equals(bytes(path.join(tmpDir, 'l.js')))).toBe(true);
	});

	it('refuses --named-exports with a .json path: exit 1, a message, nothing written', () => {
		const result = runCLI(['--out', path.join(tmpDir, 'o.json'), '--named-exports']);

		expect(result.status).toBe(1);
		expect(result.stdout).toBe('');
		expect(result.stderr).toContain('--named-exports');
		expect(result.stderr).toContain('o.json');
		expect(result.stderr).not.toContain('    at ');
		expect(writtenFiles()).toEqual([]);
	});

	it('refuses an unknown extension: exit 1, a message naming the accepted ones, nothing written', () => {
		const result = runCLI(['--out', `${path.join(tmpDir, 'o.ts')},${path.join(tmpDir, 'o.txt')}`]);

		expect(result.status).toBe(1);
		expect(result.stdout).toBe('');
		expect(result.stderr).toContain('o.txt');
		expect(result.stderr).toContain('.ts, .js, .json');
		expect(result.stderr).not.toContain('    at ');
		expect(writtenFiles()).toEqual([]);
	});
});
