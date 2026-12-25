/**
 * The deployments export writer: reads an environment's deployment records and writes them as one
 * file a frontend imports (the chain, and each contract's address and ABI), in the built-in formats.
 *
 * It lives here, in `@rocketh/node`, rather than in `@rocketh/export`, so that both deploy commands
 * (`rocketh` and hardhat-deploy's `deploy` task, which already depend on this package) can call it
 * after a run. It cannot live in `@rocketh/export`: that package depends on this one, so importing
 * it from here would be a cycle. `@rocketh/export` re-exports everything below and keeps the
 * `rocketh-export` bin.
 *
 * It adds no dependency to this package: the optional on-chain verify asks a provider it is GIVEN
 * (`provider`), or one built by a caller-supplied `connectProvider` from the endpoint the config
 * resolves to; this package never imports a provider implementation.
 *
 * It reads the deployment record, a published format (ADR 0015), through `loadDeploymentsFromFiles`.
 */
import type {Abi} from 'viem';
import fs from 'node:fs';
import path from 'node:path';

import type {
	ChainInfo,
	ContractExport,
	Deployment,
	ExportedDeployments,
	ExportedDeploymentsByChain,
	ConfigurationVariableResolver,
	ResolvedUserConfig,
	RpcUrl,
} from '@rocketh/core/types';
import {bigIntToStringReplacer} from '@rocketh/core/json';
import {
	askingVariablesOnce,
	connectToRpcUrl,
	describeRpcFailure,
	describeRpcUrl,
	devRunConfigurationChainId,
	getChainConfigFromUserConfig,
	isDevRun,
	isInLocalDevChainIdRange,
	resolveDevRunEndpoint,
} from 'rocketh';
import type {EIP1193CoreProvider} from 'eip-1193';
import {configurationVariableResolver} from './environment/configuration-variables.js';
import {loadDeploymentsFromFiles} from './executor/index.js';

// The export data's types are DEFINED in `@rocketh/core` (a config export's `format` is typed with
//  them on `UserConfig`, and core cannot import from here) and re-exported here, where they always
//  were, so an importer of this module or of `@rocketh/export` sees no change. ADR 0025.
export type {
	ContractExport,
	ExportedDeployments,
	ExportedDeploymentsByChain,
	ExportFormatter,
	ExportFormatterContext,
} from '@rocketh/core/types';

/**
 * Type declarations prepended to every generated TypeScript output.
 *
 * WHY this exists: the generated file is emitted `as const`, which is exactly right for the
 * CONTRACTS (literal addresses and ABIs are the whole value of exporting TypeScript) and wrong
 * for the CHAIN, which is configuration a consumer legitimately overrides at run time.
 *
 * Two fields were unusable without a hand-written cast at every consumer:
 *
 * - `rpcUrls.*.http` — rocketh no longer bakes a public RPC endpoint into chain info, so this
 *   is very often `[]`, which `as const` pins to `readonly []`. That type accepts NOTHING, so
 *   any code injecting an endpoint at run time (from an env var, from the user's wallet) fails
 *   to compile. Even a non-empty list was pinned to its own literal tuple, so replacing an
 *   endpoint was equally impossible.
 * - `properties` — usually `{}`, which `as const` pins to `{}`, so reading a known property
 *   (`averageBlockTimeMs`, `finality`) is a type error rather than `undefined`.
 *
 * The alternative was to drop `as const` altogether, which would have thrown away literal
 * inference on addresses and ABIs, the reason the TypeScript output exists at all. So the
 * widening is surgical: `chain.id`, `chain.name` and `nativeCurrency` keep their literal types.
 *
 * These are local declarations rather than imports, deliberately: a generated deployments file
 * must stay dependency-free so it can be dropped into any project, including one that has no
 * rocketh packages installed at all.
 */
const CHAIN_TYPE_PRELUDE = `type JSONValue = string | number | boolean | null | JSONValue[] | {[key: string]: JSONValue};
type ChainRpcUrl = {http: readonly string[]; webSocket?: readonly string[]};
type ChainRpcUrls = {[key: string]: ChainRpcUrl; default: ChainRpcUrl};
type WidenChain<C> = Omit<C, 'rpcUrls' | 'properties'> & {
	rpcUrls: ChainRpcUrls;
	properties: Record<string, JSONValue>;
};
type WidenChainOf<D extends {chain: unknown}> = Omit<D, 'chain'> & {chain: WidenChain<D['chain']>};

`;

/**
 * Base of the failures that are a USER-FACING CONDITION rather than a bug.
 *
 * This is the seam the CLI branches on: an `ExportError` is reported as a message on stderr
 * with exit 1, anything else keeps its stack trace because it means something unexpected went
 * wrong. It exists as a base class rather than a union of `instanceof` checks at the call site
 * so that a failure added here JOINS that branch instead of silently falling through to the
 * stack-trace path.
 */
export abstract class ExportError extends Error {}

/**
 * How an error names the export it is about: an environment, or, for the all-environment export
 * (`environmentName` empty, see {@link exportAllDeployments}), every environment.
 */
function describeExport(environmentName: string): string {
	return environmentName === ''
		? 'the export of every environment (--all)'
		: `the export of environment '${environmentName}'`;
}

/**
 * Thrown when no output file was asked for, so there is nowhere to export TO.
 *
 * Same bug shape as `NoDeploymentsError` and fixed the same way: a request that cannot be
 * satisfied used to print on stdout and exit 0. Here the caller passed no `--ts`/`--js`/
 * `--json`/`--tsm`/`--jsm` at all, which no useful invocation does, and a chained
 * `export && dev` would carry on with a file that was never regenerated.
 */
export class NoOutputPathError extends ExportError {
	/** The environment asked for; empty for the all-environment export. */
	readonly environmentName: string;

	constructor(environmentName: string, options: {configured?: boolean} = {}) {
		if (options.configured) {
			// `exportConfiguredDeployments` (rocketh-export with no output flag, `runConfigured`) on a
			//  config that declares no export: the files it writes are the config's, and there are none.
			super(
				`no export declared in the config: its 'export' list is absent or empty, so there is nothing to write\n` +
					`  declare the files in the config's 'export' list, or pass an output (--out, --ts, --js, --json, --tsm, --jsm)`,
			);
			this.name = 'NoOutputPathError';
			this.environmentName = environmentName;
			return;
		}
		super(
			`no output file specified for ${describeExport(environmentName)}\n` +
				`  pass at least one of --out, --ts, --js, --json, --tsm, --jsm ` +
				`(out, tots, tojs, tojson, totsm, tojsm when calling run() directly),\n` +
				`  or declare the files in the config's 'export' list, which rocketh-export writes when given no output`,
		);
		this.name = 'NoOutputPathError';
		this.environmentName = environmentName;
	}
}

/** The extensions an export path (`--out`) may have; each picks the object form written. */
export const EXPORT_PATH_EXTENSIONS = ['.ts', '.js', '.json'] as const;

/** Why an export path list was refused. */
export type InvalidExportPathReason =
	/** A path whose extension is not one of {@link EXPORT_PATH_EXTENSIONS}. */
	| 'unknown-extension'
	/** `--named-exports` with a `.json` path: JSON has no named exports. */
	| 'named-exports-with-json'
	/** `--named-exports` with no `--out` path to apply it to. */
	| 'named-exports-without-paths'
	/**
	 * A named-export form (`--named-exports`, `--tsm`, `--jsm`) with the all-environment export: named
	 * exports take the deployments' names, which collide across environments.
	 */
	| 'named-exports-with-all';

