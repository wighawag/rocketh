import fs from 'node:fs';
import path from 'node:path';
import {logs} from 'named-logs';
import {
	writeTypedArtifacts,
	type CompiledContract,
	type TypedArtifactData,
	type TypedArtifactsDestination,
	type TypedArtifactsMode,
} from '@rocketh/node/typed-artifacts';
import {readFoundryConfig, type FoundryConfig} from './foundry-config.js';

const logger = logs('@rocketh/forge');

/** A contract forge compiled, read from `out/<File>.sol/<Contract>.json`. */
export type ForgeContract = {
	/** The source path solc compiled it from, relative to the project root (`src/Counter.sol`). */
	sourceName: string;
	contractName: string;
	/** The artifact file it was read from. Absolute. */
	artifactPath: string;
	/** The artifact in rocketh's `Artifact` shape, as the typed-artifacts module exports it. */
	artifact: TypedArtifactData & {
		contractName: string;
		sourceName: string;
		abi: readonly unknown[];
		bytecode: `0x${string}`;
		deployedBytecode: `0x${string}`;
		metadata: string;
		linkReferences: Record<string, unknown>;
		deployedLinkReferences: Record<string, unknown>;
	};
};

type ForgeArtifactJSON = {
	abi?: unknown[];
	bytecode?: {object?: string; linkReferences?: Record<string, unknown>};
	deployedBytecode?: {object?: string; linkReferences?: Record<string, unknown>};
	rawMetadata?: string;
	metadata?: unknown;
	storageLayout?: unknown;
};

type SolcMetadata = {
	settings?: {compilationTarget?: Record<string, string>};
	output?: {devdoc?: unknown; userdoc?: unknown};
};

function hex(value: string | undefined): `0x${string}` {
	if (!value) {
		return '0x';
	}
	return (value.startsWith('0x') ? value : `0x${value}`) as `0x${string}`;
}

export function listJSONFiles(folder: string): string[] {
	const result: string[] = [];
	const walk = (dir: string) => {
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, {withFileTypes: true});
		} catch {
			return;
		}
		for (const entry of entries) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				// forge's build info: compiler input and output, not artifacts
				if (dir === folder && entry.name === 'build-info') {
					continue;
				}
				walk(full);
			} else if (entry.name.endsWith('.json')) {
				result.push(full);
			}
		}
	};
	walk(folder);
	return result.sort();
}

/**
 * Parse one forge artifact file, or return `undefined` when the file is not a contract artifact
 * (forge writes other JSON into `out/`, its cache for instance).
 */
export function parseForgeArtifact(artifactPath: string, content: string): ForgeContract | undefined {
	let json: ForgeArtifactJSON;
	try {
		json = JSON.parse(content);
	} catch {
		return undefined;
	}
	if (!json || typeof json !== 'object' || !Array.isArray(json.abi) || !json.bytecode) {
		return undefined;
	}
	let metadataString: string | undefined = typeof json.rawMetadata === 'string' ? json.rawMetadata : undefined;
	if (!metadataString && json.metadata && typeof json.metadata === 'object') {
		metadataString = JSON.stringify(json.metadata);
	} else if (!metadataString && typeof json.metadata === 'string') {
		metadataString = json.metadata;
	}
	if (!metadataString) {
		logger.warn(`skipping ${artifactPath}: it has no solc metadata (rawMetadata)`);
		return undefined;
	}
	let metadata: SolcMetadata;
	try {
		metadata = JSON.parse(metadataString);
	} catch {
		logger.warn(`skipping ${artifactPath}: its solc metadata is not JSON`);
		return undefined;
	}
	const target = Object.entries(metadata.settings?.compilationTarget ?? {})[0];
	if (!target) {
		logger.warn(`skipping ${artifactPath}: its solc metadata names no compilation target`);
		return undefined;
	}
	const [sourceName, contractName] = target;

	const artifact: ForgeContract['artifact'] = {
		contractName,
		sourceName,
		abi: json.abi,
		bytecode: hex(json.bytecode.object),
		deployedBytecode: hex(json.deployedBytecode?.object),
		linkReferences: json.bytecode.linkReferences ?? {},
		deployedLinkReferences: json.deployedBytecode?.linkReferences ?? {},
		metadata: metadataString,
	};
	if (metadata.output?.devdoc) {
		artifact.devdoc = metadata.output.devdoc;
	}
	if (metadata.output?.userdoc) {
		artifact.userdoc = metadata.output.userdoc;
	}
	if (json.storageLayout) {
		artifact.storageLayout = json.storageLayout;
	}
	return {sourceName, contractName, artifactPath, artifact};
}

/**
 * Every contract in forge's `out/`, ordered by source path then contract name. A contract compiled
 * by several solc versions (forge then writes `<Contract>.<version>.json` files) is kept once, the
 * first in that order, with a warning.
 */
export function readForgeArtifacts(config: Pick<FoundryConfig, 'root' | 'out'>): ForgeContract[] {
	const outFolder = path.resolve(config.root, config.out);
	if (!fs.existsSync(outFolder)) {
		throw new Error(`forge's output folder ${outFolder} does not exist: run \`forge build\` first`);
	}
	const byName = new Map<string, ForgeContract>();
	for (const file of listJSONFiles(outFolder)) {
		const contract = parseForgeArtifact(file, fs.readFileSync(file, 'utf8'));
		if (!contract) {
			continue;
		}
		const key = `${contract.sourceName}:${contract.contractName}`;
		const existing = byName.get(key);
		if (existing) {
			logger.warn(
				`${key} was compiled more than once (${path.relative(outFolder, existing.artifactPath)} and ${path.relative(
					outFolder,
					file,
				)}); using the first`,
			);
			continue;
		}
		byName.set(key, contract);
	}
	return [...byName.values()].sort((a, b) =>
		a.sourceName === b.sourceName
			? a.contractName < b.contractName
				? -1
				: a.contractName > b.contractName
					? 1
					: 0
			: a.sourceName < b.sourceName
				? -1
				: 1,
	);
}

