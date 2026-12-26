/**
 * An error that says where in the Solidity source it comes from: how the lines are put on it, and passed from
 * the error a node threw to the one rocketh makes of it. What finds the lines is in
 * `@rocketh/core/solidity-trace`, apart, since every app that uses rocketh has this module.
 */

type Hex = `0x${string}`;

export type FailedFrame = {
	readonly kind: string;
	/** 0 for the call itself. A frame's parent is the closest one before it with a smaller depth. */
	readonly depth: number;
	readonly to?: Hex;
	readonly codeAddress?: Hex;
	readonly value: bigint;
	readonly gasLimit: bigint;
	readonly input: Hex;
	readonly output: Hex;
	/** Absent when it succeeded. */
	readonly failure?: string;
	readonly stop?: string;
	readonly lastPc?: number;
	readonly jumps: readonly number[];
	readonly jumpsDropped: boolean;
	readonly dataDropped?: boolean;
};

export type FailureTrace = {
	/** In the order they were entered, the call itself first. */
	readonly frames: readonly FailedFrame[];
	/** The code of the contracts that failed, by address. That of a creation is its `input`. */
	readonly codes?: Readonly<Record<string, Hex>>;
	readonly intrinsicGas?: bigint;
	/** What a transaction would have been charged. */
	readonly gasUsed?: bigint;
};

/** Where a trace is kept once it was read, as a test runner prints all that an error has a name for. */
const TRACE = Symbol.for('@rocketh/core:failure-trace');

/** Keep the trace of an error for `failureTraceOf` only. */
export function hideFailureTrace(error: Error, trace: FailureTrace): void {
	Object.defineProperty(error, TRACE, {value: trace, configurable: true});
	delete (error as {trace?: unknown}).trace;
}

/** The trace in what a node threw: on the error itself, or on what it was made from. */
export function failureTraceOf(error: unknown): FailureTrace | undefined {
	for (let e = error, depth = 0; typeof e === 'object' && e !== null && depth < 8; depth++) {
		const thrown = e as {[TRACE]?: FailureTrace; trace?: Partial<FailureTrace>; cause?: unknown};
		const trace = thrown[TRACE] ?? thrown.trace;
		if (Array.isArray(trace?.frames) && trace.frames.length > 0) {
			return trace as FailureTrace;
		}
		e = thrown.cause;
	}
	return undefined;
}

/** An error that says where in the Solidity source it comes from. */
export type WithSolidityTrace = {
	/** Lines as `formatPlaces` of `@rocketh/core/solidity-trace` writes them, joined. Not enumerable. */
	readonly solidityTrace?: string;
	/** Why it failed, when the contract gave no reason. Also at the end of the message. */
	readonly solidityReason?: string;
};

export function solidityTraceOf(error: unknown): string | undefined {
	const trace = (error as WithSolidityTrace | null | undefined)?.solidityTrace;
	return typeof trace === 'string' && trace !== '' ? trace : undefined;
}

/**
 * Puts Solidity lines in the `stack` of an error, above the JavaScript ones, and on it as `solidityTrace`. Its
 * message does not change: tests compare it, and apps show it.
 *
 * `trace` is asked for once, when either is first read. A test that expects a revert reads neither.
 */
export function addSolidityTrace(error: Error, trace: () => string | undefined): void {
	let known: {trace: string | undefined} | undefined;
	const lines = () => {
		if (!known) {
			// first, so that a failure below is not met again
			known = {trace: undefined};
			try {
				known.trace = trace() || undefined;
			} catch {
				// what went wrong here must not hide the error it is about
			}
		}
		return known.trace;
	};
	let stack: unknown = error.stack;
	const define = (name: string, descriptor: PropertyDescriptor) =>
		Object.defineProperty(error, name, {configurable: true, enumerable: false, ...descriptor});
	try {
		define('solidityTrace', {get: lines});
		define('stack', {
			get: () => {
				const added = typeof stack === 'string' ? lines() : undefined;
				if (added === undefined) {
					return stack;
				}
				const text = stack as string;
				const indented = added.replace(/^/gm, '    ');
				// the first line of JavaScript, after a message of any number of lines
				const afterMessage =
					error.message && text.includes(error.message) ? text.indexOf(error.message) + error.message.length : 0;
				const first = text.indexOf('\n    at ', afterMessage);
				return first < 0 ? `${text}\n${indented}` : `${text.slice(0, first)}\n${indented}${text.slice(first)}`;
			},
			set: (value: unknown) => {
				stack = value;
			},
		});
	} catch {
		// a frozen error keeps what it had
	}
}

/**
 * Appends one line to the message of an error, in its stack too, which holds the message it was made with.
 */
export function addToMessage(error: Error, line: string): void {
	const {message, stack} = error;
	try {
		error.message = `${message}\n${line}`;
		if (typeof stack === 'string' && message && stack.includes(message)) {
			error.stack = stack.replace(message, () => `${message}\n${line}`);
		}
	} catch {
		// frozen: as above
	}
}

/** Puts on `error`, made from `cause`, the lines of `cause`, with contracts by the names `nameOf` knows. */
export function takeSolidityTrace(error: Error, cause: unknown, nameOf?: (address: Hex) => string | undefined): void {
	if (typeof cause === 'object' && cause !== null && 'solidityTrace' in cause) {
		addSolidityTrace(error, () => {
			const trace = solidityTraceOf(cause);
			return trace && nameOf ? nameAddresses(trace, nameOf) : trace;
		});
	}
}

/** `text` with the address of every contract that has a name replaced by it. */
export function nameAddresses(text: string, nameOf: (address: Hex) => string | undefined): string {
	return text.replace(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g, (address) => nameOf(address as Hex) ?? address);
}
