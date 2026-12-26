/**
 * What forge compiled, for `@rocketh/core/solidity-trace` to turn a failure into Solidity lines: the code and
 * the source maps of every contract in `out/`, dependencies and test contracts included.
 *
 * `@rocketh/node`'s in-process chain loads it at the first failure, through `@rocketh/forge/solidity-build`,
 * when the project has a `foundry.toml`. Nothing of it goes in the typed artifacts or the deployment records.
 *
 * Function names inside a contract come from the AST, which forge writes with `ast = true` in `foundry.toml`.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {Abi, AbiFunction} from 'viem';
import {formatAbiItem, keccak256, stringToBytes, toFunctionSelector} from 'viem/utils';
import {
	basesOfAst,
	functionsOfAst,
	type SolidityBuild,
	type SolidityCode,
	type SolidityContract,
	type SolidityFunction,
	type SoliditySource,
} from '@rocketh/core/solidity-trace';
import {listJSONFiles} from './forge-artifacts.js';
import {readFoundryConfig, type FoundryConfig} from './foundry-config.js';

type Position = {start: number; length: number};
type References = Record<string, Record<string, Position[]>>;
type CodeJSON = {
	object?: string;
	sourceMap?: string;
	linkReferences?: References;
	immutableReferences?: Record<string, Position[]>;
};
type Metadata = {
	settings?: {
		compilationTarget?: Record<string, string>;
		optimizer?: {enabled?: boolean};
		viaIR?: boolean;
	};
	sources?: Record<string, {keccak256?: string; content?: string}>;
};
type ArtifactJSON = {
	abi?: {type?: string; stateMutability?: string}[];
	bytecode?: CodeJSON;
	deployedBytecode?: CodeJSON;
	methodIdentifiers?: Record<string, string>;
	rawMetadata?: string;
	metadata?: Metadata;
	ast?: unknown;
};

/** One artifact file. Its AST, the largest part, is read again when asked for. */
type Entry = {file: string; target: string; metadata: Metadata; writtenAt: number | undefined};

function readJSON<T>(file: string): T | undefined {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
	} catch {
		return undefined;
	}
}

/** Computes `read` once, when first asked. */
function once<T>(read: () => T): () => T {
	let known: {value: T} | undefined;
	return () => (known ??= {value: read()}).value;
}

const lengthOf = ({object}: SolidityCode) => (object.startsWith('0x') ? object.length - 2 : object.length) / 2;

function codeOf(json: CodeJSON | undefined): SolidityCode {
	return {
		object: json?.object ?? '',
		sourceMap: json?.sourceMap ?? '',
		variable: [
			...Object.values(json?.linkReferences ?? {}).flatMap((file) => Object.values(file).flat()),
			...Object.values(json?.immutableReferences ?? {}).flat(),
		],
	};
}

/** What of a contract takes value, as `SolidityContract.payable` names it. */
function payableOf(abi: NonNullable<ArtifactJSON['abi']>): Set<string> {
	return new Set(
		abi
			.filter(({stateMutability}) => stateMutability === 'payable')
			.map((entry) =>
				entry.type === 'function' ? toFunctionSelector(entry as AbiFunction).slice(2) : (entry.type ?? ''),
			),
	);
}

function errorsOf(abi: NonNullable<ArtifactJSON['abi']>): Record<string, string> {
	const errors = (abi as Abi).filter((entry) => entry.type === 'error');
	return Object.fromEntries(errors.map((error) => [toFunctionSelector(formatAbiItem(error)), error.name]));
}

/**
 * The path as an error shows it: nothing of the machine it is on. forge names a source by its path from the
 * root, but one outside of it, or behind a link of pnpm's, by a longer one.
 */
function shownPath(source: string): string {
	const normalized = source.replace(/\\/g, '/');
	const isOutside = path.posix.isAbsolute(normalized) || /^([A-Za-z]:|\.\.\/)/.test(normalized);
	const inPackage = normalized.lastIndexOf('node_modules/');
	if (inPackage >= 0 && (isOutside || normalized.includes('/.pnpm/'))) {
		return normalized.slice(inPackage);
	}
	return isOutside ? path.posix.basename(normalized) : normalized;
}

/**
 * Which source each number of a source map means, for the artifact at `file`. The numbers are those of ONE run
 * of the compiler, and `out/` holds what several left, so it is forge's cache that says which.
 */
function sourceNumbers(config: FoundryConfig, outFolder: string) {
	const infoFolder = path.join(outFolder, 'build-info');
	const buildIds = once(() => {
		const byFile = new Map<string, string>();
		type Artifact = {path?: string; build_id?: string};
		const cache = readJSON<{
			files?: Record<string, {artifacts?: Record<string, Record<string, Record<string, Artifact>>>}>;
		}>(path.resolve(config.root, config.cache, 'solidity-files-cache.json'));
		for (const {artifacts} of Object.values(cache?.files ?? {})) {
			for (const versions of Object.values(artifacts ?? {})) {
				for (const profiles of Object.values(versions)) {
					for (const {path: artifactPath, build_id} of Object.values(profiles)) {
						if (artifactPath && build_id) {
							byFile.set(path.resolve(outFolder, artifactPath), build_id);
						}
					}
				}
			}
		}
		return byFile;
	});
	const builds = new Map<string, Record<string, string> | undefined>();
	// without the cache, only when there is no doubt
	const onlyOne = once(() => {
		const all = listJSONFiles(infoFolder);
		return all.length === 1 ? path.basename(all[0], '.json') : undefined;
	});
	/** The run of the compiler that wrote an artifact. */
	const buildIdOf = (file: string): string | undefined => buildIds().get(file) ?? onlyOne();
	const of = (file: string): Record<string, string> | undefined => {
		const id = buildIdOf(file);
		if (id === undefined) {
			return undefined;
		}
		if (!builds.has(id)) {
			builds.set(
				id,
				readJSON<{source_id_to_path?: Record<string, string>}>(path.join(infoFolder, `${id}.json`))?.source_id_to_path,
			);
		}
		return builds.get(id);
	};
	return {of, buildIdOf};
}

