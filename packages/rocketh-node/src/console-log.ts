import {AsyncLocalStorage} from 'node:async_hooks';
import {isDiagnosticRequest} from 'rocketh';

/**
 * Solidity's `console.log` on the in-process chain: which of the lines a contract logs are given to the
 * user, and when. As Hardhat's network does, each execution the user asked for gives its lines, a revert
 * included, and the estimate made before a transaction does not, unless it is what fails: the transaction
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

export function consoleLogRouter(receive: ConsoleLogReceiver): {
	/** For webevm, with `estimateGas: 'first'`. It is called while the request that ran the contract runs. */
	onLog(entry: Entry): void;
	/** `request`, whose lines are told apart from those of the requests made at the same time. */
	wrap(request: Request): Request;
} {
	const running = new AsyncLocalStorage<RequestLines>();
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
			receive(message);
		},
		wrap: (request) => (args) => {
			const lines: RequestLines = {isDiagnostic: isDiagnosticRequest(args), given: false, estimated: []};
			return running.run(lines, async () => {
				try {
					return await request(args);
				} catch (error) {
					if (!lines.given) {
						for (const line of lines.estimated) {
							// what the caller's function throws must not hide why the request failed
							try {
								receive(line);
							} catch (thrown) {
								console.error('the receiver of console.log lines threw:', thrown);
							}
						}
					}
					throw error;
				}
			});
		},
	};
}
