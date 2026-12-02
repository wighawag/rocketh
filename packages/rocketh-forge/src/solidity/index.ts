import fs from 'node:fs';
import path from 'node:path';
import {logs} from 'named-logs';
import type {ExecutionParams} from '@rocketh/core/types';

/** The provider a rocketh run takes. */
type EIP1193CoreProvider = NonNullable<ExecutionParams['provider']>;
import {readFoundryConfig, type FoundryConfig} from '../foundry-config.js';
import {readForgeArtifacts} from '../forge-artifacts.js';
import {anvilFixtureChain, type FixtureChainFactory} from './fixture-chain.js';
import {readAllEnvironmentRecords, type DeploymentRecord, type DeploymentSource} from './records.js';
import {
	DEPLOYMENTS_FILE,
	ENVIRONMENT_VARIABLE,
	FIXTURE_CHAIN_ID,
	INTERFACES_FILE,
	deploymentsSource,
	fixtureCodeChecks,
	interfacesSource,
	resolveAccessors,
	type Accessor,
	type FixtureData,
} from './generate.js';

const logger = logs('@rocketh/forge');

export const DEFAULT_SOLIDITY_FOLDER = 'generated/solidity';
export const DEFAULT_DEPLOYMENTS_FOLDER = 'deployments';

/**
 * Runs the project's deploy scripts against `provider` and returns the deployments they made. The
 * default runs them with `@rocketh/node`, as the `rocketh` command does, in a `memory` run (nothing
 * is saved to `deployments/`).
 */
export type DeployScriptsRunner = (provider: EIP1193CoreProvider) => Promise<Record<string, DeploymentRecord>>;

export type GenerateSolidityOptions = {
	/** The project root, holding `foundry.toml` and the rocketh config (default: the current directory). */
	root?: string;
	/** Overrides `foundry.toml`'s `out`. */
	out?: string;
	/** Where to generate, relative to the root (default `generated/solidity`). */
	output?: string;
	/** The folder of the environments' records, relative to the root (default `deployments`). */
	deployments?: string;
	/** Only these environments' records (default: every environment with records). */
	environments?: readonly string[];
	/**
	 * The solc version `Deployments.g.sol` is compiled by (`0.8.28`): deployed contracts compiled by
	 * another get an interface. Default: foundry.toml's \`solc\` / \`solc_version\` in its active
	 * profile, else the version most deployed contracts were compiled by.
	 */
	solc?: string;
	/** Whether to make the fixture for `forge test` (default `true`). */
	fixture?: boolean;
	/** Where the fixture is made (default: anvil, see `anvilFixtureChain`). */
	fixtureChain?: FixtureChainFactory;
	/**
	 * The command a stale fixture tells the user to run: the commands that generated it, with their
	 * options (default \`REGENERATE_COMMAND\`, without options).
	 */
	regenerateCommand?: string;
	/** How the deploy scripts are run for the fixture (default: `@rocketh/node`). */
	runDeployScripts?: DeployScriptsRunner;
};

export type GenerateSolidityResult = {
	config: FoundryConfig;
	accessors: Accessor[];
	sources: DeploymentSource[];
	/** Files written, relative to the root. */
	files: string[];
	warnings: string[];
	/** Set when `foundry.toml` does not seem to let forge read the files the generated code reads. */
	fsPermissionsHint?: string;
};

function writeIfDifferent(filepath: string, content: string): boolean {
	try {
		if (fs.readFileSync(filepath, 'utf8') === content) {
			return false;
		}
	} catch {}
	fs.mkdirSync(path.dirname(filepath), {recursive: true});
	fs.writeFileSync(filepath, content);
	return true;
}

function toPosix(p: string): string {
	return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '');
}

function jsonWithBigInts(value: unknown): string {
	return JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
}

/** The default deploy-script runner: `@rocketh/node`'s, in a `memory` run on the fixture chain. */
export const runDeployScriptsWithRocketh: DeployScriptsRunner = async (provider) => {
	const {loadAndExecuteDeploymentsFromFiles} = await import('@rocketh/node');
	const env = await loadAndExecuteDeploymentsFromFiles({
		provider,
		// a fresh chain made for the test, never a network: nothing is saved, nothing is asked
		saveDeployments: false,
		askBeforeProceeding: false,
		// the fixture is the deployment as it ends up, Safe-owned steps included: an account rocketh
		//  cannot sign for is impersonated, as it is when rehearsing on a fork (ADR 0014), and funded,
		//  since nothing on a chain fresh from genesis pays its gas
		autoImpersonate: true,
		fundImpersonatedAccounts: true,
	});
	return env.deployments as unknown as Record<string, DeploymentRecord>;
};

