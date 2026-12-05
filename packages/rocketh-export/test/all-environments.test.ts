/**
 * `rocketh-export --all`: every environment in one file, keyed by chain id, then by environment
 * name (ADR 0024).
 *
 * A frontend reads the connected chain's entries with `deployments[chainId]`, and lists the
 * environments one chain carries (a staging and a production on one testnet) with
 * `Object.values(deployments[chainId])`. Each entry is exactly what the single-environment export
 * writes for that environment, so a consumer that already reads one export reads an entry the same
 * way.
 *
 * Every output goes to a temp folder.
 */
import {describe, it, expect, beforeEach, afterEach, beforeAll, afterAll} from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {execFileSync, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolveConfig} from 'rocketh';
import type {ResolvedUserConfig} from '@rocketh/core/types';
import {exportAllDeployments, collectAllDeployments} from '@rocketh/node';
import type {EIP1193CoreProvider} from 'eip-1193';
import {InvalidExportPathError, NoDeploymentsError, NoOutputPathError, run, runAll} from '../src/index.js';

const SEPOLIA = 11155111;
const LOCAL = 31337;
const GENESIS_HASH = `0x${'4'.repeat(64)}`;

let tmpDir: string;
let deploymentsDir: string;
let config: ResolvedUserConfig;

function record(env: string, chainId: number, contracts: Record<string, string>) {
	fs.mkdirSync(path.join(deploymentsDir, env), {recursive: true});
	fs.writeFileSync(
		path.join(deploymentsDir, env, '.chain'),
		JSON.stringify({chainId: String(chainId), genesisHash: GENESIS_HASH}),
	);
	for (const [name, address] of Object.entries(contracts)) {
		fs.writeFileSync(
			path.join(deploymentsDir, env, `${name}.json`),
			JSON.stringify({
				abi: [{type: 'function', name: 'value', inputs: [], outputs: [{type: 'uint256'}], stateMutability: 'view'}],
				address,
				receipt: {blockNumber: '0x10'},
			}),
		);
	}
}

const address = (c: string) => `0x${c.repeat(40)}`;

/** Everything written under the temp folder, other than the deployments. */
function writtenFiles(): string[] {
	return fs.readdirSync(tmpDir).filter((entry) => entry !== 'deployments');
}

function makeConfig(): ResolvedUserConfig {
	return resolveConfig({
		deployments: deploymentsDir,
		chains: {
			[SEPOLIA]: {
				info: {
					id: SEPOLIA,
					name: 'Sepolia',
					nativeCurrency: {name: 'Sepolia Ether', symbol: 'ETH', decimals: 18},
					rpcUrls: {default: {http: ['https://sepolia.example']}},
				},
				rpcUrl: 'https://sepolia.example',
			},
			[LOCAL]: {
				info: {
					id: LOCAL,
					name: 'Localhost',
					nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
					rpcUrls: {default: {http: ['http://127.0.0.1:8545']}},
				},
				rpcUrl: 'http://127.0.0.1:8545',
			},
		},
	});
}

/** Two environments on Sepolia, one on a local chain, and folders that must be skipped. */
function writeFixture() {
	record('staging', SEPOLIA, {Token: address('a'), Vault: address('b')});
	record('production', SEPOLIA, {Token: address('c')});
	record('localhost', LOCAL, {Token: address('d')});
	// A dot folder, even holding a record, is not an environment.
	record('.hidden', SEPOLIA, {Token: address('e')});
	// A folder with no deployment: only a run-once script's `.migrations.json`, and no `.chain`
	//  (loading it as an environment would fail for the missing `.chain`).
	fs.mkdirSync(path.join(deploymentsDir, 'migrations-only'), {recursive: true});
	fs.writeFileSync(path.join(deploymentsDir, 'migrations-only', '.migrations.json'), JSON.stringify({init: 1}));
	// An empty folder, and a dotfile at the top level.
	fs.mkdirSync(path.join(deploymentsDir, 'empty'), {recursive: true});
	fs.writeFileSync(path.join(deploymentsDir, '.DS_Store'), '');
}

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-export-all-'));
	deploymentsDir = path.join(tmpDir, 'deployments');
	fs.mkdirSync(deploymentsDir, {recursive: true});
	config = makeConfig();
});