/**
 * Thrown when an export path list (`--out`, with or without `--named-exports`) cannot be written.
 *
 * Raised by {@link resolveExportPaths}, which runs on the caller's arguments BEFORE anything is read
 * or written: a deploy command validates its export paths with it before the deploy run starts,
 * so a typo in an extension does not surface only after the deployments went out.
 */
export class InvalidExportPathError extends ExportError {
	readonly reason: InvalidExportPathReason;
	/** Every offending path, not just the first, so one run fixes them all. */
	readonly paths: string[];

	constructor(params: {reason: InvalidExportPathReason; paths: string[]}) {
		const list = params.paths.map((p) => `  - ${JSON.stringify(p)}`).join('\n');
		let message: string;
		switch (params.reason) {
			case 'unknown-extension':
				message =
					`cannot tell which format to export to from the extension of:\n${list}\n` +
					`  an export path must end in ${EXPORT_PATH_EXTENSIONS.join(', ')}`;
				break;
			case 'named-exports-with-json':
				message =
					`--named-exports cannot apply to a JSON file, which has no named exports:\n${list}\n` +
					`  export it to a .ts or .js path, or export the JSON in a separate run without --named-exports`;
				break;
			case 'named-exports-without-paths':
				message =
					`--named-exports applies to the --out paths, and none was given\n` +
					`  pass --out <path>.ts or --out <path>.js (or use --tsm / --jsm, which already write named exports)`;
				break;
			case 'named-exports-with-all':
				message =
					`named exports (--named-exports, --tsm, --jsm) cannot apply to the export of every environment (--all):\n` +
					`  the deployments' names collide across environments, so one file cannot hold one named export per deployment\n` +
					(params.paths.length > 0 ? `${list}\n` : '') +
					`  export the object form with --out (.ts, .js, .json), or export each environment with -e and --named-exports`;
				break;
		}
		super(message);
		this.name = 'InvalidExportPathError';
		this.reason = params.reason;
		this.paths = params.paths;
	}
}

/** The output files of one export, by format. */
export type ExportOutputs = {
	/** Default export `as const` (`--ts`). */
	ts: string[];
	/** Default export, with a `.d.ts` beside it (`--js`). */
	js: string[];
	/** Plain JSON (`--json`). */
	json: string[];
	/** One named export per deployment, TypeScript (`--tsm`). */
	tsm: string[];
	/** One named export per deployment, JavaScript (`--jsm`). */
	jsm: string[];
};

/**
 * Sort export paths into formats by their extension: `.ts` is a default export `as const`, `.js` a
 * default export (with its `.d.ts`), `.json` plain JSON. With `namedExports`, a `.ts` / `.js` path is
 * written as one `export const chain` plus one `export const <DeploymentName>` per deployment
 * (the `--tsm` / `--jsm` output).
 *
 * Pure: it reads and writes nothing, so a caller validates a path list with it before doing any
 * work. Refusals are {@link InvalidExportPathError}s: an unknown extension (checked first, all
 * offenders at once), `namedExports` with a `.json` path, and `namedExports` with no path at all.
 */
export function resolveExportPaths(paths: readonly string[], options: {namedExports?: boolean} = {}): ExportOutputs {
	const outputs: ExportOutputs = {ts: [], js: [], json: [], tsm: [], jsm: []};

	const unknown = paths.filter((p) => !(EXPORT_PATH_EXTENSIONS as readonly string[]).includes(path.extname(p)));
	if (unknown.length > 0) {
		throw new InvalidExportPathError({reason: 'unknown-extension', paths: unknown});
	}

	if (options.namedExports) {
		if (paths.length === 0) {
			throw new InvalidExportPathError({reason: 'named-exports-without-paths', paths: []});
		}
		const jsonPaths = paths.filter((p) => path.extname(p) === '.json');
		if (jsonPaths.length > 0) {
			throw new InvalidExportPathError({reason: 'named-exports-with-json', paths: jsonPaths});
		}
	}

	for (const p of paths) {
		const extension = path.extname(p);
		if (extension === '.ts') {
			(options.namedExports ? outputs.tsm : outputs.ts).push(p);
		} else if (extension === '.js') {
			(options.namedExports ? outputs.jsm : outputs.js).push(p);
		} else {
			outputs.json.push(p);
		}
	}
	return outputs;
}

/**
 * Thrown when the dev chain name given (`--dev-chain-name`, `devChainName`) is empty or only spaces.
 *
 * WHY this refuses rather than falling back to the bucket's name: the usual way to pass an empty
 * name is a script whose variable was unset, and an export that silently ignores it would leave
 * every dev network in the wallet looking alike with nothing saying why. It is checked with the
 * caller's other arguments, before anything is read, and whatever the folder, so the script bug
 * shows on a 31337 export too, where the name would not have been used.
 */
export class InvalidDevChainNameError extends ExportError {
	/** The environment asked for; empty for the all-environment export. */
	readonly environmentName: string;

	constructor(environmentName: string) {
		super(
			`the dev chain name for ${describeExport(environmentName)} is empty\n` +
				`  pass a non-empty --dev-chain-name (devChainName when calling run() directly), ` +
				`e.g. "my-project (dev)", or leave it out to keep the configured name`,
		);
		this.name = 'InvalidDevChainNameError';
		this.environmentName = environmentName;
	}
}

/** Why an export of an environment with nothing in it could not be satisfied. */
export type NoDeploymentsReason =
	/** No deployment folder for that environment at all: a typo, or a deploy that never ran. */
	| 'missing-folder'
	/** The folder is there but holds no deployment record. */
	| 'no-records';

/**
 * Thrown when the named environment has no deployments to export.
 *
 * WHY this is a failure and not a no-op. The generated file is the consuming app's source of
 * truth for addresses and ABIs, and it is normally ALREADY THERE from an earlier export against
 * a different environment. So "write nothing and succeed" does not leave the consumer with no
 * deployments, it leaves them with ANOTHER environment's deployments, silently. The case that
 * prompted this: `attach sepolia` on an environment with no records, export no-opped with exit
 * 0, the dev server came up, and the app talked to localhost addresses while the developer
 * believed they were on Sepolia. A typo in `-e` produces exactly the same silence, and is the
 * more common way to hit it.
 *
 * Both reasons are fatal, and deliberately so: the harm to the consumer is identical either way.
 * The reason is carried separately from the message so a programmatic caller can branch on the
 * typo case without parsing prose.
 *
 * This lives on the ROOT export surface rather than a `./errors` subpath (the convention for
 * extension packages, see `@rocketh/unknown-signer`) because neither `@rocketh/node` nor
 * `@rocketh/export` (which re-exports it) is an extension: they are never spread into
 * `withEnvironment`.
 */
export class NoDeploymentsError extends ExportError {
	/**
	 * The environment asked for. EMPTY for the all-environment export ({@link exportAllDeployments}),
	 * where `environmentPath` is then the deployments folder and `reason` is `missing-folder` when
	 * that folder is absent, `no-records` when no environment in it holds a deployment.
	 */
	readonly environmentName: string;
	/** Absolute path of the folder that was looked in. */
	readonly environmentPath: string;
	readonly reason: NoDeploymentsReason;

