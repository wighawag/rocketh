/**
 * A `read` whose call reverts says what was read and names the error, as a transaction does, in place of
 * the node's `execution reverted`. When the node's own error says more, it is thrown as it is.
 */

import {createTestEnvironment} from '@rocketh/test-utils';
import type {Abi} from 'abitype';
import {encodeErrorResult} from 'viem';
import {describe, expect, it} from 'vitest';
import {GuardEvaluationError, ReadRevertedError} from '../src/errors.js';
import {execute, read, readByName} from '../src/index.js';

const DEPLOYER = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
const TABLE = `0x${'ab'.repeat(20)}` as `0x${string}`;
const FACTORY = `0x${'cd'.repeat(20)}` as `0x${string}`;

const cellOf = {
	type: 'function',
	name: 'cellOf',
	stateMutability: 'view',
	inputs: [{name: 'id', type: 'uint256'}],
	outputs: [{name: '', type: 'uint256'}],
} as const;
const close = {type: 'function', name: 'close', stateMutability: 'nonpayable', inputs: [], outputs: []} as const;
const abi = [
	cellOf,
	close,
	{type: 'error', name: 'CellNotGiven', inputs: [{name: 'id', type: 'uint256'}]},
] as const satisfies Abi;
const factoryAbi = [{type: 'error', name: 'NotATableClone', inputs: []}] as const satisfies Abi;

const CELL_NOT_GIVEN = encodeErrorResult({abi, errorName: 'CellNotGiven', args: [3n]});
const NOT_A_TABLE_CLONE = encodeErrorResult({abi: factoryAbi, errorName: 'NotATableClone'});
const REQUIRE_NOPE = encodeErrorResult({
	abi: [{type: 'error', name: 'Error', inputs: [{name: 'message', type: 'string'}]}],
	args: ['nope'],
});

const reverting = (data: unknown) => ({code: 3, message: 'execution reverted', data});
const table = {address: TABLE, abi};
const record = (address: `0x${string}`, abi: Abi) =>
	({address, abi, bytecode: '0x', argsData: '0x', metadata: '{}'}) as const;

/** An environment whose node throws `failure` for each `eth_call`. */
async function whereReadsThrow(failure: unknown) {
	const {env, provider} = await createTestEnvironment({accounts: {deployer: DEPLOYER}, nodeAccounts: [DEPLOYER]});
	provider.setResponse('eth_call', () => {
		throw failure;
	});
	return env;
}

const failureOf = (promise: Promise<unknown>): Promise<unknown> =>
	promise.then(
		() => {
			throw new Error('it was expected to fail');
		},
		(error: unknown) => error,
	);

describe('a read that reverts', () => {
	it('names the custom error, and keeps what the node threw', async () => {
		const thrown = reverting(CELL_NOT_GIVEN);
		const env = await whereReadsThrow(thrown);

		const error = (await failureOf(read(env)(table, {functionName: 'cellOf', args: [3n]}))) as ReadRevertedError;

		expect(error).toBeInstanceOf(ReadRevertedError);
		expect(error).toMatchObject({
			name: 'ReadRevertedError',
			message: `cellOf on ${TABLE} reverted with CellNotGiven(3)`,
			revertReason: 'CellNotGiven(3)',
			data: CELL_NOT_GIVEN,
		});
		expect(error.cause).toBe(thrown);
	});

	it('names the deployment, with readByName too', async () => {
		const env = await whereReadsThrow(reverting(REQUIRE_NOPE));
		await env.save('Table', record(TABLE, abi));

		await expect(readByName(env)<typeof abi, 'cellOf'>('Table', {functionName: 'cellOf', args: [3n]})).rejects.toThrow(
			'cellOf on Table reverted with Error("nope")',
		);
	});

	it('names the error of another contract further down the call, from its record', async () => {
		const env = await whereReadsThrow(reverting(NOT_A_TABLE_CLONE));
		const readCell = () => read(env)(table, {functionName: 'cellOf', args: [3n]});
		await expect(readCell()).rejects.toThrow('reverted with an error the ABI does not declare (selector ');

		await env.save('Factory', record(FACTORY, factoryAbi));

		await expect(readCell()).rejects.toThrow(`cellOf on ${TABLE} reverted with NotATableClone()`);
	});

	it('is named on the retry of an empty answer too', async () => {
		const {env, provider} = await createTestEnvironment({config: {retry: {maxRetries: 1, delay: 1}}});
		await env.save('Table', record(TABLE, abi));
		let calls = 0;
		provider.setResponse('eth_call', () => {
			if (calls++ === 0) return '0x';
			throw reverting(CELL_NOT_GIVEN);
		});

		await expect(read(env)(table, {functionName: 'cellOf', args: [3n]})).rejects.toThrow(
			'cellOf on Table reverted with CellNotGiven(3)',
		);
	});

	it('is named in the error of a guard, which sends nothing', async () => {
		const env = await whereReadsThrow(reverting(CELL_NOT_GIVEN));

		const error = (await failureOf(
			execute(env)(table, {
				account: 'deployer',
				functionName: 'close',
				guard: {kind: 'call', functionName: 'cellOf', args: [3n], equals: 1n},
			}),
		)) as GuardEvaluationError;

		expect(error).toBeInstanceOf(GuardEvaluationError);
		expect(error.message).toContain(`nothing was executed: cellOf on ${TABLE} reverted with CellNotGiven(3)`);
		expect(error.cause).toBeInstanceOf(ReadRevertedError);
		expect(env.capturedTransactions).toEqual([]);
	});
});

describe('any other failure of a read is what the node threw', () => {
	/** Hardhat's words, copied from an `eth_call` on its network, in process and through its HTTP server alike. */
	const hardhat = (reason: string, data: string) => ({
		code: 3,
		message: `VM Exception while processing transaction: reverted with ${reason}`,
		data,
	});

	it.each([
		['no data', new Error('execution reverted')],
		['empty data', reverting('0x')],
		['a custom error Hardhat names', hardhat("custom error 'CellNotGiven(3)'", CELL_NOT_GIVEN)],
		['a nested custom error Hardhat names', hardhat("custom error 'NotATableClone()'", NOT_A_TABLE_CLONE)],
		['a require Hardhat names', hardhat("reason string 'nope'", REQUIRE_NOPE)],
		['a panic Hardhat names', hardhat('panic code 0x12 (Division or modulo division by zero)', '0x4e487b71')],
	])('%s', async (_, thrown) => {
		const env = await whereReadsThrow(thrown);

		expect(await failureOf(read(env)(table, {functionName: 'cellOf', args: [3n]}))).toBe(thrown);
	});

	it("is quoted in the error of a guard, although it is the node's object and not an `Error`", async () => {
		const thrown = hardhat("custom error 'CellNotGiven(3)'", CELL_NOT_GIVEN);
		const env = await whereReadsThrow(thrown);
		const error = (await failureOf(
			execute(env)(table, {
				account: 'deployer',
				functionName: 'close',
				guard: {kind: 'call', functionName: 'cellOf', args: [3n], equals: 1n},
			}),
		)) as GuardEvaluationError;

		expect(error.message).toContain(`nothing was executed: ${thrown.message}`);
		expect(error.cause).toBe(thrown);
	});

	it('but what Hardhat does not recognize is named', async () => {
		const reason = `an unrecognized custom error (return data: ${CELL_NOT_GIVEN})`;
		const env = await whereReadsThrow(hardhat(reason, CELL_NOT_GIVEN));

		await expect(read(env)(table, {functionName: 'cellOf', args: [3n]})).rejects.toThrow('CellNotGiven(3)');
	});
});
