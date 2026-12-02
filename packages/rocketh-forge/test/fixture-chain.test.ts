import {describe, it, expect, afterEach} from 'vitest';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {anvilFixtureChain} from '../src/index.js';

/**
 * The anvil the fixture is made on is started for the run and must never outlive it, whatever
 * ends the run: anvil dying on its own, or the command being interrupted. These tests run a fake
 * anvil (a node script answering `eth_chainId`) so they need no Foundry.
 */
const packageFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FAKE_ANVIL = `#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
if (process.env.FAKE_ANVIL_PID_FILE) {
	fs.writeFileSync(process.env.FAKE_ANVIL_PID_FILE, String(process.pid));
}
http
	.createServer((req, res) => {
		let body = '';
		req.on('data', (chunk) => (body += chunk));
		req.on('end', () => {
			const {id, method} = JSON.parse(body);
			if (method === 'fake_die') {
				// dies from a signal, as when the OOM killer or \`pkill\` ends anvil
				process.kill(process.pid, 'SIGKILL');
				return;
			}
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({jsonrpc: '2.0', id, result: '0x7a69'}));
		});
	})
	.listen(port, '127.0.0.1');
`;

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

async function waitFor(condition: () => boolean, timeoutMs: number): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (condition()) {
			return true;
		}
		await new Promise((r) => setTimeout(r, 50));
	}
	return condition();
}

describe('@rocketh/forge - the anvil the fixture is made on', () => {
	let tmp: string | undefined;
	const leftovers: number[] = [];
	afterEach(() => {
		for (const pid of leftovers.splice(0)) {
			if (isAlive(pid)) {
				process.kill(pid, 'SIGKILL');
			}
		}
		if (tmp) {
			fs.rmSync(tmp, {recursive: true, force: true});
			tmp = undefined;
		}
	});

	function fakeAnvil(): string {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-fake-anvil-'));
		const executable = path.join(tmp, 'fake-anvil.mjs');
		fs.writeFileSync(executable, FAKE_ANVIL, {mode: 0o755});
		return executable;
	}

	it('close() returns when anvil was already killed by a signal', async () => {
		const chain = await anvilFixtureChain({anvil: fakeAnvil()})({chainId: 31337});
		await chain.provider.request({method: 'fake_die'} as never).catch(() => {});
		// give the exit time to be seen, so close() runs after it
		await new Promise((r) => setTimeout(r, 300));
		await expect(
			Promise.race([chain.close().then(() => 'closed'), new Promise((r) => setTimeout(() => r('hung'), 3000))]),
		).resolves.toBe('closed');
	}, 10_000);

	it('stops anvil when the command is ended by SIGTERM', async () => {
		const executable = fakeAnvil();
		const pidFile = path.join(tmp!, 'anvil.pid');
		const runner = path.join(tmp!, 'runner.mts');
		fs.writeFileSync(
			runner,
			`import {anvilFixtureChain} from ${JSON.stringify(path.join(packageFolder, 'src', 'index.ts'))};
await anvilFixtureChain({anvil: ${JSON.stringify(executable)}})({chainId: 31337});
console.log('started');
setInterval(() => {}, 1000);
`,
		);
		const command = spawn(process.execPath, ['--import', 'tsx', runner], {
			cwd: packageFolder,
			env: {...process.env, FAKE_ANVIL_PID_FILE: pidFile},
			stdio: ['ignore', 'pipe', 'inherit'],
		});
		const exited = new Promise<NodeJS.Signals | number | null>((resolve) =>
			command.once('exit', (code, signal) => resolve(signal ?? code)),
		);
		await new Promise<void>((resolve, reject) => {
			command.stdout!.on('data', (chunk) => chunk.toString().includes('started') && resolve());
			command.once('exit', () => reject(new Error('the command exited before anvil started')));
		});
		const anvilPid = Number(fs.readFileSync(pidFile, 'utf8'));
		leftovers.push(anvilPid);
		expect(isAlive(anvilPid)).toBe(true);

		command.kill('SIGTERM');
		// the signal is raised again once anvil is stopped, so the command still ends by it
		expect(await exited).toBe('SIGTERM');
		expect(await waitFor(() => !isAlive(anvilPid), 3000)).toBe(true);
	}, 30_000);
});
