import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {addSolidityTrace, addToMessage, failureTraceOf, hideFailureTrace} from '@rocketh/core';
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

/** The reader of the project in `folder`, or `undefined` when it is not one of forge's that can be read. */
export function findBuildReader(folder = '.'): (() => Promise<SolidityBuild | undefined>) | undefined {
	const root = resolve(folder);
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
			// what goes wrong in an explanation must not take the place of what it explains
			await explain(error, readBuild).catch(() => undefined);
			throw error;
		}
	};
}

async function explain(error: unknown, readBuild: () => Promise<SolidityBuild | undefined>): Promise<void> {
	const trace = failureTraceOf(error);
	if (!trace || !(error instanceof Error)) {
		return;
	}
	hideFailureTrace(error, trace);
	const build = await readBuild();
	if (!build) {
		return;
	}
	let explained: ReturnType<typeof explainFailure>;
	const explanation = () => (explained ??= explainFailure(trace, {build}));
	if (trace.frames[0].output === '0x') {
		// there is nothing else to say why, so it goes in the message
		const reason = explanation()?.reason;
		if (reason) {
			addToMessage(error, `Reason: ${reason}`);
			Object.defineProperty(error, 'solidityReason', {value: reason, configurable: true});
		}
	}
	addSolidityTrace(error, () => formatPlaces(explanation()?.places ?? []).join('\n'));
}
