import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {spawn, spawnSync, type SpawnSyncReturns} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * End to end, with the real tools: `forge` compiles and tests the demo project in `demo/` (a plain
 * contract, a deterministic deployment, a proxy, a diamond, a library linked into a contract, and a
 * contract pinned to another solc version), `rocketh-forge artifacts` generates
 * its typed artifacts, `rocketh-forge solidity` runs its deploy scripts on anvil to make the fixture
 * and generates the accessors, and `forge test` runs the demo's Solidity tests against them
 * (`vm.prank` and `vm.expectRevert` on a call made through an accessor among them).
 *
 * It needs Foundry (`forge` and `anvil`) and a built package (`pnpm build`), so it only runs when
 * ROCKETH_FORGE_E2E=1 (`pnpm test:forge`), which CI sets after installing Foundry.
 */
const enabled = process.env.ROCKETH_FORGE_E2E === '1';

const packageFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(packageFolder, 'dist', 'cli.js');
// the `rocketh` command of @rocketh/node, run with node: pnpm does not link node_modules/.bin/rocketh when
//  it installs before @rocketh/node is built (as CI does), and @rocketh/node does not export its package.json
const rockethNodeFolder = path.join(packageFolder, 'node_modules', '@rocketh', 'node');
const rockethCli = path.join(
	rockethNodeFolder,
	(JSON.parse(fs.readFileSync(path.join(rockethNodeFolder, 'package.json'), 'utf8')) as {bin: {rocketh: string}}).bin
		.rocketh,
);
// anvil's first default account, which the demo's script broadcasts from
const ANVIL_PRIVATE_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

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

