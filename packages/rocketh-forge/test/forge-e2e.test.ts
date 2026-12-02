import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {spawn, spawnSync, type SpawnSyncReturns} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * End to end, with the real tools: `forge` compiles and tests the demo project in `demo/` (a plain
 * contract, a deterministic deployment, a proxy and a diamond), `rocketh-forge artifacts` generates
 * its typed artifacts, `rocketh-forge solidity` runs its deploy scripts on anvil to make the fixture
 * and generates the accessors, and `forge test` runs the demo's Solidity tests against them.
 *
 * It needs Foundry (`forge` and `anvil`) and a built package (`pnpm build`), so it only runs when
 * ROCKETH_FORGE_E2E=1 (`pnpm test:forge`), which CI sets after installing Foundry.
 */
const enabled = process.env.ROCKETH_FORGE_E2E === '1';

const packageFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(packageFolder, 'dist', 'cli.js');
const rockethBin = path.join(packageFolder, 'node_modules', '.bin', 'rocketh');

type Result = {status: number | null; output: string};

function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): Result {
	const result: SpawnSyncReturns<string> = spawnSync(command, args, {
		cwd,
		env: {...process.env, ...env},
		encoding: 'utf8',
		timeout: 300_000,
	});
	return {status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}`};
}

function expectSuccess(result: Result) {
	if (result.status !== 0) {
		throw new Error(`command failed (${result.status}):\n${result.output}`);
	}
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
		});
	});
}

describe.skipIf(!enabled)('rocketh-forge, end to end with forge and anvil', () => {
	const project = path.join(packageFolder, '.e2e', `run-${process.pid}`);

	beforeAll(() => {
		// inside the package, so the demo's imports (`rocketh`, `@rocketh/deploy`, ...) resolve to the
		//  package's own dependencies, the workspace's packages
		fs.rmSync(project, {recursive: true, force: true});
		fs.mkdirSync(path.dirname(project), {recursive: true});
		fs.cpSync(path.join(packageFolder, 'demo'), project, {
			recursive: true,
			filter: (src) => !/[\\/](out|cache|generated|deployments)([\\/]|$)/.test(path.relative(packageFolder, src)),
		});
	});

	afterAll(() => {
		fs.rmSync(project, {recursive: true, force: true});
	});

	const generate = () => {
		// the tests import the generated Solidity, so the first build skips them
		expectSuccess(run('forge', ['build', '--skip', 'test'], project));
		expectSuccess(run('node', [cli, 'artifacts'], project));
		expectSuccess(run('node', [cli, 'solidity', '--log-level', 'warn'], project));
	};

	it('forge test reads the fixture, typed', () => {
		generate();
		expect(fs.existsSync(path.join(project, 'generated', 'artifacts', 'index.js'))).toBe(true);
		const result = run('forge', ['test'], project);
		expectSuccess(result);
		expect(result.output).toMatch(/6 passed; 0 failed/);
	}, 600_000);

	it('a contract changed since the fixture was made fails setUp() with the regeneration command', () => {
		const source = path.join(project, 'src', 'Counter.sol');
		const original = fs.readFileSync(source, 'utf8');
		try {
			fs.writeFileSync(
				source,
				original.replace(
					/\}\s*$/,
					'\n    function version() external pure returns (uint256) {\n        return 2;\n    }\n}\n',
				),
			);
			const result = run('forge', ['test'], project);
			expect(result.status).not.toBe(0);
			expect(result.output).toContain('rocketh: the fixture is stale, src/Counter.sol:Counter changed');
			expect(result.output).toContain('rocketh-forge solidity');
		} finally {
			fs.writeFileSync(source, original);
		}
	}, 600_000);

	it('the accessors read the records of the environment on the current chain, or the one ROCKETH_ENVIRONMENT names', async () => {
		generate();
		const port = await freePort();
		const url = `http://127.0.0.1:${port}`;
		const anvil = spawn('anvil', ['--port', String(port), '--chain-id', '1337', '--silent'], {stdio: 'ignore'});
		try {
			for (let i = 0; i < 100; i++) {
				const answer = await fetch(url, {
					method: 'POST',
					headers: {'content-type': 'application/json'},
					body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: []}),
				}).catch(() => undefined);
				if (answer?.ok) {
					break;
				}
				await new Promise((r) => setTimeout(r, 100));
			}
			// deploy to the "network" with the rocketh command, which saves deployments/devnet/
			expectSuccess(run(rockethBin, ['-e', 'devnet', '--skip-prompts'], project, {DEVNET_RPC_URL: url}));
			expect(fs.existsSync(path.join(project, 'deployments', 'devnet', 'Counter.json'))).toBe(true);
			expectSuccess(run('node', [cli, 'solidity', '--log-level', 'warn'], project));

			// on a fork of chain 1337, without ROCKETH_ENVIRONMENT: the environment whose records are on 1337
			const byChain = run('forge', ['test', '--fork-url', url], project, {EXPECTED_ROCKETH_ENVIRONMENT: 'devnet'});
			expectSuccess(byChain);
			expect(byChain.output).toMatch(/6 passed; 0 failed/);

			// named explicitly
			const named = run('forge', ['test', '--fork-url', url], project, {
				ROCKETH_ENVIRONMENT: 'devnet',
				EXPECTED_ROCKETH_ENVIRONMENT: 'devnet',
			});
			expectSuccess(named);

			// named, but on another chain: refused
			const mismatch = run('forge', ['test'], project, {ROCKETH_ENVIRONMENT: 'devnet'});
			expect(mismatch.status).not.toBe(0);
			expect(mismatch.output).toContain('whose deployments are on chain 1337, but the current chain is 31337');
		} finally {
			anvil.kill('SIGTERM');
		}
	}, 600_000);

	it('a renamed deployment fails compilation of the tests that use it', () => {
		const script = path.join(project, 'deploy', '001_deploy.ts');
		const original = fs.readFileSync(script, 'utf8');
		try {
			fs.writeFileSync(script, original.replace("deploy('Counter',", "deploy('RenamedCounter',"));
			fs.rmSync(path.join(project, 'deployments'), {recursive: true, force: true});
			generate();
			const result = run('forge', ['build'], project);
			expect(result.status).not.toBe(0);
			expect(result.output).toMatch(/Member "Counter" not found/);
		} finally {
			fs.writeFileSync(script, original);
		}
	}, 600_000);
});
