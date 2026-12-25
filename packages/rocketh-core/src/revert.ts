import type {Abi} from 'abitype';
import {AbiErrorSignatureNotFoundError, decodeErrorResult, toFunctionSelector} from 'viem';
import {formatAbiItem} from 'viem/utils';

/** What viem's `decodeErrorResult` always knows besides the given ABI. */
const SOLIDITY_BUILTIN_ERRORS = [
	{type: 'error', name: 'Error', inputs: [{name: 'message', type: 'string'}]},
	{type: 'error', name: 'Panic', inputs: [{name: 'code', type: 'uint256'}]},
] as const satisfies Abi;

/**
 * The signature (`InvalidMessage(string)`) of the first error entry whose selector is the one
 * `data` starts with, in the order viem's `decodeErrorResult` tries them.
 */
export function signatureMatchingSelector(data: `0x${string}`, abi: Abi): string | undefined {
	const selector = data.slice(0, 10).toLowerCase();
	for (const entry of [...abi, ...SOLIDITY_BUILTIN_ERRORS]) {
		try {
			if (entry.type !== 'error') {
				continue;
			}
			const signature = formatAbiItem(entry);
			if (toFunctionSelector(signature) === selector) {
				return signature;
			}
		} catch {
			// a malformed entry declares nothing
		}
	}
	return undefined;
}

/**
 * The meaning of each `Panic(uint256)` code the Solidity compiler emits, as listed in the
 * Solidity documentation ("Panic via assert and Error via require").
 */
const PANIC_MEANINGS: Record<number, string> = {
	0x00: 'generic compiler panic',
	0x01: 'assert condition failed',
	0x11: 'arithmetic underflow or overflow',
	0x12: 'division or modulo by zero',
	0x21: 'conversion to an invalid enum value',
	0x22: 'incorrectly encoded storage byte array',
	0x31: 'pop() on an empty array',
	0x32: 'array index out of bounds',
	0x41: 'too much memory allocated',
	0x51: 'call to a zero-initialized internal function',
};

/** One argument of a call, an event or an error, as a person reads it. */
export function formatArgument(value: unknown): string {
	if (typeof value === 'string') {
		// An address reads better bare; any other string is quoted so an empty one stays visible.
		//  A contract chooses it, so no control character reaches a terminal: JSON leaves DEL and C1 as they are.
		return /^0x[0-9a-fA-F]{40}$/.test(value)
			? value
			: JSON.stringify(value).replace(
					/[\u007f-\u009f]/g,
					(character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
				);
	}
	if (typeof value === 'bigint') {
		return value.toString();
	}
	if (Array.isArray(value)) {
		return `[${value.map(formatArgument).join(',')}]`;
	}
	if (typeof value === 'object' && value !== null) {
		const fields = Object.entries(value).map(([name, field]) => `${name}: ${formatArgument(field)}`);
		return `{${fields.join(', ')}}`;
	}
	return String(value);
}

/**
 * Turn the revert data of a failed call into one human-readable reason: `InvalidMessage("")`
 * for a custom error declared in `abi`, `Error("msg")` for `require(false, "msg")`,
 * `Panic(0x11): arithmetic underflow or overflow` for a panic. `Error(string)` and
 * `Panic(uint256)` are always known, with or without an ABI.
 *
 * It never throws: data no ABI declares is reported with its selector and raw bytes, and data
 * whose selector matches an error but does not decode as its arguments is reported with that
 * error's signature and the raw bytes, because the caller is already building an error message
 * and a decoding failure must not replace it.
 */
export function decodeRevertData(data: `0x${string}`, abi?: Abi): string {
	if (data === '0x') {
		return 'no revert data (a bare revert(), or a failure that carries no reason)';
	}
	try {
		const {errorName, args} = decodeErrorResult({abi: abi ?? [], data});
		const argumentList = args ?? [];
		if (errorName === 'Panic' && argumentList.length === 1 && typeof argumentList[0] === 'bigint') {
			const code = argumentList[0];
			const meaning = code <= BigInt(Number.MAX_SAFE_INTEGER) ? PANIC_MEANINGS[Number(code)] : undefined;
			return `Panic(0x${code.toString(16)})${meaning ? `: ${meaning}` : ''}`;
		}
		return `${errorName}(${argumentList.map(formatArgument).join(', ')})`;
	} catch (e) {
		const matched =
			e instanceof AbiErrorSignatureNotFoundError ? undefined : signatureMatchingSelector(data, abi ?? []);
		if (matched) {
			return `an error whose selector ${data.slice(0, 10)} matches ${matched} but whose data could not be decoded (data ${data})`;
		}
		return `an error the ABI does not declare (selector ${data.slice(0, 10)}, data ${data})`;
	}
}

function isHexData(value: unknown): value is `0x${string}` {
	return typeof value === 'string' && /^0x([0-9a-fA-F]{2})*$/.test(value);
}

/**
 * Find the revert data in what a provider threw for a reverted `eth_call`.
 *
 * Nodes and provider wrappers disagree on where it goes: a raw JSON-RPC error carries it as
 * `data` (anvil, geth), some wrap it as `data.data`, and wrapping libraries nest the original
 * under `error` or `cause`. Those are searched, a few levels deep, and `undefined` means the
 * error carries no revert data at all (the node refused the call, for instance).
 */
export function extractRevertData(error: unknown): `0x${string}` | undefined {
	return findRevertData(error, 0);
}

/**
 * How Hardhat's network words a revert whose reason it knows. It has the artifact of every contract of
 * the project, so it also names the error of a contract further down the call that has no record.
 */
const REASON_GIVEN_BY_HARDHAT = /reverted with (custom error|reason string|panic code) /;

/** EIP-1193's code for a request the user refused in their wallet. */
const USER_REJECTED_REQUEST = 4001;

/**
 * The revert data of what a node or a wallet threw, when rocketh should name the reason in its place,
 * and `undefined` when that error is to be thrown as it is.
 *
 * Empty data proves no revert (a node can answer it for a sender who cannot pay). One of Hardhat's
 * errors that already names the reason is kept, for its Solidity stack trace and because the tests of
 * Hardhat projects look for its words.
 */
export function revertDataToName(error: unknown): `0x${string}` | undefined {
	const {code, message} = (error ?? {}) as {code?: unknown; message?: unknown};
	if (code === USER_REJECTED_REQUEST || (typeof message === 'string' && REASON_GIVEN_BY_HARDHAT.test(message))) {
		return undefined;
	}
	const data = extractRevertData(error);
	return data === '0x' ? undefined : data;
}

function findRevertData(error: unknown, depth: number): `0x${string}` | undefined {
	if (depth > 4 || typeof error !== 'object' || error === null) {
		return undefined;
	}
	const candidate = error as {data?: unknown; error?: unknown; cause?: unknown};
	if (isHexData(candidate.data)) {
		return candidate.data;
	}
	for (const nested of [candidate.data, candidate.error, candidate.cause]) {
		const found = findRevertData(nested, depth + 1);
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}