export type SolidityBuildOptions = {
	/** The project root, holding `foundry.toml` (default: the current folder). */
	root?: string;
};

/** What forge compiled in a project, or `undefined` when it has no `foundry.toml` or no `out/`. */
export function readSolidityBuild(options: SolidityBuildOptions = {}): SolidityBuild | undefined {
	const config = readFoundryConfig(options.root);
	const outFolder = path.resolve(config.root, config.out);
	if (!config.found || !fs.existsSync(outFolder)) {
		return undefined;
	}
	const numbers = sourceNumbers(config, outFolder);
	/** Interfaces and abstract contracts too: they have no code, and functions that others inherit. */
	const entries: Entry[] = [];
	const contracts: SolidityContract[] = [];
	const writtenAtOf = (file: string) => fs.statSync(file, {throwIfNoEntry: false})?.mtimeMs;
	/** Not one of a later build, whose functions are elsewhere. */
	const astOf = ({file, writtenAt}: Entry) => {
		const ast = readJSON<ArtifactJSON>(file)?.ast;
		return writtenAtOf(file) === writtenAt ? ast : undefined;
	};

	/**
	 * The functions of a source, from the AST of any contract in it that was compiled from the same text. The
	 * numbers in an AST are those of one run of the compiler, so with that of another run no `contractId` is given.
	 */
	function functionsOf(source: string, hash: string, buildId: string | undefined): SolidityFunction[] | undefined {
		const isOfBuild = ({file}: Entry) => buildId !== undefined && numbers.buildIdOf(file) === buildId;
		const ofSource = entries.filter(
			({target, metadata}) => target === source && metadata.sources?.[source]?.keccak256 === hash,
		);
		for (const entry of [...ofSource.filter(isOfBuild), ...ofSource.filter((entry) => !isOfBuild(entry))]) {
			const ast = astOf(entry);
			if (ast) {
				const functions = functionsOfAst(ast);
				return isOfBuild(entry) ? functions : functions.map(({contractId: _, ...fn}) => fn);
			}
		}
		return undefined;
	}

	const sources = new Map<string, SoliditySource>();
	function sourceOf(name: string, metadata: Metadata, buildId: string | undefined): SoliditySource | undefined {
		const compiled = metadata.sources?.[name];
		if (!compiled?.keccak256) {
			return undefined;
		}
		const key = `${name}\n${compiled.keccak256}\n${buildId}`;
		let source = sources.get(key);
		if (!source) {
			let content = compiled.content;
			if (content === undefined) {
				try {
					const onDisk = fs.readFileSync(path.resolve(config.root, name), 'utf8');
					// changed since: its lines are others now
					content = keccak256(stringToBytes(onDisk)) === compiled.keccak256 ? onDisk : undefined;
				} catch {
					content = undefined;
				}
			}
			const functions = functionsOf(name, compiled.keccak256, buildId);
			source = {path: shownPath(name), ...(content !== undefined && {content}), ...(functions && {functions})};
			sources.set(key, source);
		}
		return source;
	}

	for (const file of listJSONFiles(outFolder)) {
		const writtenAt = writtenAtOf(file);
		const json = readJSON<ArtifactJSON>(file);
		if (!json || typeof json !== 'object' || !Array.isArray(json.abi) || !json.deployedBytecode) {
			continue;
		}
		let metadata = json.metadata;
		if (!metadata?.settings && typeof json.rawMetadata === 'string') {
			try {
				metadata = JSON.parse(json.rawMetadata) as Metadata;
			} catch {
				metadata = undefined;
			}
		}
		const [target, name] = Object.entries(metadata?.settings?.compilationTarget ?? {})[0] ?? [];
		if (!metadata || !target || !name) {
			continue;
		}
		const entry: Entry = {file, target, metadata, writtenAt};
		entries.push(entry);
		if (lengthOf(codeOf(json.deployedBytecode)) === 0) {
			continue;
		}
		const {optimizer, viaIR} = metadata.settings ?? {};
		const compiled = metadata;
		const buildId = numbers.buildIdOf(file);
		contracts.push({
			name,
			creation: codeOf(json.bytecode),
			deployed: codeOf(json.deployedBytecode),
			methodIdentifiers: json.methodIdentifiers ?? {},
			hasReceive: json.abi.some(({type}) => type === 'receive'),
			hasFallback: json.abi.some(({type}) => type === 'fallback'),
			payable: payableOf(json.abi),
			errors: errorsOf(json.abi),
			get bases() {
				return bases();
			},
			compiledWith: viaIR ? 'via-ir' : optimizer?.enabled === false ? 'no-optimizer' : 'optimizer',
			source(id) {
				const sourceName = numbers.of(file)?.[id];
				return sourceName === undefined ? undefined : sourceOf(sourceName, compiled, buildId);
			},
		});
		const bases = once(() => basesOfAst(astOf(entry), name));
	}

	const deployedByLength = new Map<number, SolidityContract[]>();
	for (const contract of contracts) {
		const length = lengthOf(contract.deployed);
		deployedByLength.set(length, [...(deployedByLength.get(length) ?? []), contract]);
	}
	return {
		candidates: (kind, length) =>
			kind === 'deployed'
				? (deployedByLength.get(length) ?? [])
				: contracts.filter(({creation}) => lengthOf(creation) <= length),
	};
}