afterEach(() => {
	fs.rmSync(tmpDir, {recursive: true, force: true});
});

/** What the single-environment `--json` export writes for `env`. */
async function singleExport(env: string): Promise<unknown> {
	const file = path.join(tmpDir, `single-${env}.json`);
	await run(config, env, {tojson: [file]});
	const content = JSON.parse(fs.readFileSync(file, 'utf-8'));
	fs.rmSync(file);
	return content;
}

describe('@rocketh/export - runAll', () => {
	it('keys every environment by chain id, then by name, each entry what the single export writes', async () => {
		writeFixture();
		const file = path.join(tmpDir, 'all.json');

		await runAll(config, {out: [file]});
		const all = JSON.parse(fs.readFileSync(file, 'utf-8'));

		expect(Object.keys(all)).toEqual([String(LOCAL), String(SEPOLIA)]);
		expect(Object.keys(all[SEPOLIA]).sort()).toEqual(['production', 'staging']);
		expect(Object.keys(all[LOCAL])).toEqual(['localhost']);
		for (const [chainId, env] of [
			[SEPOLIA, 'staging'],
			[SEPOLIA, 'production'],
			[LOCAL, 'localhost'],
		] as const) {
			expect(all[chainId][env]).toEqual(await singleExport(env));
		}
	});

	it('returns the keyed object it wrote, and collectAllDeployments builds the same without writing', async () => {
		writeFixture();
		const file = path.join(tmpDir, 'all.json');

		const written = await runAll(config, {out: [file]});
		const collected = await collectAllDeployments(config);

		expect(JSON.parse(JSON.stringify(collected))).toEqual(JSON.parse(fs.readFileSync(file, 'utf-8')));
		expect(JSON.parse(JSON.stringify(written))).toEqual(JSON.parse(JSON.stringify(collected)));
		expect(collected[String(SEPOLIA)].staging.contracts.Token.address).toBe(address('a'));
	});

	it('skips dot folders and folders with no deployment', async () => {
		writeFixture();
		const all = await collectAllDeployments(config);
		const names = Object.values(all).flatMap((byEnv) => Object.keys(byEnv));

		expect(names.sort()).toEqual(['localhost', 'production', 'staging']);
	});

	it('is a NoDeploymentsError when no environment holds a deployment, and writes nothing', async () => {
		fs.mkdirSync(path.join(deploymentsDir, 'empty'), {recursive: true});
		fs.mkdirSync(path.join(deploymentsDir, 'migrations-only'), {recursive: true});
		fs.writeFileSync(path.join(deploymentsDir, 'migrations-only', '.migrations.json'), '{}');

		const error = await runAll(config, {out: [path.join(tmpDir, 'all.ts')]}).catch((err) => err);

		expect(error).toBeInstanceOf(NoDeploymentsError);
		expect(error.reason).toBe('no-records');
		expect(error.environmentName).toBe('');
		expect(error.environmentPath).toBe(path.resolve(deploymentsDir));
		expect(error.message).toContain('empty, migrations-only');
		expect(writtenFiles()).toEqual([]);
	});

	it('is a NoDeploymentsError (missing-folder) when the deployments folder does not exist', async () => {
		fs.rmSync(deploymentsDir, {recursive: true});

		const error = await runAll(config, {out: [path.join(tmpDir, 'all.json')]}).catch((err) => err);

		expect(error).toBeInstanceOf(NoDeploymentsError);
		expect(error.reason).toBe('missing-folder');
		expect(writtenFiles()).toEqual([]);
	});

	it('refuses every named-export form before reading or writing anything', async () => {
		writeFixture();
		for (const options of [
			{out: [path.join(tmpDir, 'all.ts')], namedExports: true},
			{totsm: [path.join(tmpDir, 'all.ts')]},
			{tojsm: [path.join(tmpDir, 'all.js')]},
		]) {
			const error = await runAll(config, options).catch((err) => err);
			expect(error).toBeInstanceOf(InvalidExportPathError);
			expect(error.reason).toBe('named-exports-with-all');
		}
		expect(writtenFiles()).toEqual([]);
	});

	it('refuses an export with no output path', async () => {
		writeFixture();
		const error = await runAll(config, {}).catch((err) => err);
		expect(error).toBeInstanceOf(NoOutputPathError);
		expect(error.message).toContain('--all');
	});

	it('verifies each environment against its own chain before writing anything', async () => {
		writeFixture();
		const asked: string[] = [];
		const connectProvider = (endpoint: string): EIP1193CoreProvider => {
			asked.push(endpoint);
			const chainId = endpoint.includes('sepolia') ? SEPOLIA : LOCAL;
			return {
				request: async ({method}: {method: string}) => {
					if (method === 'eth_chainId') return `0x${chainId.toString(16)}`;
					if (method === 'eth_getCode') return '0x60016000';
					throw new Error(`unexpected ${method}`);
				},
			} as unknown as EIP1193CoreProvider;
		};
		const file = path.join(tmpDir, 'all.json');

		await exportAllDeployments(config, {out: [file], verify: true, connectProvider});

		expect(asked.sort()).toEqual(['http://127.0.0.1:8545', 'https://sepolia.example', 'https://sepolia.example']);
		expect(fs.existsSync(file)).toBe(true);
	});

	it('writes nothing when one environment fails the verify', async () => {
		writeFixture();
		const connectProvider = (endpoint: string): EIP1193CoreProvider =>
			({
				request: async ({method}: {method: string}) => {
					if (method === 'eth_chainId') return `0x${(endpoint.includes('sepolia') ? SEPOLIA : LOCAL).toString(16)}`;
					// The local chain was reset: nothing at the recorded address.
					return endpoint.includes('sepolia') ? '0x6001' : '0x';
				},
			}) as unknown as EIP1193CoreProvider;

		const error = await exportAllDeployments(config, {
			out: [path.join(tmpDir, 'all.json')],
			verify: true,
			connectProvider,
		}).catch((err) => err);

		expect(error.name).toBe('OnChainVerificationError');
		expect(error.environmentName).toBe('localhost');
		expect(writtenFiles()).toEqual([]);
	});
});

