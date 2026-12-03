/**
 * A mined revert reports its revert reason, against a REAL anvil.
 *
 * anvil mines a transaction that reverts (when it is given a gas limit, so nothing estimates it
 * first) and its receipt says only status 0. rocketh replays it with `eth_call` at the receipt's
 * block and decodes the revert data, which is what this checks end to end: the shape of anvil's
 * `eth_call` error, through the real JSON-RPC provider, and the block it accepts.
 *
 * Skipped when `anvil` is not installed (the CI job that runs `pnpm test` has no Foundry). The
 * contracts are hand-assembled bytecode, so no compiler is needed: each one copies a fixed
 * revert payload out of its own code and reverts with it.
 */

import {describe, it, expect, beforeAll, afterAll} from 'vitest';
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import {createServer} from 'node:net';
import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import type {DeploymentStore, UserConfig} from '@rocketh/core/types';
import {createEnvironment, UnsuccessfulTransactionError} from '../src/environment/index.js';
import {resolveConfig, getChainIdForEnvironment, resolveExecutionParams} from '../src/executor/index.js';

const ANVIL_ACCOUNT_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

/** `InvalidMessage("")`, as `encodeErrorResult` encodes it. */
const INVALID_MESSAGE_EMPTY =
	'b427cbbb' + '0000000000000000000000000000000000000000000000000000000000000020' + '0'.repeat(64);
/** `Error("nope")`, what `require(false, "nope")` reverts with. */
const ERROR_NOPE =
	'08c379a0' +
	'0000000000000000000000000000000000000000000000000000000000000020' +
	'0000000000000000000000000000000000000000000000000000000000000004' +
	'6e6f706500000000000000000000000000000000000000000000000000000000';

function byteLength(hex: string): string {
	return (hex.length / 2).toString(16).padStart(2, '0');
}

/** Code that reverts with `payload`: CODECOPY(0, 12, len), REVERT(0, len), then the payload. */
function revertingCode(payload: string): string {
	const len = byteLength(payload);
	return `60${len}600c600039` + `60${len}6000fd` + payload;
}

/** Creation code that deploys `runtime` as is: CODECOPY(0, 12, len), RETURN(0, len), then it. */
function creationCodeFor(runtime: string): `0x${string}` {
	const len = byteLength(runtime);
	return `0x60${len}600c600039${`60${len}6000f3`}${runtime}`;
}

const anvilInstalled = spawnSync('anvil', ['--version'], {stdio: 'ignore'}).status === 0;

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

function memoryStore(): DeploymentStore {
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

describe.skipIf(!anvilInstalled)('a mined revert on anvil reports its revert reason', () => {
	let anvil: ChildProcess | undefined;
	let provider: EIP1193ProviderWithoutEvents;

	beforeAll(async () => {
		const port = await freePort();
		anvil = spawn('anvil', ['--port', String(port), '--silent'], {stdio: 'ignore'});
		provider = new JSONRPCHTTPProvider(`http://127.0.0.1:${port}`) as unknown as EIP1193ProviderWithoutEvents;
		for (let attempt = 0; ; attempt++) {
			try {
				await provider.request({method: 'eth_chainId'});
				break;
			} catch (e) {
				if (attempt > 100) throw e;
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		}
	}, 20_000);

	afterAll(() => {
		anvil?.kill('SIGKILL');
	});

	async function anvilEnvironment() {
		const userConfig: UserConfig = {accounts: {deployer: ANVIL_ACCOUNT_0}, defaultPollingInterval: 0.01};
		const config = resolveConfig(userConfig);
		const executionParams = {provider, environment: 'memory', saveDeployments: false};
		const chainId = await getChainIdForEnvironment(config, 'memory', executionParams);
		const resolved = resolveExecutionParams(config, executionParams, chainId);
		const {external} = await createEnvironment(config, resolved, memoryStore());
		return external;
	}

	it('names the custom error of a mined execution that reverted', async () => {
		const env = await anvilEnvironment();
		const abi = [{type: 'error', name: 'InvalidMessage', inputs: [{name: 'message', type: 'string'}]}] as const;
		const deployment = await env.broadcastDeployment(
			'AlwaysInvalidMessage',
			{type: 'object', data: {from: ANVIL_ACCOUNT_0, data: creationCodeFor(revertingCode(INVALID_MESSAGE_EMPTY))}},
			{
				abi,
				bytecode: creationCodeFor(revertingCode(INVALID_MESSAGE_EMPTY)),
				argsData: '0x',
				metadata: '{}',
			},
		);

		const error = await env
			.broadcastExecution({
				type: 'object',
				// A gas limit, so anvil mines it rather than refusing it at estimation.
				data: {from: ANVIL_ACCOUNT_0, to: deployment.address, data: '0x', gas: '0x30d40'},
			})
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(UnsuccessfulTransactionError);
		const unsuccessful = error as UnsuccessfulTransactionError;
		expect(unsuccessful.receipt.status).toBe('0x0');
		expect(unsuccessful.revertReason).toBe('InvalidMessage("")');
		expect(unsuccessful.message).toContain('It reverted with InvalidMessage("").');
	});

	it('gives the string of a constructor that reverted with require(false, "nope")', async () => {
		const env = await anvilEnvironment();
		const creationCode = `0x${revertingCode(ERROR_NOPE)}` as `0x${string}`;

		const error = await env
			.broadcastDeployment(
				'RevertingConstructor',
				{type: 'object', data: {from: ANVIL_ACCOUNT_0, data: creationCode, gas: '0x30d40'}},
				{abi: [], bytecode: creationCode, argsData: '0x', metadata: '{}'},
			)
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(UnsuccessfulTransactionError);
		expect((error as UnsuccessfulTransactionError).message).toContain('It reverted with Error("nope").');
		expect(env.getOrNull('RevertingConstructor')).toBe(null);
	});
});