	constructor(params: {
		environmentName: string;
		environmentPath: string;
		reason: NoDeploymentsReason;
		message: string;
	}) {
		super(params.message);
		this.name = 'NoDeploymentsError';
		this.environmentName = params.environmentName;
		this.environmentPath = params.environmentPath;
		this.reason = params.reason;
	}
}

/**
 * Thrown when a deployment name cannot be a JavaScript identifier, for the MODULE output
 * modes (`--tsm` / `--jsm`) that turn each name into one.
 *
 * Those modes emit `export const <DeploymentName> = {...}`, so the deployment name stops
 * being data and becomes SOURCE. A name that is a perfectly good file name (`Token-V2`,
 * `My Registry`, `default`) then produces a generated file that does not parse, and the
 * failure surfaces in the consuming app's build, pointing at generated code, with nothing
 * naming the deployment that caused it.
 *
 * WHY THIS THROWS RATHER THAN SANITISING THE NAME. Rewriting `Token-V2` to `Token_V2`
 * would emit a file that parses, at the cost of an export name the consumer cannot predict
 * from their own deploy script, and one that no longer matches the key the `--json` /
 * `--ts` object modes use for the same deployment. Silently renaming the thing the caller
 * has to `import` is worse than refusing, because it fails later and somewhere else. The
 * object modes have no such constraint, so the message names them as the way out.
 */
export class InvalidModuleExportNameError extends ExportError {
	readonly environmentName: string;
	/** Every offending deployment name, not just the first, so one run fixes them all. */
	readonly deploymentNames: string[];

	constructor(params: {environmentName: string; deploymentNames: string[]}) {
		super(
			`cannot export environment '${params.environmentName}' as a module: ` +
				`${params.deploymentNames.length === 1 ? 'a deployment name is' : 'some deployment names are'} ` +
				`not valid JavaScript identifiers\n` +
				params.deploymentNames.map((name) => `  - ${JSON.stringify(name)}`).join('\n') +
				`\n  --tsm/--jsm and --named-exports emit \`export const <name> = ...\`, so each deployment name becomes an identifier.\n` +
				`  either rename the deployment, or export with --ts/--js/--json (or --out without --named-exports), which keep names as object keys`,
		);
		this.name = 'InvalidModuleExportNameError';
		this.environmentName = params.environmentName;
		this.deploymentNames = params.deploymentNames;
	}
}

/**
 * Identifiers the module output modes can safely emit.
 *
 * Deliberately ASCII-only, though JavaScript accepts far more: the point is not to police
 * what the language allows, it is to guarantee the generated file parses everywhere it is
 * consumed, including by tooling with a narrower idea of an identifier than the spec's.
 */
const JS_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Words that pass the identifier shape but cannot follow `export const`.
 *
 * Reserved words plus the few contextual ones that break in a module (`await` at module top
 * level, `let` in a `const` declaration). `undefined`, `NaN` and `Infinity` are omitted:
 * they are shadowable bindings, so `export const undefined = ...` is legal, and refusing a
 * legal name would be the same overreach as silently renaming one.
 */
const RESERVED_WORDS = new Set([
	'break',
	'case',
	'catch',
	'class',
	'const',
	'continue',
	'debugger',
	'default',
	'delete',
	'do',
	'else',
	'enum',
	'export',
	'extends',
	'false',
	'finally',
	'for',
	'function',
	'if',
	'implements',
	'import',
	'in',
	'instanceof',
	'interface',
	'let',
	'new',
	'null',
	'package',
	'private',
	'protected',
	'public',
	'return',
	'static',
	'super',
	'switch',
	'this',
	'throw',
	'true',
	'try',
	'typeof',
	'var',
	'void',
	'while',
	'with',
	'yield',
	'await',
]);

/** Whether a deployment name can be emitted as `export const <name>`. */
function isValidModuleExportName(name: string): boolean {
	return JS_IDENTIFIER.test(name) && !RESERVED_WORDS.has(name);
}

/**
 * Thrown when `--verify` asked the chain about the deployments and the chain disagreed.
 *
 * The generated file is the consuming app's source of truth for addresses, and the failure
 * it cannot survive is pointing at an address that holds nothing on the network the user
 * connects to: a frontend that ships localhost addresses, or a stale record for a chain that
 * was reset. Nothing in the export path could notice that, because export reads FILES.
 */
export class OnChainVerificationError extends ExportError {
	readonly environmentName: string;
	/** Every problem found, not just the first: fixing addresses one round-trip at a time is worse. */
	readonly problems: string[];

	constructor(params: {environmentName: string; problems: string[]}) {
		super(
			`on-chain verification failed for environment '${params.environmentName}'\n` +
				params.problems.map((problem) => `  - ${problem}`).join('\n') +
				`\n  the export was NOT written`,
		);
		this.name = 'OnChainVerificationError';
		this.environmentName = params.environmentName;
		this.problems = params.problems;
	}
}

/**
 * Ask the chain whether the deployments about to be exported are really there.
 *
 * OPT-IN, and it has to be. Export reads files and writes files, so it works with no network
 * at all, which is what a CI web build depends on: adding an RPC round trip to the default
 * path would make every offline build fail. `--verify` is for the moment before shipping,
 * not for every build.
 *
 * Two checks, both cheap and both catching a whole class of mistake:
 *
 *   - the CHAIN ID the RPC reports matches the one recorded for this environment, which
 *     catches exporting `localhost` while pointed at a testnet, and vice versa;
 *   - every exported address HAS CODE, which catches a record kept from a chain that was
 *     since reset, a deployment that never landed, and an address copied by hand.
 *
 * Deliberately NOT compared: the deployed bytecode against the record's. Immutables and
 * library links legitimately differ from the artifact, so that check needs its own design and
 * a tolerance model; a false alarm there would teach people to pass `--verify` never.
 */
async function verifyOnChain(params: {
	provider: EIP1193CoreProvider;
	environmentName: string;
	expectedChainId: string;
	contracts: {name: string; address: string}[];
}): Promise<void> {
	const {provider, environmentName, expectedChainId, contracts} = params;
	const problems: string[] = [];

	let actualChainId: string;
	try {
		actualChainId = await provider.request({method: 'eth_chainId'});
	} catch (err) {
		// Unable to ASK is not the same as verified. `--verify` was requested explicitly, so an
		//  unreachable node fails the export rather than silently downgrading to no checks.
		throw new OnChainVerificationError({
			environmentName,
			problems: [`could not reach the node to verify the export (${describeRpcFailure(err) ?? err})`],
		});
	}

	// Compared NUMERICALLY: the recorded id is decimal ('31337') and the RPC answers hex
	//  ('0x7a69'), so a string comparison would fail every single time.
	if (BigInt(actualChainId) !== BigInt(expectedChainId)) {
		problems.push(
			`the node reports chain ${BigInt(actualChainId)} but environment '${environmentName}' holds deployments ` +
				`for chain ${BigInt(expectedChainId)}: the RPC and the environment are not the same network`,
		);
		// Returning here on purpose: on the wrong chain EVERY address would also report no code,
		//  and a page of consequences buries the one cause.
		throw new OnChainVerificationError({environmentName, problems});
	}

	for (const contract of contracts) {
		let code: string;
		try {
			code = await provider.request({method: 'eth_getCode', params: [contract.address as `0x${string}`, 'latest']});
		} catch (err) {
			problems.push(`could not check ${contract.name} at ${contract.address} (${describeRpcFailure(err) ?? err})`);
			continue;
		}
		if (!code || code === '0x') {
			problems.push(
				`${contract.name} is recorded at ${contract.address}, but that address holds no code on this chain`,
			);
		}
	}

	if (problems.length > 0) {
		throw new OnChainVerificationError({environmentName, problems});
	}
}

