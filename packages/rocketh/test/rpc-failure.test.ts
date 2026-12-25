import {describe, expect, it} from 'vitest';
import {describeRpcFailure, TransactionRevertedError} from '../src/index.js';

/**
 * What a command prints for a thrown value that has no useful stack trace. A JSON-RPC provider rejects
 * with the node's own error object, which is not an `Error`: Node reports it as `#<Object>`.
 */
describe('describeRpcFailure', () => {
	const key = `0x${'ab'.repeat(32)}`;

	it.each<[string, unknown, string]>([
		[
			"the node's refusal",
			{code: -32003, message: 'Insufficient funds for gas * price + value'},
			'Insufficient funds for gas * price + value (code -32003)',
		],
		['an object with no code', {message: 'nope'}, 'nope'],
		['a code that is a name', {code: 'REFUSED', message: 'nope'}, 'nope (code REFUSED)'],
		[
			'an error that carries a JSON-RPC code',
			Object.assign(new Error('nonce too low'), {code: -32000}),
			'nonce too low (code -32000)',
		],
		[
			'an error that carries an EIP-1193 code',
			Object.assign(new Error('rejected'), {code: 4001}),
			'rejected (code 4001)',
		],
		['a text', 'stopped', 'stopped'],
		[
			'an object with no message, by its keys alone',
			{secret: 'hunter2', other: 1},
			'something that is not an error was thrown: an object with the keys secret, other (its values are not shown)',
		],
		['nothing at all', undefined, 'something that is not an error was thrown: undefined'],
	])('describes %s', (_what, thrown, expected) => {
		expect(describeRpcFailure(thrown)).toBe(expected);
	});

	it('redacts endpoints and keys, and cuts nothing else', () => {
		const long = 'x'.repeat(500);
		expect(
			describeRpcFailure({code: 1, message: `no answer from https://rpc.example/v3/hunter2 for ${key} ${long}`}),
		).toBe(`no answer from https://rpc.example/<redacted> for <redacted> ${long} (code 1)`);
	});

	it('describes a failed connection, whose error quotes the endpoint', () => {
		/** What `@eip-1193/jsonrpc-provider` throws when the node cannot be reached or answers an HTTP error. */
		const failure = Object.assign(
			new Error('Failed To Fetch at https://rpc.example/v3/hunter2 (method: eth_chainId)'),
			{
				isInvalidError: true,
			},
		);
		expect(describeRpcFailure(failure)).toBe('Failed To Fetch at https://rpc.example/<redacted> (method: eth_chainId)');
	});

	it("describes a transaction that reverts, with a reason's bytes32 and without the node's text", () => {
		const cause = {code: 3, message: 'execution reverted at https://rpc.example/v3/hunter2'};
		const error = new TransactionRevertedError('grant on Registry', `MissingRole(${key})`, '0x12345678', cause);
		expect(describeRpcFailure(error)).toBe(`grant on Registry reverted with MissingRole(${key})`);
	});

	it('describes a read that reverts, whichever copy of its class made it', () => {
		const error = Object.assign(new Error(`roleOf on Registry reverted with MissingRole(${key})`), {
			name: 'ReadRevertedError',
			revertReason: `MissingRole(${key})`,
		});
		expect(describeRpcFailure(error)).toBe(`roleOf on Registry reverted with MissingRole(${key})`);
	});

	it.each([
		['an ordinary error', new TypeError('cannot read properties of undefined')],
		['an error of the system', Object.assign(new Error('no such file'), {code: 'ENOENT'})],
		['an exit status', Object.assign(new Error('Command failed'), {code: 1})],
	])('leaves %s to its stack trace', (_what, error) => {
		expect(describeRpcFailure(error)).toBeUndefined();
	});
});