function isUnder(file: string, folder: string): boolean {
	if (folder === '' || folder === '.') {
		return true;
	}
	return file === folder || file.startsWith(folder.endsWith('/') ? folder : `${folder}/`);
}

/**
 * Whether a contract belongs in the typed artifacts. By default, what the project DEPLOYS: the
 * contracts of its `src` folder, without test (`.t.sol`) and script (`.s.sol`) files and without
 * anything under its `test`, `script` and library folders (forge-std among them). `sources`
 * replaces the `src` folder with a list of folders or files, relative to the root, for a project
 * that also deploys a contract from a library (an OpenZeppelin proxy, for instance).
 */
export function isDeployableSource(
	sourceName: string,
	config: Pick<FoundryConfig, 'src' | 'test' | 'script' | 'libs'>,
	sources?: readonly string[],
): boolean {
	if (sourceName.endsWith('.t.sol') || sourceName.endsWith('.s.sol')) {
		return false;
	}
	if (sources && sources.length > 0) {
		return sources.some((s) => isUnder(sourceName, s.replace(/^\.\//, '').replace(/\/$/, '')));
	}
	if (!isUnder(sourceName, config.src)) {
		return false;
	}
	for (const excluded of [config.test, config.script, ...config.libs]) {
		if (excluded !== config.src && isUnder(sourceName, excluded) && !isUnder(config.src, excluded)) {
			return false;
		}
	}
	return true;
}

/** The contracts handed to the shared typed-artifacts writer, under their unambiguous names. */
export function toCompiledContracts(contracts: readonly ForgeContract[]): CompiledContract[] {
	return contracts.map((c) => ({
		fullName: `${c.sourceName}/${c.contractName}`,
		contractName: c.contractName,
		artifact: c.artifact,
	}));
}

/**
 * Whether solc metadata lists a source without its content: forge's default, which lists each source
 * by hash and URL only (\`use_literal_content = true\` in foundry.toml puts the content in).
 */
export function missingSourceContent(metadata: string): boolean {
	try {
		const sources = JSON.parse(metadata)?.sources ?? {};
		return Object.values(sources).some(
			(source) => !source || typeof (source as {content?: unknown}).content !== 'string',
		);
	} catch {
		return false;
	}
}

/**
 * The warning for contracts whose metadata has no source content: rocketh records the metadata with
 * each deployment, and \`rocketh-verify\` builds the explorer's input from the sources in it.
 */
function missingSourceContentWarning(contracts: readonly ForgeContract[]): string | undefined {
	const names = [
		...new Set(contracts.filter((c) => missingSourceContent(c.artifact.metadata)).map((c) => c.contractName)),
	].sort();
	if (names.length === 0) {
		return undefined;
	}
	const shown = names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', ');
	return `the solc metadata of ${names.length} contract${names.length === 1 ? '' : 's'} (${shown}) has no source content, forge's default: rocketh records that metadata with each deployment, and rocketh-verify cannot verify a deployment whose metadata lacks its sources. Add \`use_literal_content = true\` to foundry.toml's profile and run \`forge build\` again before deploying. A deployment already made from such a build keeps its metadata: rocketh reuses it while its bytecode is unchanged, so only a new deployment (\`rocketh --reset\`, say) can be verified.`;
}

export type GenerateForgeArtifactsOptions = {
	/** The project root, holding `foundry.toml` (default: the current directory). */
	root?: string;
	/** Overrides `foundry.toml`'s `out`. */
	out?: string;
	/** Overrides `foundry.toml`'s `src`. */
	src?: string;
	/** Folders or files (relative to the root) whose contracts are generated, instead of `src`. */
	sources?: readonly string[];
	/** Where to write (default: `generated`, in `javascript` mode, as hardhat-deploy does). */
	destinations?: readonly {folder: string; mode?: TypedArtifactsMode}[];
};

export const DEFAULT_TYPED_ARTIFACTS_FOLDER = 'generated';
export const DEFAULT_TYPED_ARTIFACTS_MODE: TypedArtifactsMode = 'javascript';

/**
 * Generate typed artifacts from forge's `out/`: the same modules hardhat-deploy generates from
 * Hardhat's artifacts (`artifacts.Counter`, typed `as const`), written by the same writer.
 */
export function generateForgeArtifacts(options: GenerateForgeArtifactsOptions = {}): {
	config: FoundryConfig;
	contracts: ForgeContract[];
	destinations: TypedArtifactsDestination[];
	warnings: string[];
} {
	const fromFile = readFoundryConfig(options.root);
	const config: FoundryConfig = {
		...fromFile,
		out: options.out ?? fromFile.out,
		src: options.src ?? fromFile.src,
	};
	const contracts = readForgeArtifacts(config).filter((c) => isDeployableSource(c.sourceName, config, options.sources));
	const destinations: TypedArtifactsDestination[] = (
		options.destinations ?? [{folder: DEFAULT_TYPED_ARTIFACTS_FOLDER}]
	).map((d) => ({
		folder: path.resolve(config.root, d.folder),
		mode: d.mode ?? DEFAULT_TYPED_ARTIFACTS_MODE,
	}));
	writeTypedArtifacts(toCompiledContracts(contracts), destinations);
	const warnings: string[] = [];
	const sourceContentWarning = missingSourceContentWarning(contracts);
	if (sourceContentWarning) {
		warnings.push(sourceContentWarning);
		logger.warn(sourceContentWarning);
	}
	return {config, contracts, destinations, warnings};
}
