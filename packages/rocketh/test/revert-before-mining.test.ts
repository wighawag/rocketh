/**
 * A transaction the node refuses because running it reverts (at gas estimation above all) says what
 * was called and which error it reverted with, whoever asked for the estimate: rocketh, when it signs,
 * or the node and the wallet, when they do.
 */

import {describe, expect, it} from 'vitest';
import {encodeErrorResult} from 'viem';
import type {Abi} from 'abitype';
import {privateKey} from '@rocketh/signer';
import {UnknownSignerError} from '@rocketh/core';
import type {UserConfig} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {createEnvironment} from '../src/environment/index.js';
import {TransactionRevertedError} from '../src/environment/transaction-reverted-error.js';
import {getChainIdForEnvironment, resolveConfig, resolveExecutionParams} from '../src/executor/index.js';
import {memoryStore} from './support/anvil.js';

const PRIVATE_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const NODE_ACCOUNT = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
const NOBODY = '0x1111111111111111111111111111111111111111';
const TARGET = `0x${'cd'.repeat(20)}` as `0x${string}`;

const abi = [
	{type: 'function', name: 'setMessage', stateMutability: 'nonpayable', inputs: [], outputs: []},
	{type: 'error', name: 'InvalidMessage', inputs: [{name: 'message', type: 'string'}]},
] as const satisfies Abi;
const INVALID_MESSAGE = encodeErrorResult({abi, errorName: 'InvalidMessage', args: ['']});

/** What viem encodes for `require(false, "nope")` and for an overflow. */
const REQUIRE_NOPE = encodeErrorResult({
	abi: [{type: 'error', name: 'Error', inputs: [{name: 'message', type: 'string'}]}],
	args: ['nope'],
});
const OVERFLOW = encodeErrorResult({
	abi: [{type: 'error', name: 'Panic', inputs: [{name: 'code', type: 'uint256'}]}],
	args: [0x11n],
});

const reverting = (data: unknown) => ({code: 3, message: 'execution reverted', data});

/** An environment whose node throws `failure` for `method`, and answers everything else. */
async function environmentWhere(method: string, failure: unknown) {
	const answers: Record<string, unknown> = {
		eth_chainId: '0x7a69',
		eth_accounts: [NODE_ACCOUNT],
		eth_getBlockByNumber: {number: '0x0', hash: `0x${'42'.padStart(64, '0')}`},
		eth_getTransactionCount: '0x7',
		eth_estimateGas: '0xabcd',
		eth_gasPrice: '0x1',
	};
	const provider = {
		async request(args: {method: string}) {
			if (args.method === method) {
				throw failure;
			}
			if (!(args.method in answers)) {
				throw new Error(`mock provider: unsupported method ${args.method}`);
			}
			return answers[args.method];
		},
	} as unknown as EIP1193ProviderWithoutEvents;
	const userConfig: UserConfig = {
		accounts: {local: PRIVATE_KEY, node: NODE_ACCOUNT, nobody: NOBODY},
		signerProtocols: {privateKey},
	};
	const config = resolveConfig(userConfig);
	const params = {provider, environment: 'memory', saveDeployments: false};
	const chainId = await getChainIdForEnvironment(config, 'memory', params);
	const {external} = await createEnvironment(config, resolveExecutionParams(config, params, chainId), memoryStore());
	return external;
}

type Env = Awaited<ReturnType<typeof environmentWhere>>;

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
	return promise.then(
		() => {
			throw new Error('it was expected to fail');
		},
		(e: unknown) => e,
	);
}

const call = (env: Env, account: 'local' | 'node' | 'nobody', options?: Parameters<Env['broadcastExecution']>[1]) =>
	failureOf(
		env.broadcastExecution(
			{type: 'object', data: {from: env.resolveAccount(account), to: TARGET, data: '0xaabbccdd'}},
			options,
		),
	);

const setMessage = {contract: {method: 'setMessage', args: []}, abi};

