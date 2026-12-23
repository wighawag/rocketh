/**
 * A real anvil for the `*.anvil.test.ts` files, which skip themselves when it is not installed
 * (`anvilInstalled`): the CI job that runs `pnpm test` has no Foundry.
 */
import {spawn, spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import type {DeploymentStore} from '@rocketh/core/types';

export const anvilInstalled = spawnSync('anvil', ['--version'], {stdio: 'ignore'}).status === 0;

export type Anvil = {url: string; provider: EIP1193ProviderWithoutEvents; stop(): void};

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : 0;
			server.close(() => resolve(port));
		});
	});
}

/** Starts an anvil on a free port with `args`, and waits until it answers. */
export async function startAnvil(...args: string[]): Promise<Anvil> {
	const port = await freePort();
	const url = `http://127.0.0.1:${port}`;
	const node = spawn('anvil', ['--port', String(port), '--silent', ...args], {stdio: 'ignore'});
	const provider = new JSONRPCHTTPProvider(url) as unknown as EIP1193ProviderWithoutEvents;
	for (let attempt = 0; ; attempt++) {
		try {
			await provider.request({method: 'eth_chainId'});
			return {url, provider, stop: () => void node.kill('SIGKILL')};
		} catch (e) {
			if (attempt > 100) {
				node.kill('SIGKILL');
				throw e;
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
}

/** A deployment store that keeps one environment's files in memory. */
export function memoryStore(): DeploymentStore {
	const files = new Map<string, string>();
	return {
		async listFiles() {
			return [...files.keys()];
		},
		async deleteAll() {
			files.clear();
		},
		async archive() {},
		async hasFile(_f, _e, name) {
			return files.has(name);
		},
		async writeFile(_f, _e, name, content) {
			files.set(name, content);
		},
		async writeFileWithChainInfo(_i, _f, _e, name, content) {
			files.set(name, content);
		},
		async readFile(_f, _e, name) {
			const content = files.get(name);
			if (content === undefined) throw new Error(`no file ${name}`);
			return content;
		},
		async deleteFile(_f, _e, name) {
			files.delete(name);
		},
	};
}
