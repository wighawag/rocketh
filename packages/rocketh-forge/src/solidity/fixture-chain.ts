/**
 * Where the fixture is made: a chain fresh from genesis that the deploy scripts run on, and whose
 * resulting state is then handed to forge (`vm.loadAllocs`).
 *
 * This is a SEAM on purpose. The fixture is made on anvil today, started on a free port for the
 * run and stopped after it; spec `in-process-chain` will give rocketh a chain that lives in the
 * same process, and it only has to provide a `FixtureChain` to replace anvil here.
 */
import {spawn, type ChildProcess} from 'node:child_process';
import net from 'node:net';
import {gunzipSync} from 'node:zlib';
import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import type {ExecutionParams} from '@rocketh/core/types';

/** The provider a rocketh run takes. */
type EIP1193CoreProvider = NonNullable<ExecutionParams['provider']>;

/** One account of a genesis alloc map, as forge's `vm.loadAllocs` reads it. */
export type AllocAccount = {
	balance: `0x${string}`;
	nonce: `0x${string}`;
	code: `0x${string}`;
	storage: Record<`0x${string}`, `0x${string}`>;
};
export type Allocs = Record<`0x${string}`, AllocAccount>;

export type FixtureState = {
	allocs: Allocs;
	/** The chain's head when the state was taken. */
	blockNumber: bigint;
	timestamp: bigint;
};

export type FixtureChain = {
	/** The provider the deploy scripts run against. */
	provider: EIP1193CoreProvider;
	/** Take the chain's state, for `vm.loadAllocs`. */
	dumpState(): Promise<FixtureState>;
	/** Stop the chain. Called once, whatever the outcome of the run. */
	close(): Promise<void>;
};

/** Starts a fresh chain, on `chainId`. */
export type FixtureChainFactory = (options: {chainId: number}) => Promise<FixtureChain>;

export type AnvilOptions = {
	/** The anvil executable (default: `anvil`, from the PATH). */
	anvil?: string;
	/** Extra arguments passed to anvil. */
	args?: readonly string[];
	/** How long to wait for anvil to answer, in milliseconds (default 30000). */
	startTimeoutMs?: number;
};

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = net.createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			const port = typeof address === 'object' && address ? address.port : undefined;
			server.close(() => (port ? resolve(port) : reject(new Error('could not find a free port'))));
		});
	});
}

type AnvilDump = {
	block?: {number?: string | number; timestamp?: string | number};
	accounts: Record<string, {nonce: number | string; balance: string; code: string; storage: Record<string, string>}>;
};

function toQuantity(value: number | string | bigint): `0x${string}` {
	return `0x${BigInt(value).toString(16)}`;
}

function toWord(value: string): `0x${string}` {
	return `0x${BigInt(value).toString(16).padStart(64, '0')}`;
}

/**
 * The genesis alloc map of an anvil state dump (`anvil_dumpState`, a hex string of gzipped JSON).
 * Exported for tests.
 */
export function allocsFromAnvilDump(dump: string): {allocs: Allocs; dumpBlock?: {number?: bigint; timestamp?: bigint}} {
	const bytes = Buffer.from(dump.startsWith('0x') ? dump.slice(2) : dump, 'hex');
	let text: string;
	try {
		text = gunzipSync(bytes).toString('utf8');
	} catch {
		text = bytes.toString('utf8');
	}
	const parsed = JSON.parse(text) as AnvilDump;
	const allocs: Allocs = {};
	for (const [address, account] of Object.entries(parsed.accounts ?? {})) {
		const storage: Record<`0x${string}`, `0x${string}`> = {};
		for (const [slot, value] of Object.entries(account.storage ?? {})) {
			storage[toWord(slot)] = toWord(value);
		}
		allocs[address.toLowerCase() as `0x${string}`] = {
			balance: toQuantity(account.balance),
			nonce: toQuantity(account.nonce),
			code: (account.code || '0x') as `0x${string}`,
			storage,
		};
	}
	const block = parsed.block
		? {
				number: parsed.block.number !== undefined ? BigInt(parsed.block.number) : undefined,
				timestamp: parsed.block.timestamp !== undefined ? BigInt(parsed.block.timestamp) : undefined,
			}
		: undefined;
	return {allocs, dumpBlock: block};
}