describe('a transaction refused because it reverts', () => {
	it.each([
		['local', 'eth_estimateGas'],
		['local', 'eth_sendRawTransaction'],
		['node', 'eth_sendTransaction'],
	] as const)('names the custom error, for a %s account refused by %s', async (account, method) => {
		const thrown = reverting(INVALID_MESSAGE);
		const env = await environmentWhere(method, thrown);

		const error = (await call(env, account, setMessage)) as TransactionRevertedError;

		expect(error).toBeInstanceOf(TransactionRevertedError);
		expect(error.message).toBe(`setMessage on ${TARGET} reverted with InvalidMessage("")`);
		expect(error.revertReason).toBe('InvalidMessage("")');
		expect(error.data).toBe(INVALID_MESSAGE);
		expect(error.cause).toBe(thrown);
	});

	it.each([
		['a require', REQUIRE_NOPE, 'Error("nope")'],
		['a panic', OVERFLOW, 'Panic(0x11): arithmetic underflow or overflow'],
	])('names %s with no ABI', async (_, data, reason) => {
		const env = await environmentWhere('eth_estimateGas', reverting(data));

		expect(await call(env, 'local')).toMatchObject({
			message: `The transaction to ${TARGET} reverted with ${reason}`,
		});
	});

	it('finds the data where wallets and Hardhat nest it', async () => {
		const thrown = {code: -32603, message: 'Internal JSON-RPC error.', data: reverting(INVALID_MESSAGE)};
		const env = await environmentWhere('eth_sendTransaction', thrown);

		expect(await call(env, 'node', setMessage)).toMatchObject({revertReason: 'InvalidMessage("")'});
	});

	it('names what Hardhat does not recognize', async () => {
		const message =
			'VM Exception while processing transaction: reverted with an unrecognized custom error (return data: 0x)';
		const env = await environmentWhere('eth_estimateGas', {code: 3, message, data: INVALID_MESSAGE});

		expect(await call(env, 'local', setMessage)).toMatchObject({revertReason: 'InvalidMessage("")'});
	});

	it('uses the name and the errors of the deployment at the address', async () => {
		const env = await environmentWhere('eth_estimateGas', reverting(INVALID_MESSAGE));
		await env.save('Registry', {address: TARGET, abi, bytecode: '0x', argsData: '0x', metadata: '{}'});

		expect(await call(env, 'local', {contract: setMessage.contract})).toMatchObject({
			message: 'setMessage on Registry reverted with InvalidMessage("")',
		});
	});

	it('names the contract a constructor reverted in', async () => {
		const env = await environmentWhere('eth_estimateGas', reverting(INVALID_MESSAGE));

		const error = await failureOf(
			env.broadcastDeployment(
				'Registry',
				{type: 'object', data: {from: env.resolveAccount('local'), data: '0x00'}},
				{abi, bytecode: '0x00', argsData: '0x', metadata: '{}'},
			),
		);

		expect(error).toMatchObject({message: 'The deployment of Registry reverted with InvalidMessage("")'});
	});
});

describe('any other failure is what the node threw', () => {
	it.each([
		['no data', {code: -32000, message: 'insufficient funds'}],
		['empty data', reverting('0x')],
		[
			'a reason Hardhat gave, of a contract further down the call',
			{
				code: 3,
				message: "VM Exception while processing transaction: reverted with custom error 'Nested()'",
				data: '0x12345678',
			},
		],
		...[
			["reason string 'nope'", REQUIRE_NOPE],
			['panic code 0x11 (Arithmetic operation overflowed)', OVERFLOW],
		].map(([reason, data]): [string, object] => [
			`${reason}, in Hardhat's words`,
			{code: 3, message: `VM Exception while processing transaction: reverted with ${reason}`, data},
		]),
		['a refusal in the wallet', {code: 4001, message: 'User rejected the request.', data: INVALID_MESSAGE}],
	])('%s', async (_, thrown) => {
		const env = await environmentWhere('eth_sendTransaction', thrown);

		expect(await call(env, 'node', setMessage)).toBe(thrown);
	});

	it('an account nobody signs for, whose error has calldata', async () => {
		const env = await environmentWhere('eth_sendTransaction', reverting(INVALID_MESSAGE));

		expect(await call(env, 'nobody', setMessage)).toBeInstanceOf(UnknownSignerError);
	});
});