/**
 * Builds a provider for an RPC endpoint, for the on-chain verify of an export.
 *
 * A PARAMETER rather than an import, so that `@rocketh/node` depends on no provider implementation:
 * `@rocketh/export` (the `rocketh-export` bin and its `run`) passes one built on
 * `@eip-1193/jsonrpc-provider`. Which endpoint to connect to is still decided here, because it
 * depends on the records read (the recorded chain id, whether the folder is a dev folder).
 */
export type ExportProviderConnector = (endpoint: string) => EIP1193CoreProvider | Promise<EIP1193CoreProvider>;

/** How the on-chain verify connects to the endpoint of an environment. */
type VerificationConnection = Pick<ExportOptions, 'connectProvider' | 'resolveConfigurationVariable'>;

async function connect(
	{connectProvider, resolveConfigurationVariable}: VerificationConnection,
	endpoint: RpcUrl,
	environmentName: string,
): Promise<EIP1193CoreProvider> {
	if (!connectProvider) {
		throw new OnChainVerificationError({
			environmentName,
			problems: [
				`an RPC endpoint is configured (${describeRpcUrl(endpoint)}), but this export was given no way to connect to it: ` +
					`pass a provider or a connectProvider function, or export without --verify`,
			],
		});
	}
	if (typeof endpoint === 'string') {
		return connectProvider(endpoint);
	}
	return connectToRpcUrl(endpoint, {
		environmentName,
		resolveConfigurationVariable: resolveConfigurationVariable ?? configurationVariableResolver(),
		connect: connectProvider,
	});
}

/**
 * A provider able to answer `eth_chainId` and `eth_getCode` for the environment's chain.
 *
 * The chain config yields either a caller-supplied provider or an rpcUrl, and `--verify`
 * needs one of them: an environment configured with neither cannot be verified, and saying so
 * is better than exporting unverified output while the user believes it was checked.
 */
async function resolveVerificationProvider(
	config: ResolvedUserConfig,
	chainId: number,
	environmentName: string,
	supplied: EIP1193CoreProvider | undefined,
	devExport: boolean,
	connection: VerificationConnection,
): Promise<EIP1193CoreProvider> {
	// A programmatic caller (a test, `@rocketh/web`, a script that already has a connection)
	//  passes its own. Chain CONFIG has no provider field, only an `rpcUrl`, so for the CLI there
	//  is exactly one place an endpoint can come from.
	if (supplied) {
		return supplied;
	}

	// A DEV folder (ADR 0020): its recorded id may be a fresh one nobody configured, so the endpoint
	//  is the one a provider-less run of this environment connects to, resolved from the DECLARED id
	//  (ADR 0021), never `chains[<recorded id>]`.
	if (devExport) {
		const devEndpoint = resolveDevRunEndpoint(config, environmentName);
		if (devEndpoint) {
			return connect(connection, devEndpoint, environmentName);
		}
		throw new OnChainVerificationError({
			environmentName,
			problems: [
				`no RPC endpoint is configured for the dev node of environment "${environmentName}", so there is nothing ` +
					`to verify against: name it in environments.${environmentName}.overrides.rpcUrl or in the rpcUrl of the ` +
					`chain "${environmentName}" declares, pass a provider to run(), or export without --verify`,
			],
		});
	}

	// The environment's own endpoint first, as a run of it: its chain's may be a public one, which is not
	//  what a project that named another (or a secret one) means to ask.
	let rpcUrl: RpcUrl | undefined = config.environments?.[environmentName]?.overrides?.rpcUrl;
	try {
		const chainConfig = rpcUrl ? undefined : getChainConfigFromUserConfig(config, chainId);
		rpcUrl = chainConfig && 'rpcUrl' in chainConfig ? chainConfig.rpcUrl : rpcUrl;
	} catch {
		// It throws its own "no rpc url provided nor any provider" error, which is true but
		//  phrased for the deployment path. Swallowed so the message below can say what to do
		//  about it HERE, including that not verifying is a legitimate answer.
	}

	if (rpcUrl) {
		return connect(connection, rpcUrl, environmentName);
	}

	throw new OnChainVerificationError({
		environmentName,
		problems: [
			`no RPC endpoint is configured for chain ${chainId}, so there is nothing to verify against: ` +
				`give that chain an \`rpcUrl\` in your config, pass a provider to run(), or export without --verify`,
		],
	});
}

/**
 * One RPC URL per chain id for an id in the local dev range (ADR 0020): every default URL gets the
 * query `chainId=<id>`, set through the `URL` API so the host, the path and any other query
 * parameter are kept. A wallet measurement showed why: MetaMask refuses to add a network whose
 * RPC URL another network already uses, so a dev node restarted with a fresh id needs a URL of its
 * own. A query rather than a path, because a proxy in front of a dev node may route only fixed
 * paths, while a hardhat node answers on any path. Any other id keeps its URLs exactly, and a URL
 * the `URL` API cannot parse is kept as written.
 */
function withChainIdInRpcUrls(rpcUrls: ChainInfo['rpcUrls'], chainId: number): ChainInfo['rpcUrls'] {
	// `default` is required by the type, but a JavaScript config can omit it: such an export
	//  keeps what it had rather than failing here.
	if (!isInLocalDevChainIdRange(chainId) || !rpcUrls?.default?.http) {
		return rpcUrls;
	}
	return {
		...rpcUrls,
		default: {
			...rpcUrls.default,
			http: rpcUrls.default.http.map((url) => {
				try {
					const parsed = new URL(url);
					parsed.searchParams.set('chainId', String(chainId));
					return parsed.toString();
				} catch {
					return url;
				}
			}),
		},
	};
}

/** The environment folders sitting next to the one asked for, or `undefined` if the deployments folder itself is absent. */
function listEnvironments(deploymentsFolder: string): string[] | undefined {
	try {
		return fs
			.readdirSync(deploymentsFolder, {withFileTypes: true})
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name);
	} catch {
		return undefined;
	}
}

/**
 * Build the failure for an environment with nothing to export.
 *
 * The message names WHAT was asked for and WHERE it was looked for, because the reader's next
 * action differs completely between "you misspelled it" and "you have not deployed yet", and
 * the old `no deployments to export` distinguished neither. It also names the output files that
 * were left in place, since those holding a previous environment's addresses is the actual
 * danger, and nothing else in the chain of events reports it.
 */