function fsPermissionsHint(config: FoundryConfig, readable: string[]): string | undefined {
	const text = config.text ?? '';
	const missing = readable.filter((folder) => {
		if (!/fs_permissions/.test(text)) {
			return true;
		}
		const escaped = folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const top = folder.split('/')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		return (
			!new RegExp(`path\\s*=\\s*["'](\\./)?(${escaped}|${top})/?["']`).test(text) &&
			!/path\s*=\s*["']\.\/?["']/.test(text)
		);
	});
	if (missing.length === 0) {
		return undefined;
	}
	return `forge needs read access to ${missing.join(' and ')} for the generated code to read deployments. Add to the [profile.default] of foundry.toml:\n\nfs_permissions = [${readable
		.map((folder) => `{access = "read", path = "./${folder}"}`)
		.join(', ')}]`;
}

/**
 * Generate the Solidity access layer: the `Deployer` with its typed accessors, and (unless
 * disabled) the fixture `forge test` reads by default, made by running the deploy scripts on a
 * fresh chain.
 */
export async function generateSolidity(options: GenerateSolidityOptions = {}): Promise<GenerateSolidityResult> {
	if (options.solc !== undefined && !/^\d+\.\d+\.\d+$/.test(options.solc)) {
		throw new Error(`--solc takes a solc version (0.8.28, say), not "${options.solc}"`);
	}
	const fromFile = readFoundryConfig(options.root);
	const config: FoundryConfig = {...fromFile, out: options.out ?? fromFile.out};
	const root = config.root;
	const output = toPosix(options.output ?? DEFAULT_SOLIDITY_FOLDER);
	const deploymentsFolder = toPosix(options.deployments ?? DEFAULT_DEPLOYMENTS_FOLDER);
	const contracts = readForgeArtifacts(config);

	const files: string[] = [];
	const write = (relative: string, content: string) => {
		if (writeIfDifferent(path.join(root, relative), content)) {
			logger.debug(`wrote ${relative}`);
		}
		files.push(relative);
	};

	let fixture: FixtureData | undefined;
	let fixtureSource: DeploymentSource | undefined;
	if (options.fixture !== false) {
		const fixtureFolder = `${output}/fixture`;
		const chain = await (options.fixtureChain ?? anvilFixtureChain())({chainId: FIXTURE_CHAIN_ID});
		let deployments: Record<string, DeploymentRecord>;
		let state;
		const previousCwd = process.cwd();
		try {
			process.chdir(root);
			deployments = await (options.runDeployScripts ?? runDeployScriptsWithRocketh)(chain.provider);
			state = await chain.dumpState();
		} finally {
			process.chdir(previousCwd);
			await chain.close();
		}
		fixtureSource = {
			kind: 'fixture',
			name: 'fixture',
			folder: `${fixtureFolder}/deployments`,
			deployments,
		};
		fixture = {
			folder: fixtureFolder,
			blockNumber: state.blockNumber,
			timestamp: state.timestamp,
			codeChecks: fixtureCodeChecks(fixtureSource, contracts),
		};

		write(`${fixtureFolder}/allocs.json`, JSON.stringify(state.allocs));
		const recordsFolder = path.join(root, fixtureFolder, 'deployments');
		const expected = new Set<string>();
		for (const [name, record] of Object.entries(deployments)) {
			expected.add(`${name}.json`);
			write(`${fixtureFolder}/deployments/${name}.json`, jsonWithBigInts(record));
		}
		// a deployment the scripts no longer make must not stay readable from the fixture
		if (fs.existsSync(recordsFolder)) {
			for (const file of fs.readdirSync(recordsFolder)) {
				if (!expected.has(file)) {
					fs.rmSync(path.join(recordsFolder, file), {force: true});
				}
			}
		}
	}

	const environments = readAllEnvironmentRecords(root, deploymentsFolder, options.environments);
	const sources = fixtureSource ? [fixtureSource, ...environments] : environments;
	const solc =
		options.solc !== undefined
			? {version: options.solc, origin: '--solc'}
			: config.solc
				? {version: config.solc, origin: `foundry.toml's solc, profile ${config.profile}`}
				: undefined;
	const {accessors, warnings} = resolveAccessors(sources, contracts, {solc});
	if (fixtureSource && environments.some((e) => e.name === fixtureSource.name)) {
		warnings.push(
			`an environment is named "${fixtureSource.name}" (${deploymentsFolder}/${fixtureSource.name}/), which ${ENVIRONMENT_VARIABLE}=${fixtureSource.name} cannot select: that name selects the fixture`,
		);
	}
	for (const warning of warnings) {
		logger.warn(warning);
	}

	write(`${output}/${INTERFACES_FILE}`, interfacesSource(accessors));
	write(
		`${output}/${DEPLOYMENTS_FILE}`,
		deploymentsSource({
			outputFolder: output,
			accessors,
			deploymentsFolder,
			environmentNames: options.environments && options.environments.length > 0 ? options.environments : undefined,
			fixture,
			regenerateCommand: options.regenerateCommand,
		}),
	);

	return {
		config,
		accessors,
		sources,
		files,
		warnings,
		// the deployments folder even when empty: an environment deployed later is read without regenerating
		fsPermissionsHint: fsPermissionsHint(config, [output, deploymentsFolder]),
	};
}

export {anvilFixtureChain, allocsFromAnvilDump} from './fixture-chain.js';
export type {
	FixtureChain,
	FixtureChainFactory,
	FixtureState,
	Allocs,
	AllocAccount,
	AnvilOptions,
} from './fixture-chain.js';
export type {DeploymentRecord, DeploymentSource} from './records.js';
export {readAllEnvironmentRecords, readEnvironmentRecords} from './records.js';
export {
	resolveAccessors,
	resolveAccessorType,
	fixtureCodeChecks,
	interfacesSource,
	deploymentsSource,
	ENVIRONMENT_VARIABLE,
	FIXTURE_CHAIN_ID,
	DEPLOYER_ADDRESS,
	REGENERATE_COMMAND,
	RESERVED_ACCESSOR_NAMES,
	RESERVED_ACCESSOR_PREFIXES,
	type Accessor,
	type AccessorType,
	type FixtureData,
	type CodeCheck,
} from './generate.js';
export {abiToSolidityInterface, selectInterfaceItems, type LeftOutAbiItem} from './abi-to-solidity.js';
export {toSolidityIdentifier, assignIdentifiers} from './identifiers.js';
