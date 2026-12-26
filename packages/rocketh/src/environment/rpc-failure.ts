import {TransactionRevertedError} from './transaction-reverted-error.js';
import {redactKeys, redactUrls} from './unresolvableAccounts.js';
import {WrongChainError} from './connected-chain.js';
import {UnresolvableRpcUrlError} from './rpc-url.js';
import {solidityTraceOf} from '@rocketh/core';

/**
 * JSON-RPC 2.0's reserved codes and EIP-1193's. Not every number: an `Error` whose `code` is a small one
 * is the exit status of a command, or a `DOMException`.
 */
function isRpcErrorCode(code: unknown): boolean {
	return Number.isInteger(code) && ((code as number) >= 4001 || (code as number) <= -32000);
}

/**
 * `ReadRevertedError` of `@rocketh/read-execute/errors`, which this package does not depend on, and of
 * which a project can have several copies.
 */
function isReadRevertedError(thrown: unknown): thrown is Error {
	return thrown instanceof Error && thrown.name === 'ReadRevertedError' && 'revertReason' in thrown;
}

function describeUnknownValue(thrown: unknown): string {
	const what =
		typeof thrown === 'object' && thrown !== null
			? `an object with the keys ${Object.keys(thrown).join(', ') || '(none)'} (its values are not shown)`
			: String(thrown);
	return `something that is not an error was thrown: ${what}`;
}

/**
 * What a command prints for a failure that a stack trace says nothing about, on one line, followed by those of
 * the Solidity source when they are known, and with endpoints and keys redacted, or `undefined` for an error whose stack trace is worth keeping.
 *
 * Four such failures: a node's refusal, which a provider rejects with as the plain `{code, message}` it
 * received (Node reports it as `#<Object>`), or as an `Error` with that code; a node that cannot be
 * reached (`JSONRPCError` of `@eip-1193/jsonrpc-provider`, known by its `isInvalidError`), whose message
 * quotes the endpoint; a transaction refused because it reverts, or a read that
 * does, whose message rocketh wrote; and anything else thrown that is not an `Error`.
 */
export function describeRpcFailure(thrown: unknown): string | undefined {
	const text = describe(thrown);
	const trace = solidityTraceOf(thrown);
	return text !== undefined && trace ? `${text}\n${trace.replace(/^/gm, '    ')}` : text;
}

function describe(thrown: unknown): string | undefined {
	if (thrown instanceof TransactionRevertedError || isReadRevertedError(thrown)) {
		// As it is: it quotes nothing of the node's text, and `redactKeys` would hide a `bytes32` of the reason.
		return thrown.message;
	}
	const {message, code, isInvalidError} = (
		typeof thrown === 'object' && thrown !== null ? thrown : {message: typeof thrown === 'string' ? thrown : undefined}
	) as {message?: unknown; code?: unknown; isInvalidError?: unknown};
	if (thrown instanceof UnresolvableRpcUrlError || thrown instanceof WrongChainError) {
		// two more: an `rpcUrl` that gives no endpoint, and one of another chain, whose messages rocketh wrote too
		return thrown.message;
	}
	if (thrown instanceof Error && !isRpcErrorCode(code) && isInvalidError !== true) {
		return undefined;
	}
	const text = typeof message === 'string' && message.trim() !== '' ? message : describeUnknownValue(thrown);
	const withCode = typeof code === 'number' || typeof code === 'string' ? `${text} (code ${code})` : text;
	// Keys first, as `redactErrorText` asks for.
	return redactUrls(redactKeys(withCode));
}