function noDeploymentsError(
	deploymentsFolder: string,
	environmentName: string,
	outputFiles: string[],
): NoDeploymentsError {
	const deploymentsPath = path.resolve(deploymentsFolder);
	const environmentPath = path.join(deploymentsPath, environmentName);
	const folderExists = fs.statSync(environmentPath, {throwIfNoEntry: false})?.isDirectory() === true;

	const lines: string[] = [];
	if (folderExists) {
		lines.push(`no deployments to export for environment '${environmentName}'`);
		lines.push(`  its folder exists but holds no deployment record: ${environmentPath}`);
		lines.push(`  deploy to '${environmentName}' first, or export an environment that has deployments`);
	} else {
		lines.push(`no deployments to export for environment '${environmentName}'`);
		lines.push(`  no such deployment folder: ${environmentPath}`);
		const siblings = listEnvironments(deploymentsPath);
		if (siblings === undefined) {
			lines.push(`  the deployments folder itself does not exist: ${deploymentsPath}`);
			lines.push(`  check the deployments folder (-d, or 'deployments' in the config) and deploy first`);
		} else if (siblings.length === 0) {
			lines.push(`  no environment has been deployed yet under ${deploymentsPath}`);
		} else {
			lines.push(`  environments found in ${deploymentsPath}: ${siblings.join(', ')}`);
			lines.push(`  check the name passed to -e, or deploy to '${environmentName}' first`);
		}
	}

	// Resolved for display: the caller's path is usually relative to a cwd the reader of the
	// message (a CI log, a chained script) cannot see, and every other path here is absolute.
	const leftBehind = outputFiles.filter((file) => fs.existsSync(file)).map((file) => path.resolve(file));
	if (leftBehind.length > 0) {
		lines.push(
			`  nothing was written: ${leftBehind.join(', ')} ${leftBehind.length > 1 ? 'still hold' : 'still holds'} the result of a previous export`,
		);
	}

	return new NoDeploymentsError({
		environmentName,
		environmentPath,
		reason: folderExists ? 'no-records' : 'missing-folder',
		message: lines.join('\n'),
	});
}

/**
 * What `stripFunctions` made of one value: the data left, and whether a function was found in it.
 */
