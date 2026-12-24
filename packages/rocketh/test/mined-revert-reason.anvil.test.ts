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
import type {UserConfig} from '@rocketh/core/types';
import {privateKey} from '@rocketh/signer';
import {createEnvironment, UnsuccessfulTransactionError} from '../src/environment/index.js';
import {TransactionRevertedError} from '../src/environment/transaction-reverted-error.js';
import {resolveConfig, getChainIdForEnvironment, resolveExecutionParams} from '../src/executor/index.js';
import {anvilInstalled, memoryStore, startAnvil, type Anvil} from './support/anvil.js';

const ANVIL_ACCOUNT_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
/** Its key, which anvil prints: with it rocketh signs, so rocketh asks for the estimate. */
const ANVIL_ACCOUNT_0_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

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

describe.skipIf(!anvilInstalled)('a mined revert on anvil reports its revert reason', () => {
	let anvil: Anvil | undefined;

	beforeAll(async () => {
		anvil = await startAnvil();
	}, 20_000);

	afterAll(() => anvil?.stop());

	async function anvilEnvironment(deployer: `0x${string}` = ANVIL_ACCOUNT_0) {
		const userConfig: UserConfig = {
			accounts: {deployer},
			signerProtocols: {privateKey},
			defaultPollingInterval: 0.01,
		};
		const config = resolveConfig(userConfig);
		const executionParams = {provider: anvil!.provider, environment: 'memory', saveDeployments: false};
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

	it('gives the same reason with no gas limit, when anvil refuses the estimate a local signer needs', async () => {
		const env = await anvilEnvironment(ANVIL_ACCOUNT_0_KEY);
		const abi = [{type: 'error', name: 'InvalidMessage', inputs: [{name: 'message', type: 'string'}]}] as const;
		const creationCode = creationCodeFor(revertingCode(INVALID_MESSAGE_EMPTY));
		const deployment = await env.broadcastDeployment(
			'AlwaysInvalidMessage',
			{type: 'object', data: {from: ANVIL_ACCOUNT_0, data: creationCode}},
			{abi, bytecode: creationCode, argsData: '0x', metadata: '{}'},
		);

		const error = await env
			.broadcastExecution({
				type: 'object',
				data: {from: ANVIL_ACCOUNT_0, to: deployment.address, data: '0x'},
			})
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(TransactionRevertedError);
		expect((error as TransactionRevertedError).message).toBe(
			'The transaction to AlwaysInvalidMessage reverted with InvalidMessage("")',
		);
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
