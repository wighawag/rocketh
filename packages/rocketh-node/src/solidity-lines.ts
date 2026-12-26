import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {addSolidityTrace, addToMessage, failureTraceOf} from '@rocketh/core';
import {explainFailure, formatPlaces, type SolidityBuild} from '@rocketh/core/solidity-trace';

/**
 * The Solidity lines of a failure on the in-process chain, for a project that compiles with forge. The chain
 * says what ran (webevm's `traceFailures`), forge's `out/` says what it was compiled from, and the error the
 * chain throws gets the lines in its stack, and a reason when the contract gave none.
 *
 * All of it is optional: without a `foundry.toml`, without `@rocketh/forge`, or with a webevm or an evm2-wasm
 * older than the feature, the chain is what it was. Nothing is read before the first failure.
 */

type Request = (args: {method: string; params?: unknown}) => Promise<unknown>;

/** What of `@rocketh/forge/solidity-build` is used here. It depends on this package, so it is looked for by name. */
type BuildReader = {readSolidityBuild(options: {root: string}): SolidityBuild | undefined};

/** The reader of the project in `root`, or `undefined` when it is not one of forge's that can be read. */
export function findBuildReader(root: string = process.cwd()): (() => Promise<SolidityBuild | undefined>) | undefined {
	if (!existsSync(join(root, 'foundry.toml'))) {
		return undefined;
	}
	let file: string;
	try {
		file = createRequire(join(root, 'noop.js')).resolve('@rocketh/forge/solidity-build');
	} catch {
		return undefined;
	}
	let build: Promise<SolidityBuild | undefined> | undefined;
	return () =>
		(build ??= import(pathToFileURL(file).href)
			.then((reader: BuildReader) => reader.readSolidityBuild({root}))
			.catch(() => undefined));
}

/** `request`, whose errors say where in the Solidity source they come from. */
export function withSolidityLines(request: Request, readBuild: () => Promise<SolidityBuild | undefined>): Request {
	return async (args) => {
		try {
			return await request(args);
		} catch (error) {
			const trace = failureTraceOf(error);
			if (trace && error instanceof Error) {
				const build = await readBuild();
				if (build) {
					const hasData = trace.frames[0].output !== '0x';
					let explained: ReturnType<typeof explainFailure>;
					const explain = () => (explained ??= explainFailure(trace, {build}));
					if (!hasData) {
						// there is nothing else to say why, so it goes in the message
						const reason = attempt(() => explain()?.reason);
						if (reason) {
							addToMessage(error, `Reason: ${reason}`);
							Object.defineProperty(error, 'solidityReason', {value: reason, configurable: true});
						}
					}
					addSolidityTrace(error, () => formatPlaces(explain()?.places ?? []).join('\n'));
				}
			}
			throw error;
		}
	};
}

/** What goes wrong in an explanation must not take the place of what it explains. */
function attempt<T>(run: () => T): T | undefined {
	try {
		return run();
	} catch {
		return undefined;
	}
}