/**
 * The fixture made on anvil, started for the run on a free local port with the given chain id and
 * its default (funded) accounts, and stopped afterwards.
 */
export function anvilFixtureChain(options: AnvilOptions = {}): FixtureChainFactory {
	return async ({chainId}) => {
		const port = await freePort();
		const executable = options.anvil ?? 'anvil';
		const child: ChildProcess = spawn(
			executable,
			['--port', String(port), '--chain-id', String(chainId), '--silent', ...(options.args ?? [])],
			{stdio: ['ignore', 'ignore', 'pipe']},
		);
		let stderr = '';
		child.stderr?.on('data', (chunk) => (stderr += chunk.toString()));
		let exited: string | undefined;
		const spawnError = new Promise<never>((_, reject) => {
			child.once('error', (err: NodeJS.ErrnoException) => {
				exited =
					err.code === 'ENOENT'
						? `could not start \`${executable}\`: it is not installed or not on the PATH (the fixture is made on anvil, from Foundry)`
						: `could not start \`${executable}\`: ${err.message}`;
				reject(new Error(exited));
			});
			child.once('exit', (code) => {
				exited = `anvil exited (code ${code}) before the fixture was made${stderr ? `: ${stderr.trim()}` : ''}`;
				reject(new Error(exited));
			});
		});
		spawnError.catch(() => {});

		// anvil may have ended by a signal, which leaves `exitCode` null and sets `signalCode`
		const hasExited = () => exited !== undefined || child.exitCode !== null || child.signalCode !== null;
		const stop = () => {
			if (!hasExited() && !child.killed) {
				child.kill('SIGTERM');
			}
		};
		// a command ended by SIGINT or SIGTERM does not run its 'exit' listeners: stop anvil, then
		//  raise the signal again so the command still ends by it (unless something else handles it)
		const onSignal = (signal: NodeJS.Signals) => {
			stop();
			removeListeners();
			if (process.listenerCount(signal) === 0) {
				process.kill(process.pid, signal);
			}
		};
		const removeListeners = () => {
			process.removeListener('exit', stop);
			process.removeListener('SIGINT', onSignal);
			process.removeListener('SIGTERM', onSignal);
		};
		process.once('exit', stop);
		process.once('SIGINT', onSignal);
		process.once('SIGTERM', onSignal);

		const provider = new JSONRPCHTTPProvider(`http://127.0.0.1:${port}`) as unknown as EIP1193CoreProvider;
		const deadline = Date.now() + (options.startTimeoutMs ?? 30000);
		for (;;) {
			if (exited) {
				removeListeners();
				throw new Error(exited);
			}
			try {
				await Promise.race([provider.request({method: 'eth_chainId'}), spawnError]);
				break;
			} catch (err) {
				if (exited) {
					removeListeners();
					throw new Error(exited);
				}
				if (Date.now() > deadline) {
					stop();
					removeListeners();
					throw new Error(`anvil did not answer on port ${port} within the start timeout`);
				}
				await new Promise((r) => setTimeout(r, 100));
			}
		}

		return {
			provider,
			async dumpState() {
				const dump = (await provider.request({method: 'anvil_dumpState' as 'eth_chainId'} as never)) as string;
				const {allocs} = allocsFromAnvilDump(dump);
				const head = (await provider.request({
					method: 'eth_getBlockByNumber',
					params: ['latest', false],
				})) as {number: `0x${string}`; timestamp: `0x${string}`};
				return {allocs, blockNumber: BigInt(head.number), timestamp: BigInt(head.timestamp)};
			},
			async close() {
				removeListeners();
				if (hasExited()) {
					return;
				}
				await new Promise<void>((resolve) => {
					const timer = setTimeout(() => {
						child.kill('SIGKILL');
					}, 5000);
					child.once('exit', () => {
						clearTimeout(timer);
						resolve();
					});
					child.kill('SIGTERM');
				});
			},
		};
	};
}
