import {AsyncLocalStorage} from 'node:async_hooks';
import {isDiagnosticRequest} from 'rocketh';

/**
 * Solidity's `console.log` on the in-process chain: which of the lines a contract logs are given to the
 * user, and when. As Hardhat's network does, each execution the user asked for gives its lines, a revert
 * included, and the estimate made before a transaction does not, unless the contract fails in it: the transaction
 * is then never sent, and those are the only lines there are.
 */

/** What of webevm's `ConsoleLogEntry` is read here. No exported type may name one of its packages. */
type Entry = {message: string; source: string};

/** The lines of one request, by what ran the contract. */
type RequestLines = {
	/** It explains a transaction that already gave them. */
	readonly isDiagnostic: boolean;
	given: boolean;
	estimated: string[];
};

type Request = (args: {method: string; params?: unknown}) => Promise<unknown>;

export type ConsoleLogReceiver = (line: string) => void;

/**
 * Whether a request failed because the contract did: it reverted, or used all the gas. A transaction can also be
 * refused after its gas was estimated, for its nonce or a sender who cannot pay; Hardhat prints nothing then.
 */
function isOfTheExecution(error: unknown): boolean {
	const {code, message} = (error ?? {}) as {code?: unknown; message?: unknown};
	return code === 3 || (typeof message === 'string' && message.startsWith('gas required exceeds allowance'));
}

export function consoleLogRouter(receive: ConsoleLogReceiver): {
	/** For webevm, with `estimateGas: 'first'`. It is called while the request that ran the contract runs. */
	onLog(entry: Entry): void;
	/** `request`, whose lines are told apart from those of the requests made at the same time. */
	wrap(request: Request): Request;
} {
	const running = new AsyncLocalStorage<RequestLines>();
	/** What the caller's function throws, or rejects with, must not change what the request does. */
	const give = (line: string): void => {
		const report = (thrown: unknown) => console.error('the function given as `consoleLog` threw:', thrown);
		try {
			const returned: unknown = receive(line);
			if (returned instanceof Promise) {
				returned.catch(report);
			}
		} catch (thrown) {
			report(thrown);
		}
	};
	return {
		onLog({message, source}) {
			// none for a block the chain mines by itself
			const lines = running.getStore();
			if (lines?.isDiagnostic) {
				return;
			}
			if (lines && source !== 'transaction' && source !== 'eth_call') {
				lines.estimated.push(message);
				return;
			}
			if (lines) {
				lines.given = true;
			}
			give(message);
		},
		wrap: (request) => (args) => {
			const lines: RequestLines = {isDiagnostic: isDiagnosticRequest(args), given: false, estimated: []};
			return running.run(lines, async () => {
				try {
					return await request(args);
				} catch (error) {
					if (!lines.given && isOfTheExecution(error)) {
						lines.estimated.forEach(give);
					}
					throw error;
				}
			});
		},
	};
}