async function startAnvil(chainId: number): Promise<{url: string; stop: () => void}> {
	const port = await freePort();
	const url = `http://127.0.0.1:${port}`;
	const anvil = spawn('anvil', ['--port', String(port), '--chain-id', String(chainId), '--silent'], {stdio: 'ignore'});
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
	return {url, stop: () => anvil.kill('SIGTERM')};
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
			filter: (src) =>
				!/[\\/](out|cache|generated|deployments|broadcast)([\\/]|$)/.test(path.relative(packageFolder, src)),
		});
	});

	afterAll(() => {
		fs.rmSync(project, {recursive: true, force: true});
	});

	// options given on purpose (with their default values), for the stale fixture's message to repeat
	const generate = (): Result => {
		// the tests and the script import the generated Solidity, so the first build skips them
		expectSuccess(run('forge', ['build', '--skip', 'test', '--skip', 'script'], project));
		expectSuccess(run('node', [cli, 'artifacts', '--output', 'generated'], project));
		const solidity = run('node', [cli, 'solidity', '--deployments', 'deployments'], project);
		expectSuccess(solidity);
		return solidity;
	};

	it('forge test reads the fixture, typed', () => {
		const generation = generate();
		// the deployment's progress only with --verbose
		expect(generation.output).not.toContain('Deploying Counter');
		expect(generation.output).toContain('Solidity accessors for');
		expect(fs.existsSync(path.join(project, 'generated', 'artifacts', 'index.js'))).toBe(true);
		const result = run('forge', ['test'], project);
		expectSuccess(result);
		expect(result.output).toMatch(/10 passed; 0 failed/);

		// named explicitly
		const named = run('forge', ['test'], project, {ROCKETH_ENVIRONMENT: 'fixture'});
		expectSuccess(named);
		expect(named.output).toMatch(/10 passed; 0 failed/);

		// a forge script that does not broadcast reads the fixture too
		expectSuccess(run('forge', ['script', 'script/ReadDeployments.s.sol'], project));

		const verbose = run('node', [cli, 'solidity', '--deployments', 'deployments', '--verbose'], project);
		expectSuccess(verbose);
		expect(verbose.output).toContain('Deploying Counter');
	}, 600_000);

	it('forge test reads a fixture made on the in-process chain of @rocketh/node, instead of anvil', () => {
		const script = path.join(project, 'in-process-fixture.mjs');
		fs.writeFileSync(
			script,
			`import {createInProcessChain} from '@rocketh/node/in-process-chain';
import {generateSolidity} from ${JSON.stringify(path.join(packageFolder, 'dist', 'index.js'))};
await generateSolidity({fixtureChain: createInProcessChain});`,
		);
		const allocs = path.join(project, 'generated', 'solidity', 'fixture', 'allocs.json');
		fs.rmSync(allocs);
		try {
			expectSuccess(run('node', [script], project));
			expect(fs.existsSync(allocs)).toBe(true);
			const result = run('forge', ['test'], project);
			expectSuccess(result);
			expect(result.output).toMatch(/10 passed; 0 failed/);
		} finally {
			fs.rmSync(script);
			expectSuccess(run('node', [cli, 'solidity', '--deployments', 'deployments'], project));
		}
	}, 600_000);

	it('forge coverage, which builds without the optimizer, runs on the fixture without calling it stale', () => {
		const result = run('forge', ['coverage', '--report', 'summary'], project);
		expectSuccess(result);
		expect(result.output).toMatch(/10 passed; 0 failed/);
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
			// the commands as they were run, options included
			expect(result.output).toContain(
				'Run `forge build --skip test --skip script && rocketh-forge artifacts --output generated && rocketh-forge solidity --deployments deployments`',
			);
		} finally {
			fs.writeFileSync(source, original);
		}
	}, 600_000);

	it('the accessors read the records of the environment on the current chain, or the one ROCKETH_ENVIRONMENT names', async () => {
		generate();
		const {url, stop} = await startAnvil(1337);
		try {
			// deploy to the "network" with the rocketh command, which saves deployments/devnet/
			expectSuccess(run('node', [rockethCli, '-e', 'devnet', '--skip-prompts'], project, {DEVNET_RPC_URL: url}));
			expect(fs.existsSync(path.join(project, 'deployments', 'devnet', 'Counter.json'))).toBe(true);
			expectSuccess(run('node', [cli, 'solidity', '--log-level', 'warn'], project));

			// on a fork of chain 1337, without ROCKETH_ENVIRONMENT: the environment whose records are on 1337
			const byChain = run('forge', ['test', '--fork-url', url], project, {EXPECTED_ROCKETH_ENVIRONMENT: 'devnet'});
			expectSuccess(byChain);
			expect(byChain.output).toMatch(/10 passed; 0 failed/);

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

			// without read access to deployments/, forge's own error, not "no deployment named"
			const foundryToml = path.join(project, 'foundry.toml');
			const config = fs.readFileSync(foundryToml, 'utf8');
			try {
				fs.writeFileSync(foundryToml, config.replace(', {access = "read", path = "./deployments"}', ''));
				const denied = run('forge', ['test', '--fork-url', url], project);
				expect(denied.status).not.toBe(0);
				expect(denied.output).toContain('is not allowed to be accessed for read operations');
				expect(denied.output).not.toContain('no deployment named');
			} finally {
				fs.writeFileSync(foundryToml, config);
			}
		} finally {
			stop();
		}
	}, 600_000);

	it('an environment deployed after the generation is selected by chain and by ROCKETH_ENVIRONMENT, without regenerating', async () => {
		/**
		 * The chain of each environment is read at test time from its `.chain` file, not baked into
		 * `Deployments.g.sol`: deploying to a new network does not require `rocketh-forge solidity`
		 * again, as long as the deployment names are the ones the accessors were generated for.
		 */
		fs.rmSync(path.join(project, 'deployments'), {recursive: true, force: true});
		generate();
		const {url, stop} = await startAnvil(1337);
		try {
			expectSuccess(run('node', [rockethCli, '-e', 'devnet', '--skip-prompts'], project, {DEVNET_RPC_URL: url}));
			expect(fs.existsSync(path.join(project, 'deployments', 'devnet', '.chain'))).toBe(true);

			const byChain = run('forge', ['test', '--fork-url', url], project, {EXPECTED_ROCKETH_ENVIRONMENT: 'devnet'});
			expectSuccess(byChain);
			expect(byChain.output).toMatch(/10 passed; 0 failed/);

			const named = run('forge', ['test', '--fork-url', url], project, {
				ROCKETH_ENVIRONMENT: 'devnet',
				EXPECTED_ROCKETH_ENVIRONMENT: 'devnet',
			});
			expectSuccess(named);

			const mismatch = run('forge', ['test'], project, {ROCKETH_ENVIRONMENT: 'devnet'});
			expect(mismatch.status).not.toBe(0);
			expect(mismatch.output).toContain('whose deployments are on chain 1337, but the current chain is 31337');
		} finally {
			stop();
		}
	}, 600_000);

	it('two environments on one chain: auto-selection asks for ROCKETH_ENVIRONMENT, and a chain without one says so', async () => {
		const {url, stop} = await startAnvil(1337);
		try {
			fs.rmSync(path.join(project, 'deployments'), {recursive: true, force: true});
			expectSuccess(run('node', [rockethCli, '-e', 'devnet', '--skip-prompts'], project, {DEVNET_RPC_URL: url}));
			fs.cpSync(path.join(project, 'deployments', 'devnet'), path.join(project, 'deployments', 'devnet-copy'), {
				recursive: true,
			});
			const ambiguous = run('forge', ['test', '--fork-url', url], project);
			expect(ambiguous.status).not.toBe(0);
			expect(ambiguous.output).toMatch(
				/the environments (devnet, devnet-copy|devnet-copy, devnet) all have deployments on chain 1337; set ROCKETH_ENVIRONMENT to the one to read/,
			);
			expectSuccess(
				run('forge', ['test', '--fork-url', url], project, {
					ROCKETH_ENVIRONMENT: 'devnet-copy',
					EXPECTED_ROCKETH_ENVIRONMENT: 'devnet-copy',
				}),
			);
		} finally {
			stop();
			fs.rmSync(path.join(project, 'deployments', 'devnet-copy'), {recursive: true, force: true});
		}
		const {url: otherUrl, stop: stopOther} = await startAnvil(4242);
		try {
			const none = run('forge', ['test', '--fork-url', otherUrl], project);
			expect(none.status).not.toBe(0);
			expect(none.output).toContain(
				'rocketh: no environment has deployments on chain 4242; set ROCKETH_ENVIRONMENT to the environment to read',
			);
		} finally {
			stopOther();
		}
	}, 600_000);

	it('a forge script reads the deployments of the network it broadcasts to, and getDeployer() sends no transaction', async () => {
		generate();
		const {url, stop} = await startAnvil(1337);
		try {
			fs.rmSync(path.join(project, 'deployments'), {recursive: true, force: true});
			expectSuccess(run('node', [rockethCli, '-e', 'devnet', '--skip-prompts'], project, {DEVNET_RPC_URL: url}));
			expectSuccess(run('node', [cli, 'solidity', '--log-level', 'warn'], project));
			// the script calls getDeployer() after vm.startBroadcast(), on purpose
			expectSuccess(
				run(
					'forge',
					[
						'script',
						'script/ReadDeployments.s.sol',
						'--rpc-url',
						url,
						'--broadcast',
						'--private-key',
						ANVIL_PRIVATE_KEY,
					],
					project,
				),
			);
			const broadcast = JSON.parse(
				fs.readFileSync(path.join(project, 'broadcast', 'ReadDeployments.s.sol', '1337', 'run-latest.json'), 'utf8'),
			) as {transactions: {function: string | null; contractAddress: string}[]};
			const counter = JSON.parse(fs.readFileSync(path.join(project, 'deployments', 'devnet', 'Counter.json'), 'utf8'));
			expect(broadcast.transactions.map((t) => [t.function, t.contractAddress.toLowerCase()])).toEqual([
				['inc()', counter.address.toLowerCase()],
			]);
		} finally {
			stop();
		}
	}, 600_000);

	it('a forge script broadcasting to a node on chain 31337 is told to name the environment, not given the fixture', async () => {
		const {url, stop} = await startAnvil(31337);
		try {
			const result = run(
				'forge',
				['script', 'script/ReadDeployments.s.sol', '--rpc-url', url, '--broadcast', '--private-key', ANVIL_PRIVATE_KEY],
				project,
			);
			expect(result.status).not.toBe(0);
			expect(result.output).toContain('set ROCKETH_ENVIRONMENT to the environment whose deployments it reads');
		} finally {
			stop();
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