type Stripped = {value: unknown; heldFunction: boolean};

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (value === null || typeof value !== 'object') {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function stripFunctions(value: unknown): Stripped {
	if (typeof value === 'function') {
		return {value: undefined, heldFunction: true};
	}
	if (Array.isArray(value)) {
		const items = value.map(stripFunctions);
		return {value: items.map((item) => item.value), heldFunction: items.some((item) => item.heldFunction)};
	}
	// Only PLAIN objects without a `toJSON` are walked. Anything else (a Date, any object that
	//  says how to serialise itself) is left for `JSON.stringify` to serialise as it already did,
	//  since its `toJSON` is a function by definition and would otherwise drop the whole value.
	if (isPlainObject(value) && typeof value.toJSON !== 'function') {
		const kept: Record<string, unknown> = {};
		let heldFunction = false;
		for (const [key, child] of Object.entries(value)) {
			const stripped = stripFunctions(child);
			if (stripped.heldFunction) {
				heldFunction = true;
			} else {
				kept[key] = stripped.value;
			}
		}
		return {value: kept, heldFunction};
	}
	return {value, heldFunction: false};
}

/**
 * The chain info with every function-valued field removed, and every field whose value held one.
 *
 * WHY this exists: the chain `info` a config resolves to is viem's chain object with the user's
 * entry layered on top (`mergeChainConfig` in `@rocketh/node`), and for a chain viem gives
 * formatters (Base and the other OP-stack chains, Celo, zkSync) that object carries
 * `formatters`, `serializers`, `fees` and `extend`. Every output format here goes through
 * `JSON.stringify`, which drops the functions and KEEPS their containers, so the export used to
 * carry `"formatters": {"block": {"type": "block"}, ...}`: a formatter with no `format`, typed
 * `as const`, which no viem client accepts as a chain.
 *
 * The rule is therefore not "drop the functions" but "drop whatever held one": a property whose
 * value contained a function ANYWHERE below it is removed whole, because what JSON would leave of
 * it is leftover, not data. A property that held no function is kept untouched, so plain data
 * (`blockTime`, `contracts`, `rpcUrls`, `properties`, `genesisHash`) passes through as it was.
 *
 * WHY HERE and not in `mergeChainConfig`: the same `info` becomes `env.network.chain` at run
 * time, and `@rocketh/viem` builds its clients from it, so there the formatters do real work.
 * Only a serialised copy has no use for them, so the export boundary is where they go.
 *
 * The result is typed as the input: `ChainInfo` declares none of the fields this removes.
 */
function withoutFunctionResidue<T extends object>(info: T): T {
	return stripFunctions(info).value as T;
}

/** Map every value of a record, keeping its keys in their order. */
function mapValues<V, N>(object: {[key: string]: V}, mapFn: (v: V) => N): {[key: string]: N} {
	const result: {[key: string]: N} = {};
	for (const key of Object.keys(object)) {
		result[key] = mapFn(object[key]);
	}
	return result;
}

/** What {@link exportDeployments} (and `@rocketh/export`'s `run`) takes besides the config and the environment. */
export type ExportOptions = {
	/**
	 * Output paths whose EXTENSION picks the format: `.ts` a default export `as const`, `.js` a
	 * default export (with its `.d.ts`), `.json` plain JSON. Any other extension is refused
	 * before anything is read ({@link InvalidExportPathError}). See {@link resolveExportPaths}.
	 */
	out?: string[];
	/**
	 * Write the `.ts` / `.js` paths of `out` as one `export const chain` plus one
	 * `export const <DeploymentName>` per deployment (what `totsm` / `tojsm` write). Refused with
	 * a `.json` path, and without any `out` path. It does not change `tots` / `tojs`.
	 */
	namedExports?: boolean;
	tojs?: string[];
	tots?: string[];
	tojson?: string[];
	totsm?: string[];
	tojsm?: string[];
	includeBytecode?: boolean;
	/**
	 * Ask the chain whether these deployments are really there, before writing anything.
	 *
	 * OFF by default, and that is not laziness: export reads files and writes files, so it
	 * runs with no network at all, which a CI web build depends on. Turning this on makes the
	 * export require a reachable RPC for the environment's chain.
	 */
	verify?: boolean;
	/**
	 * The provider `verify` should ask. Defaults to one built from the `rpcUrl` of the environment's
	 * `overrides`, else of its chain.
	 *
	 * Present because a programmatic caller often HAS a connection already, and because the
	 * alternative for anyone testing this path is intercepting HTTP.
	 */
	provider?: EIP1193CoreProvider;
	/**
	 * The name to export a dev chain under, used exactly as given (the whole name: nothing is
	 * appended). It applies only to a dev folder recorded with an id in the local dev range
	 * (ADR 0020); every other export keeps its configured name, so a project can pass it on
	 * every export. An empty or blank name is refused ({@link InvalidDevChainNameError}).
	 *
	 * WHY it exists: with one in-range id per project, a wallet holds one dev network per
	 * project, all named after the same `chains[31337]` entry, and MetaMask draws each network's
	 * avatar from the first letter of its name. rocketh invents no name and reads no
	 * `package.json`: the project gives one, typically `<project> (dev)`.
	 */
	devChainName?: string;
	/**
	 * Builds the provider `verify` asks when no `provider` is given, from the endpoint the config
	 * resolves to for this environment. Without it (and without `provider`), `verify` refuses.
	 * `@rocketh/export` passes one; see {@link ExportProviderConnector}.
	 */
	connectProvider?: ExportProviderConnector;
	/**
	 * How `verify` looks up an endpoint that is a configuration variable. Defaults to what a run does. Pass
	 * one, from `configurationVariableResolver()`, to several exports that may need the same secret:
	 * it remembers a keystore's password.
	 */
	resolveConfigurationVariable?: ConfigurationVariableResolver;
};

function asList(value: string | string[] | undefined): string[] {
	return typeof value === 'string' ? [value] : value || [];
}

/**
 * Prepended, after {@link CHAIN_TYPE_PRELUDE}, to the TypeScript outputs of an all-environment
 * export: the same chain widening, applied to every entry of the keyed object.
 */
const BY_CHAIN_TYPE_PRELUDE = `type WidenDeploymentsByChain<A> = {
	[C in keyof A]: {[E in keyof A[C]]: A[C][E] extends {chain: unknown} ? WidenChainOf<A[C][E]> : A[C][E]};
};

`;

/** One environment's export, assembled from its records, with what verifying it needs. */
type AssembledExport = {
	exportData: ExportedDeployments;
	/** The chain id as recorded in the environment's `.chain` (decimal). */
	chainId: string;
	/** Whether the folder is a dev folder (ADR 0020), which decides where `verify` connects. */
	devExport: boolean;
};

/**
 * Read an environment's records and build the entry the export writes for it, or `undefined` when
 * the folder holds no deployment (the caller decides whether that is a failure).
 */
async function assembleEnvironmentExport(
	config: ResolvedUserConfig,
	environmentName: string,
	options: {includeBytecode?: boolean; devChainName?: string},
): Promise<AssembledExport | undefined> {
	const {deployments, chainId, genesisHash} = await loadDeploymentsFromFiles(config.deployments, environmentName);

	if (!deployments || Object.keys(deployments).length === 0) {
		return undefined;
	}

	if (!chainId) {
		throw new Error(`no chainId found for ${environmentName}`);
	}

	const idToFetch = parseInt(chainId);
	// The run's rule, with the RECORDED id standing in for the node's (the export has no node to
	// ask): a dev folder takes the dev configuration's metadata (ADR 0020), with its own id.
	const declaredChainId = config.environments?.[environmentName]?.chain;
	const devExport = isDevRun(config, declaredChainId, idToFetch);
	const configurationChainId = devExport ? devRunConfigurationChainId(declaredChainId as number, idToFetch) : idToFetch;
	const chainConfig = getChainConfigFromUserConfig(config, configurationChainId, {} as EIP1193CoreProvider);
	const chainInfo = withoutFunctionResidue({
		...chainConfig.info,
		...(devExport && {id: idToFetch}),
		// Only a dev folder with an in-range id: 31337 and 1337 keep the name a wallet already has
		//  for them (a new name on a known id prompts an "update network"), and an in-range id the
		//  user described in `chains` is a real network (not a dev export), named by its entry.
		...(devExport &&
			isInLocalDevChainIdRange(idToFetch) &&
			options.devChainName !== undefined && {
				name: options.devChainName,
			}),
		rpcUrls: withChainIdInRpcUrls(chainConfig.info.rpcUrls, idToFetch),
		genesisHash,
		properties: chainConfig.properties,
	});

	const exportData: ExportedDeployments = {
		chain: chainInfo,
		contracts: mapValues<Deployment<Abi>, ContractExport>(deployments, (d) => {
			let startBlock: number | undefined;
			const blockNumberFromDeployment = d.receipt?.blockNumber;
			if (blockNumberFromDeployment !== undefined) {
				if (typeof blockNumberFromDeployment == 'string') {
					if (blockNumberFromDeployment.startsWith('0x')) {
						startBlock = parseInt(blockNumberFromDeployment.slice(2), 16);
					} else {
						startBlock = parseInt(blockNumberFromDeployment);
					}
				} else {
					// hardhat-deploy v1
					startBlock = blockNumberFromDeployment as number;
				}
			}
			return {
				abi: d.abi,
				address: d.address,
				linkedData: d.linkedData,
				bytecode: options.includeBytecode ? d.bytecode : undefined,
				argsData: options.includeBytecode ? d.argsData : undefined,
				startBlock,
			};
		}),
		name: environmentName,
	};

	return {exportData, chainId, devExport};
}

/** What {@link collectDeployments} takes: the writer's options that shape or check the data. */
export type CollectDeploymentsOptions = Pick<
	ExportOptions,
	'includeBytecode' | 'devChainName' | 'verify' | 'provider' | 'connectProvider' | 'resolveConfigurationVariable'
>;

/**
 * Build one environment's export data without writing it: exactly the object
 * {@link exportDeployments} serializes for that environment (with `includeBytecode` /
 * `devChainName` applied the same way), and the entry a config export's `format` receives as
 * `context.environment`. The single-environment counterpart of {@link collectAllDeployments}.
 *
 * Throws {@link NoDeploymentsError} when the environment holds no deployment, and
 * {@link InvalidDevChainNameError} for a blank `devChainName`, as the writer does. With `verify`, the
 * chain is asked first, as {@link exportDeployments} asks it ({@link OnChainVerificationError}).
 */
export async function collectDeployments(
	config: ResolvedUserConfig,
	environmentName: string,
	options: CollectDeploymentsOptions = {},
): Promise<ExportedDeployments> {
	if (options.devChainName !== undefined && options.devChainName.trim() === '') {
		throw new InvalidDevChainNameError(environmentName);
	}
	const assembled = await assembleEnvironmentExport(config, environmentName, options);
	if (!assembled) {
		throw noDeploymentsError(config.deployments, environmentName, []);
	}
	if (options.verify) {
		const provider = await resolveVerificationProvider(
			config,
			parseInt(assembled.chainId),
			environmentName,
			options.provider,
			assembled.devExport,
			options,
		);
		await verifyAssembledExport(provider, assembled);
	}
	return assembled.exportData;
}

/** Ask `provider` whether the assembled export's chain and addresses are really there (see {@link verifyOnChain}). */
async function verifyAssembledExport(provider: EIP1193CoreProvider, assembled: AssembledExport): Promise<void> {
	await verifyOnChain({
		provider,
		environmentName: assembled.exportData.name,
		expectedChainId: assembled.chainId,
		contracts: Object.entries(assembled.exportData.contracts).map(([name, contract]) => ({
			name,
			address: contract.address,
		})),
	});
}

/**
 * One file an export writes: its path, and its contents exactly as written. Every export is RENDERED
 * into a list of these first (every refusal, the on-chain verify and a config's `format` function
 * included), and only then written, so a failed export writes nothing, and the deploy step and
 * `rocketh-export` write byte-identical files from the same renderer.
 */
export type ExportFile = {path: string; content: string};

/** Write rendered export files, in order, creating their folders. */
export function writeExportFiles(files: readonly ExportFile[]): void {
	for (const file of files) {
		fs.mkdirSync(path.dirname(file.path), {recursive: true});
		fs.writeFileSync(file.path, file.content);
	}
}

/**
 * Render `data` for the object-form outputs: `.ts` a default export `as const` cast to `widenType`,
 * `.js` a default export with its `.d.ts`, `.json` plain JSON. `prelude` holds the type
 * declarations `widenType` needs.
 */
function renderObjectOutputs(
	outputs: {ts: string[]; js: string[]; json: string[]},
	data: unknown,
	types: {prelude: string; widenType: string},
): ExportFile[] {
	const {prelude, widenType} = types;
	const files: ExportFile[] = [];
	if (outputs.ts.length > 0) {
		const newContent =
			prelude +
			`const _deployments = ${JSON.stringify(data, bigIntToStringReplacer, 2)} as const;\n` +
			`export default _deployments as ${widenType}<typeof _deployments>;\n`;
		for (const tsFile of outputs.ts) {
			files.push({path: tsFile, content: newContent});
		}
	}

	if (outputs.js.length > 0) {
		const newContent = `export default /** @type {const} **/ (${JSON.stringify(data, bigIntToStringReplacer, 2)});`;
		const dtsContent =
			prelude +
			`type _Deployments = ${JSON.stringify(data, bigIntToStringReplacer, 2)};\n` +
			`declare const _default: ${widenType}<_Deployments>;\nexport default _default;`;
		for (const jsFile of outputs.js) {
			files.push({path: jsFile, content: newContent});
			files.push({path: declarationPathFor(jsFile), content: dtsContent});
		}
	}

	if (outputs.json.length > 0) {
		const newContent = JSON.stringify(data, bigIntToStringReplacer, 2);
		for (const jsonFile of outputs.json) {
			files.push({path: jsonFile, content: newContent});
		}
	}
	return files;
}

/**
 * Where the `.d.ts` of a `.js` output goes: the path with its EXTENSION replaced by `.d.ts`, so a
 * folder whose name contains `.js` (`web.js-app/out.js`) is left as it is. A `--js` path is not
 * checked for its extension, so one with another extension (`out.mjs`) or none (`out`) gets
 * `out.d.ts` beside it rather than having its declarations written over it.
 */
function declarationPathFor(jsFile: string): string {
	const extension = path.extname(jsFile);
	return jsFile.slice(0, jsFile.length - extension.length) + '.d.ts';
}

/**
 * Write an environment's deployments to the output files asked for.
 *
 * Every refusal about the caller's own arguments (no output, a blank dev chain name, a bad export
 * path, a deployment name that cannot be a module export) is raised BEFORE any file is written, as
 * is the on-chain verify, so a failed export leaves every previous output byte-identical.
 */
export async function exportDeployments(config: ResolvedUserConfig, environmentName: string, options: ExportOptions) {
	writeExportFiles(await renderDeployments(config, environmentName, options));
}

/**
 * What {@link exportDeployments} would write, rendered and not written: every refusal and the
 * on-chain verify happen here, so a caller that writes the result writes exactly that export.
 */
export async function renderDeployments(
	config: ResolvedUserConfig,
	environmentName: string,
	options: ExportOptions,
): Promise<ExportFile[]> {
	// Checked before the environment is even looked up: this is about the caller's own arguments,
	// and reporting a missing output path is actionable whatever state the deployments are in.
	if (!options.out && !options.tots && !options.tojs && !options.tojson && !options.tojsm && !options.totsm) {
		throw new NoOutputPathError(environmentName);
	}
	if (options.devChainName !== undefined && options.devChainName.trim() === '') {
		throw new InvalidDevChainNameError(environmentName);
	}

	// Normalized here, above the load, so the failure below can name the files it did NOT write.
	const fromOut =
		options.out !== undefined || options.namedExports
			? resolveExportPaths(asList(options.out), {namedExports: options.namedExports})
			: {ts: [], js: [], json: [], tsm: [], jsm: []};
	const js = [...asList(options.tojs), ...fromOut.js];
	const ts = [...asList(options.tots), ...fromOut.ts];
	const json = [...asList(options.tojson), ...fromOut.json];

	const tsmodule = [...asList(options.totsm), ...fromOut.tsm];
	const jsmodule = [...asList(options.tojsm), ...fromOut.jsm];

	const assembled = await assembleEnvironmentExport(config, environmentName, options);

	// Nothing to export is a failure, not a silent success (see `NoDeploymentsError`). It is
	// raised BEFORE any mkdir or write, so a failed export leaves every output file byte-identical.
	if (!assembled) {
		throw noDeploymentsError(config.deployments, environmentName, [...ts, ...js, ...json, ...tsmodule, ...jsmodule]);
	}
	const {exportData} = assembled;
	const chainInfo = exportData.chain;

	// For verification a REAL provider is needed: the caller's, or one built from the endpoint the
	//  config resolves to for this environment (the chain metadata above was read with a dummy one).
	const providerForVerification = options.verify
		? await resolveVerificationProvider(
				config,
				parseInt(assembled.chainId),
				environmentName,
				options.provider,
				assembled.devExport,
				options,
			)
		: undefined;

	// Checked ONCE for both module modes, and ahead of writing ANY output (the object ones
	//  included) and of the on-chain verify: a name that cannot be an identifier makes the generated
	//  file unparseable, and half-writing an export the consumer cannot load is the
	//  silent-stale-file failure this package already refuses elsewhere.
	if (tsmodule.length > 0 || jsmodule.length > 0) {
		const invalidNames = Object.keys(exportData.contracts).filter((name) => !isValidModuleExportName(name));
		if (invalidNames.length > 0) {
			throw new InvalidModuleExportNameError({environmentName, deploymentNames: invalidNames});
		}
	}

	// BEFORE any file is written, and after the export data is assembled so the addresses checked
	//  are exactly the ones about to be shipped. A failure here must leave the previous output
	//  untouched: a half-verified file is worse than an old one, because it looks current.
	if (providerForVerification) {
		await verifyAssembledExport(providerForVerification, assembled);
	}

	const files = renderObjectOutputs({ts, js, json}, exportData, {
		prelude: CHAIN_TYPE_PRELUDE,
		widenType: 'WidenChainOf',
	});

	if (tsmodule.length > 0) {
		let newContent =
			CHAIN_TYPE_PRELUDE +
			`const _chain = ${JSON.stringify(chainInfo, bigIntToStringReplacer, 2)} as const;\n` +
			`export const chain = _chain as WidenChain<typeof _chain>;\n`;

		for (const contractName of Object.keys(exportData.contracts)) {
			newContent += `export const ${contractName} = ${JSON.stringify(
				exportData.contracts[contractName],
				bigIntToStringReplacer,
				2,
			)} as const;`;
		}

		for (const tsFile of tsmodule) {
			files.push({path: tsFile, content: newContent});
		}
	}

	if (jsmodule.length > 0) {
		// TODO test
		let newContent = `export const chain = /** @type {const} **/ (${JSON.stringify(
			chainInfo,
			bigIntToStringReplacer,
			2,
		)});\n`;

		for (const contractName of Object.keys(exportData.contracts)) {
			newContent += `export const ${contractName} = /** @type {const} **/ (${JSON.stringify(
				exportData.contracts[contractName],
				bigIntToStringReplacer,
				2,
			)});`;
		}

		for (const jsFile of jsmodule) {
			files.push({path: jsFile, content: newContent});
		}
	}
	return files;
}

/**
 * What {@link collectAllDeployments} takes: the per-environment options that apply to every entry.
 *
 * No `provider`: one provider answers for one chain, and an all-environment export spans chains, so
 * `verify` connects to each environment's own endpoint through `connectProvider`.
 */
export type CollectAllDeploymentsOptions = Pick<
	ExportOptions,
	'includeBytecode' | 'verify' | 'devChainName' | 'connectProvider' | 'resolveConfigurationVariable'
>;

/**
 * What {@link exportAllDeployments} takes. The object forms only (`out`, `tots`, `tojs`, `tojson`):
 * `namedExports`, `totsm` and `tojsm` are accepted so a command can pass its user's flags through,
 * and REFUSED ({@link InvalidExportPathError}, reason `named-exports-with-all`), because named
 * exports take the deployments' names, which collide across environments.
 */
export type ExportAllOptions = Omit<ExportOptions, 'provider'>;

/**
 * Whether an environment folder holds at least one deployment record: a `.json` file whose name
 * does not start with a dot. Checked before loading, so a folder holding only a `.migrations.json`
 * (or anything else that is not a deployment) is skipped rather than refused for lacking a `.chain`.
 */
function holdsDeploymentRecord(environmentPath: string): boolean {
	try {
		return fs
			.readdirSync(environmentPath, {withFileTypes: true})
			.some((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name.endsWith('.json'));
	} catch {
		return false;
	}
}

/** The environment folders of a deployments folder (dotfiles excluded), sorted, or `undefined` if it is absent. */
function listEnvironmentFolders(deploymentsFolder: string): string[] | undefined {
	let names: string[];
	try {
		names = fs.readdirSync(deploymentsFolder);
	} catch {
		return undefined;
	}
	return names
		.filter(
			(name) =>
				!name.startsWith('.') &&
				fs.statSync(path.join(deploymentsFolder, name), {throwIfNoEntry: false})?.isDirectory() === true,
		)
		.sort();
}

/**
 * The failure for an all-environment export with nothing to export. Same class and reasons as the
 * single-environment one, with `environmentName` empty and `environmentPath` the deployments folder:
 * `missing-folder` when the deployments folder itself is absent, `no-records` when no environment
 * folder in it holds a deployment.
 */
function noDeploymentsAnywhereError(
	deploymentsFolder: string,
	environmentFolders: string[] | undefined,
	outputFiles: string[],
): NoDeploymentsError {
	const deploymentsPath = path.resolve(deploymentsFolder);
	const lines: string[] = [`no deployments to export for any environment`];
	if (environmentFolders === undefined) {
		lines.push(`  the deployments folder does not exist: ${deploymentsPath}`);
		lines.push(`  check the deployments folder (-d, or 'deployments' in the config) and deploy first`);
	} else if (environmentFolders.length === 0) {
		lines.push(`  no environment has been deployed yet under ${deploymentsPath}`);
	} else {
		lines.push(`  no environment folder under ${deploymentsPath} holds a deployment record`);
		lines.push(`  folders found: ${environmentFolders.join(', ')}`);
	}
	const leftBehind = outputFiles.filter((file) => fs.existsSync(file)).map((file) => path.resolve(file));
	if (leftBehind.length > 0) {
		lines.push(
			`  nothing was written: ${leftBehind.join(', ')} ${leftBehind.length > 1 ? 'still hold' : 'still holds'} the result of a previous export`,
		);
	}
	return new NoDeploymentsError({
		environmentName: '',
		environmentPath: deploymentsPath,
		reason: environmentFolders === undefined ? 'missing-folder' : 'no-records',
		message: lines.join('\n'),
	});
}

async function collect(
	config: ResolvedUserConfig,
	options: CollectAllDeploymentsOptions,
	outputFiles: string[],
): Promise<ExportedDeploymentsByChain> {
	if (options.devChainName !== undefined && options.devChainName.trim() === '') {
		throw new InvalidDevChainNameError('');
	}

	const environmentFolders = listEnvironmentFolders(config.deployments);
	const assembledList: AssembledExport[] = [];
	for (const environmentName of environmentFolders ?? []) {
		if (!holdsDeploymentRecord(path.join(config.deployments, environmentName))) {
			continue;
		}
		const assembled = await assembleEnvironmentExport(config, environmentName, options);
		if (assembled) {
			assembledList.push(assembled);
		}
	}

	if (assembledList.length === 0) {
		throw noDeploymentsAnywhereError(config.deployments, environmentFolders, outputFiles);
	}

	// Each environment against ITS OWN chain, every one before anything is written or returned: the
	//  same rule as a single-environment export, applied per entry.
	if (options.verify) {
		// one for all of them, so that a keystore's password is asked once
		const connection = askingVariablesOnce({
			connectProvider: options.connectProvider,
			resolveConfigurationVariable: options.resolveConfigurationVariable ?? configurationVariableResolver(),
		});
		for (const assembled of assembledList) {
			const provider = await resolveVerificationProvider(
				config,
				parseInt(assembled.chainId),
				assembled.exportData.name,
				undefined,
				assembled.devExport,
				connection,
			);
			await verifyAssembledExport(provider, assembled);
		}
	}

	const byChain: ExportedDeploymentsByChain = {};
	for (const assembled of assembledList) {
		// Keyed by the decimal id, whatever way `.chain` wrote it.
		const key = String(parseInt(assembled.chainId));
		(byChain[key] ??= {})[assembled.exportData.name] = assembled.exportData;
	}
	return byChain;
}

/**
 * Build the all-environment export (ADR 0024): every folder under the deployments folder, keyed by
 * chain id then environment name, each entry exactly what {@link exportDeployments} writes for that
 * environment. Dotfiles and folders with no deployment record are skipped; when no environment holds
 * one, it throws {@link NoDeploymentsError} (`environmentName` empty).
 *
 * This is the object a deploy command's `--export-all` writes, and the data a config formatter
 * receives for an all-environment export.
 */
export async function collectAllDeployments(
	config: ResolvedUserConfig,
	options: CollectAllDeploymentsOptions = {},
): Promise<ExportedDeploymentsByChain> {
	return collect(config, options, []);
}

/**
 * Write the all-environment export ({@link collectAllDeployments}) to the output files asked for,
 * in the object forms, and return it.
 *
 * As for {@link exportDeployments}, every refusal (no output, a named-export form, a bad path, a
 * blank dev chain name, nothing to export, a failed verify) is raised BEFORE any file is written.
 */
export async function exportAllDeployments(
	config: ResolvedUserConfig,
	options: ExportAllOptions,
): Promise<ExportedDeploymentsByChain> {
	const {files, data} = await renderAllDeployments(config, options);
	writeExportFiles(files);
	return data;
}

/**
 * What {@link exportAllDeployments} would write, rendered and not written, with the keyed object it
 * renders: every refusal and the on-chain verify happen here.
 */
export async function renderAllDeployments(
	config: ResolvedUserConfig,
	options: ExportAllOptions,
): Promise<{files: ExportFile[]; data: ExportedDeploymentsByChain}> {
	// Refused first: it is about which flags were combined, whatever the paths say.
	const namedPaths = [
		...asList(options.totsm),
		...asList(options.tojsm),
		...(options.namedExports ? asList(options.out) : []),
	];
	if (options.namedExports || namedPaths.length > 0) {
		throw new InvalidExportPathError({reason: 'named-exports-with-all', paths: namedPaths});
	}
	if (!options.out && !options.tots && !options.tojs && !options.tojson) {
		throw new NoOutputPathError('');
	}

	const fromOut = options.out !== undefined ? resolveExportPaths(asList(options.out)) : {ts: [], js: [], json: []};
	const ts = [...asList(options.tots), ...fromOut.ts];
	const js = [...asList(options.tojs), ...fromOut.js];
	const json = [...asList(options.tojson), ...fromOut.json];

	const byChain = await collect(config, options, [...ts, ...js, ...json]);

	const files = renderObjectOutputs({ts, js, json}, byChain, {
		prelude: CHAIN_TYPE_PRELUDE + BY_CHAIN_TYPE_PRELUDE,
		widenType: 'WidenDeploymentsByChain',
	});
	return {files, data: byChain};
}