describe('@rocketh/export - the CLI with --all', () => {
	const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
	// Its own folder: the test files may run in parallel and each removes its own.
	const cliBuildDir = path.join(packageDir, '.cli-build-for-all-test');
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
		return spawnSync(process.execPath, [path.join(cliBuildDir, 'cli.js'), '-d', deploymentsDir, ...args], {
			cwd: tmpDir,
			encoding: 'utf-8',
		});
	}

	/** The object a generated `.ts` export holds, read back from between `= ` and ` as const;`. */
	function readTsExport(file: string): Record<string, Record<string, unknown>> {
		const content = fs.readFileSync(file, 'utf-8');
		const start = content.indexOf('const _deployments = ') + 'const _deployments = '.length;
		const end = content.indexOf(' as const;\n', start);
		return JSON.parse(content.slice(start, end));
	}

	it('--all --out all.ts writes the keyed object as const, each entry what -e <env> --json writes, and it typechecks', () => {
		writeFixture();
		const allFile = path.join(tmpDir, 'all.ts');

		const result = runCLI(['--all', '--out', allFile]);
		expect(result.stderr).toBe('');
		expect(result.status).toBe(0);

		const all = readTsExport(allFile);
		for (const [chainId, env] of [
			[SEPOLIA, 'staging'],
			[SEPOLIA, 'production'],
			[LOCAL, 'localhost'],
		] as const) {
			const jsonFile = path.join(tmpDir, `${env}.json`);
			expect(runCLI(['-e', env, '--json', jsonFile]).status).toBe(0);
			expect(all[chainId][env]).toEqual(JSON.parse(fs.readFileSync(jsonFile, 'utf-8')));
		}

		// The keyed shape gives a consumer the literal types directly: `deployments[chainId].<env>`.
		fs.writeFileSync(
			path.join(tmpDir, 'consumer.ts'),
			[
				`import deployments from './all.js';`,
				`const token: '${address('a')}' = deployments[${SEPOLIA}].staging.contracts.Token.address;`,
				`const names: string[] = Object.values(deployments[${SEPOLIA}]).map((entry) => entry.name);`,
				`const chainId: ${LOCAL} = deployments[${LOCAL}].localhost.chain.id;`,
				`// the chain is widened as in a single export: an endpoint can be injected at run time`,
				`deployments[${SEPOLIA}].production.chain.rpcUrls.default = {http: ['https://other.example']};`,
				`export {token, names, chainId};`,
			].join('\n'),
		);
		fs.writeFileSync(
			path.join(tmpDir, 'tsconfig.json'),
			JSON.stringify({
				compilerOptions: {
					strict: true,
					noEmit: true,
					module: 'NodeNext',
					moduleResolution: 'NodeNext',
					target: 'ESNext',
					skipLibCheck: true,
					types: [],
				},
				files: ['consumer.ts', 'all.ts'],
			}),
		);
		const tsc = spawnSync(process.execPath, [TSC, '-p', path.join(tmpDir, 'tsconfig.json')], {encoding: 'utf-8'});
		expect(tsc.stdout + tsc.stderr).toBe('');
		expect(tsc.status).toBe(0);
	}, 60_000);

	it('--all --out all.js,all.json writes the same object in each form', () => {
		writeFixture();
		const result = runCLI(['--all', '--out', `${path.join(tmpDir, 'all.js')},${path.join(tmpDir, 'all.json')}`]);

		expect(result.status).toBe(0);
		const json = JSON.parse(fs.readFileSync(path.join(tmpDir, 'all.json'), 'utf-8'));
		const js = fs.readFileSync(path.join(tmpDir, 'all.js'), 'utf-8');
		expect(js).toContain('export default /** @type {const} **/ (');
		expect(fs.readFileSync(path.join(tmpDir, 'all.d.ts'), 'utf-8')).toContain('WidenDeploymentsByChain<_Deployments>');
		expect(Object.keys(json[SEPOLIA]).sort()).toEqual(['production', 'staging']);
	});

	it('refuses neither -e nor --all, with a message', () => {
		writeFixture();
		const result = runCLI(['--out', path.join(tmpDir, 'all.ts')]);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain('-e <environment>');
		expect(result.stderr).toContain('--all');
		expect(writtenFiles()).toEqual([]);
	});

	it('refuses -e together with --all, with a message', () => {
		writeFixture();
		const result = runCLI(['--all', '-e', 'staging', '--out', path.join(tmpDir, 'all.ts')]);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain('--all');
		expect(result.stderr).toContain('staging');
		expect(writtenFiles()).toEqual([]);
	});

	it('still exports one environment with -e alone', () => {
		writeFixture();
		const result = runCLI(['-e', 'staging', '--out', path.join(tmpDir, 'one.json')]);

		expect(result.status).toBe(0);
		expect(JSON.parse(fs.readFileSync(path.join(tmpDir, 'one.json'), 'utf-8')).name).toBe('staging');
	});

	for (const args of [
		['--out', 'all.ts', '--named-exports'],
		['--tsm', 'all.ts'],
		['--jsm', 'all.js'],
	]) {
		it(`refuses --all with ${args.filter((a) => a.startsWith('--')).join(' ')} before writing`, () => {
			writeFixture();
			const result = runCLI(['--all', ...args.map((a) => (a.startsWith('--') ? a : path.join(tmpDir, a)))]);

			expect(result.status).toBe(1);
			expect(result.stdout).toBe('');
			expect(result.stderr).toContain('--all');
			expect(result.stderr).not.toContain('    at ');
			expect(writtenFiles()).toEqual([]);
		});
	}

	it('--all with no deployment anywhere exits 1 with a message, and writes no file', () => {
		fs.mkdirSync(path.join(deploymentsDir, 'empty'), {recursive: true});
		const result = runCLI(['--all', '--out', path.join(tmpDir, 'all.ts')]);

		expect(result.status).toBe(1);
		expect(result.stderr).toContain('no deployments to export for any environment');
		expect(result.stderr).not.toContain('    at ');
		expect(writtenFiles()).toEqual([]);
	});
});
