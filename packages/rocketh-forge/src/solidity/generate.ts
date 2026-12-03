/**
 * The Solidity access layer: pure functions from deployment records (and forge's build) to the
 * source of the generated files. Nothing here reads or writes a file; `./index.ts` does.
 *
 * Two files are generated, plus the fixture's data:
 *
 * - `DeploymentInterfaces.g.sol`: a Solidity interface for each deployment that has no contract type
 *   to return (a diamond, whose ABI is the merge of its facets; a contract that is not in the forge
 *   build).
 * - `Deployments.g.sol`: the `Deployer` type (a user-defined value type over a fixed address), the
 *   `RockethDeployments` library attached to it globally with `has`, `getAddress`, `get` and one
 *   typed accessor per deployment (`deployer.Counter()` returns a `Counter`), and `getDeployer()`,
 *   which picks the deployments to read (`ROCKETH_ENVIRONMENT`), loads the fixture when that is what
 *   it reads, and records its pick as code at the fixed address (`vm.etch`).
 *
 * Everything reads with cheatcodes only (`vm.readFile` of the records, and the fixed address's code),
 * never with a call to a contract: `vm.prank`, `vm.expectRevert` and the like apply to the next call,
 * and a call made by an accessor would take them from the call made on what it returns.
 *
 * The layer reads deployments and never makes them (ADR 0018); the library is where typed deploy
 * calls would go if they are ever added, as forge-deploy has them.
 */
import path from 'node:path';
import {getAddress, keccak256, toHex} from 'viem';
import {abiItemSignature, abiToSolidityInterface, selectInterfaceItems, type AbiItemLike} from './abi-to-solidity.js';
import {assignIdentifiers} from './identifiers.js';
import type {DeploymentRecord, DeploymentSource} from './records.js';
import type {ForgeContract} from '../forge-artifacts.js';

/** The chain id `forge test` runs on by default, and the one the fixture is made on. */
export const FIXTURE_CHAIN_ID = 31337;
/** The environment variable naming the rocketh environment a forge test or script reads. */
export const ENVIRONMENT_VARIABLE = 'ROCKETH_ENVIRONMENT';
/**
 * The address a `Deployer` wraps, the bytes of "rocketh-deployer" (forge-deploy's scheme, with
 * another address, so both can be used during a migration). `getDeployer()` records there which
 * deployments are read (the environment's name and its records' folder, ABI-encoded and placed as
 * code with `vm.etch`), so a later `getDeployer()` finds them. A cheatcode, not a transaction, so a
 * `forge script` under broadcast does not send it.
 */
export const DEPLOYER_ADDRESS = getAddress(toHex('rocketh-deployer', {size: 20}));
/** The command a stale fixture tells the user to run, when the generation was given no options. */
export const REGENERATE_COMMAND =
	'forge build --skip test --skip script && rocketh-forge artifacts && rocketh-forge solidity';
/**
 * The oldest solc the generated code compiles with (`using ... global` needs 0.8.13). A contract
 * compiled by an older one cannot be imported by `Deployments.g.sol`.
 */
export const MINIMUM_SOLC_VERSION = '0.8.13';

export const INTERFACES_FILE = 'DeploymentInterfaces.g.sol';
export const DEPLOYMENTS_FILE = 'Deployments.g.sol';

/**
 * Names a deployment's accessor cannot use, since they sit next to it: the names the generated code
 * declares itself, and the members typed deploy calls would add to `Deployer` (forge-deploy's), so
 * adding those later renames no accessor. A deployment named after one of them gets a trailing `_`
 * (see `toSolidityIdentifier`).
 */
export const RESERVED_ACCESSOR_NAMES: ReadonlySet<string> = new Set([
	'Deployer',
	'getDeployer',
	'RockethDeployments',
	'RockethDeployer',
	'RockethDeployment',
	'RockethVm',
	'ROCKETH_VM',
	'ROCKETH_DEPLOYER_ADDRESS',
	'environment',
	'has',
	'get',
	'getAddress',
	'wrap',
	'unwrap',
	// forge-deploy's `Deployer` members
	'save',
	'deploy',
	'newDeployments',
	'ignoreDeployment',
	'isTagEnabled',
	'activatePrank',
	'deactivatePrank',
	'prankStatus',
	'setAutoBroadcast',
	'autoBroadcasting',
]);

/**
 * Prefixes a deployment's accessor cannot start with: forge-deploy's typed deploy calls are
 * `deploy_<Contract>`. A deployment name starting with one gets a leading `_`.
 */
export const RESERVED_ACCESSOR_PREFIXES: readonly string[] = ['deploy_'];

/**
 * The Solidity type an accessor returns: a contract of the forge build, an interface generated from
 * the record's ABI, or the address alone (a library, which Solidity cannot use as a type).
 */
export type AccessorType =
	| {kind: 'contract'; sourceName: string; contractName: string}
	| {kind: 'interface'; interfaceName: string; abi: readonly unknown[]}
	| {kind: 'address'};

export type Accessor = {
	/** The deployment's name, as rocketh records it. */
	name: string;
	/** The accessor's Solidity name. */
	identifier: string;
	type: AccessorType;
	/** Which sources have this deployment. */
	sources: string[];
};

/** A check the fixture makes at `setUp()`: the current build's creation code of an artifact. */
export type CodeCheck = {artifact: string; codeHash: `0x${string}`};

export type FixtureData = {
	/** The folder of the fixture's data, relative to the project root. */
	folder: string;
	blockNumber: bigint;
	timestamp: bigint;
	codeChecks: CodeCheck[];
};

/**
 * Whether runtime code is a library's: solc starts a library with a guard against being called
 * other than by `DELEGATECALL`, `PUSH20 <its address> ADDRESS EQ`, whose address is zero until the
 * library is deployed.
 */
export function isLibraryCode(deployedBytecode: unknown): boolean {
	return typeof deployedBytecode === 'string' && /^0x730{40}3014/i.test(deployedBytecode);
}

/** The solc version (`0.8.28`) the metadata names, when it does. */
export function compilerVersion(metadata: unknown): string | undefined {
	if (typeof metadata !== 'string') {
		return undefined;
	}
	try {
		const version = JSON.parse(metadata)?.compiler?.version;
		const match = typeof version === 'string' ? /^(\d+)\.(\d+)\.(\d+)/.exec(version) : null;
		return match ? match[0] : undefined;
	} catch {
		return undefined;
	}
}

function compareVersions(a: string, b: string): number {
	const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
	for (let i = 0; i < 3; i++) {
		if (x[i] !== y[i]) {
			return x[i] - y[i];
		}
	}
	return 0;
}

function parseCompilationTarget(metadata: unknown): {sourceName: string; contractName: string} | undefined {
	if (typeof metadata !== 'string') {
		return undefined;
	}
	try {
		const parsed = JSON.parse(metadata);
		const target = Object.entries(parsed?.settings?.compilationTarget ?? {})[0] as [string, string] | undefined;
		return target ? {sourceName: target[0], contractName: target[1]} : undefined;
	} catch {
		return undefined;
	}
}

function functionSignatures(abi: readonly unknown[]): Set<string> {
	const result = new Set<string>();
	for (const item of abi as readonly AbiItemLike[]) {
		if (item && typeof item === 'object' && item.type === 'function') {
			result.add(abiItemSignature(item));
		}
	}
	return result;
}

function contractKey(sourceName: string, contractName: string): string {
	return `${sourceName}:${contractName}`;
}

export function indexContracts(contracts: readonly ForgeContract[]): Map<string, ForgeContract> {
	return new Map(contracts.map((c) => [contractKey(c.sourceName, c.contractName), c]));
}

/**
 * The contract in the forge build a record was deployed from, when there is one: the contract its
 * solc metadata names, as long as forge built it.
 */
export function findRecordContract(
	record: DeploymentRecord,
	contracts: ReadonlyMap<string, ForgeContract>,
): ForgeContract | undefined {
	const target = parseCompilationTarget(record.metadata);
	return target ? contracts.get(contractKey(target.sourceName, target.contractName)) : undefined;
}

/**
 * The Solidity type of a deployment's accessor.
 *
 * - A library (recognised by its code, `isLibraryCode`) cannot be a Solidity type: its accessor
 *   returns its address.
 * - A diamond (its record has `facets`) has no single contract type: its accessor returns an
 *   interface generated from the merged ABI its record holds.
 * - A proxy's `<name>` record (it has `implementation`) is typed with the IMPLEMENTATION's contract
 *   at the proxy's address, as it is in TypeScript; the record's metadata is the implementation's.
 * - Any other record is typed with the contract its metadata names when forge built it and that
 *   contract declares every function the record's ABI has. Otherwise (a contract from outside the
 *   build, a record whose ABI was merged) it gets an interface from the record's ABI.
 */
export function resolveAccessorType(
	identifier: string,
	record: DeploymentRecord,
	contracts: ReadonlyMap<string, ForgeContract>,
): AccessorType {
	const asInterface: AccessorType = {kind: 'interface', interfaceName: `I${identifier}`, abi: record.abi};
	if (record.facets !== undefined) {
		return asInterface;
	}
	const contract = findRecordContract(record, contracts);
	if (isLibraryCode(contract ? contract.artifact.deployedBytecode : record.deployedBytecode)) {
		return {kind: 'address'};
	}
	if (!contract) {
		return asInterface;
	}
	const asContract: AccessorType = {
		kind: 'contract',
		sourceName: contract.sourceName,
		contractName: contract.contractName,
	};
	if (record.implementation !== undefined) {
		return asContract;
	}
	const declared = functionSignatures(contract.artifact.abi);
	for (const signature of functionSignatures(record.abi)) {
		if (!declared.has(signature)) {
			return asInterface;
		}
	}
	return asContract;
}

function sameType(a: AccessorType, b: AccessorType): boolean {
	if (a.kind === 'contract' && b.kind === 'contract') {
		return a.sourceName === b.sourceName && a.contractName === b.contractName;
	}
	if (a.kind === 'interface' && b.kind === 'interface') {
		return (
			JSON.stringify([...functionSignatures(a.abi)].sort()) === JSON.stringify([...functionSignatures(b.abi)].sort())
		);
	}
	return a.kind === 'address' && b.kind === 'address';
}

/**
 * The solc version every contract `Deployments.g.sol` imports must have been compiled by, when the
 * project does not say (see `ResolveAccessorsOptions.solc`): they all share its compilation unit.
 * It is the version most of them were compiled by (the newest on a tie), among those the generated
 * code compiles with; `undefined` when no contract type is returned.
 */
function majorityVersion(versions: readonly string[]): string | undefined {
	const counts = new Map<string, number>();
	for (const version of versions) {
		if (compareVersions(version, MINIMUM_SOLC_VERSION) >= 0) {
			counts.set(version, (counts.get(version) ?? 0) + 1);
		}
	}
	let best: string | undefined;
	for (const [version, count] of counts) {
		const bestCount = best ? counts.get(best)! : 0;
		if (count > bestCount || (count === bestCount && best && compareVersions(version, best) > 0)) {
			best = version;
		}
	}
	return best;
}

/**
 * One accessor per deployment name found in any source. A name's type comes from the first source
 * that has it (the fixture first, then the environments in name order); a source where the same name
 * resolves to another type is reported in `warnings`, since the accessor cannot be typed for both.
 */
export type ResolveAccessorsOptions = {
	/**
	 * The solc version `Deployments.g.sol` is compiled by, when the project says which
	 * (`rocketh-forge solidity --solc`, else `solc` / `solc_version` in foundry.toml's active
	 * profile), and where that comes from, for the warnings. Without it, the version most deployed
	 * contracts were compiled by.
	 */
	solc?: {version: string; origin: string};
};

export function resolveAccessors(
	sources: readonly DeploymentSource[],
	contracts: readonly ForgeContract[],
	options: ResolveAccessorsOptions = {},
): {accessors: Accessor[]; warnings: string[]} {
	const index = indexContracts(contracts);
	const names: string[] = [];
	for (const source of sources) {
		for (const name of Object.keys(source.deployments)) {
			if (!names.includes(name)) {
				names.push(name);
			}
		}
	}
	names.sort();
	const identifiers = assignIdentifiers(names, RESERVED_ACCESSOR_NAMES, RESERVED_ACCESSOR_PREFIXES);
	const warnings: string[] = [];
	const accessors: Accessor[] = [];
	const typeRecords = new Map<string, DeploymentRecord>();
	for (const name of names) {
		const identifier = identifiers.get(name)!;
		let type: AccessorType | undefined;
		let typeSource: string | undefined;
		const inSources: string[] = [];
		for (const source of sources) {
			const record = source.deployments[name];
			if (!record) {
				continue;
			}
			inSources.push(source.name);
			const resolved = resolveAccessorType(identifier, record, index);
			if (!type) {
				type = resolved;
				typeSource = source.name;
				typeRecords.set(name, record);
			} else if (!sameType(type, resolved)) {
				warnings.push(
					`deployment "${name}" is a ${describeType(type)} in ${typeSource} but a ${describeType(
						resolved,
					)} in ${source.name}; its accessor returns the first`,
				);
			}
		}
		accessors.push({name, identifier, type: type!, sources: inSources});
	}

	// every contract type is imported into `Deployments.g.sol`, so all must share its compilation
	//  unit: one compiled by another solc version gets an interface from its ABI instead
	const versionOf = (type: AccessorType) =>
		type.kind === 'contract'
			? compilerVersion(index.get(contractKey(type.sourceName, type.contractName))?.artifact.metadata)
			: undefined;
	let unitVersion: string | undefined;
	let unitDescription: string;
	if (options.solc) {
		const {version, origin} = options.solc;
		if (compareVersions(version, MINIMUM_SOLC_VERSION) >= 0) {
			unitVersion = version;
		} else {
			warnings.push(
				`solc ${version} (${origin}) is older than ${MINIMUM_SOLC_VERSION}, which the generated code needs: ${DEPLOYMENTS_FILE} cannot compile with it`,
			);
		}
		unitDescription = `${DEPLOYMENTS_FILE}, compiled by solc ${version} (${origin})`;
	} else {
		unitVersion = majorityVersion(
			accessors.flatMap((a) => {
				const version = versionOf(a.type);
				return version ? [version] : [];
			}),
		);
		unitDescription = unitVersion
			? `the other deployments (solc ${unitVersion})`
			: `the generated code (solc ${MINIMUM_SOLC_VERSION} or newer)`;
	}
	for (const accessor of accessors) {
		const version = versionOf(accessor.type);
		if (accessor.type.kind !== 'contract' || !version || version === unitVersion) {
			continue;
		}
		const interfaceName = `I${accessor.identifier}`;
		warnings.push(
			`deployment "${accessor.name}" is a ${describeType(accessor.type)} compiled by solc ${version}, which cannot share a compilation unit with ${unitDescription}; its accessor returns the interface ${interfaceName}, generated from its ABI`,
		);
		accessor.type = {kind: 'interface', interfaceName, abi: typeRecords.get(accessor.name)!.abi};
	}

	for (const accessor of accessors) {
		if (accessor.type.kind !== 'interface') {
			continue;
		}
		for (const {item, reason} of selectInterfaceItems(accessor.type.interfaceName, accessor.type.abi).leftOut) {
			warnings.push(
				`deployment "${accessor.name}": its ABI's ${item} is left out of ${accessor.type.interfaceName}: ${reason}; it is not renamed, since under another name it would have another selector`,
			);
		}
	}
	return {accessors, warnings};
}

function describeType(type: AccessorType): string {
	if (type.kind === 'contract') {
		return `${type.sourceName}:${type.contractName}`;
	}
	return type.kind === 'address' ? 'library (an address)' : 'contract with another ABI';
}

/**
 * The checks the fixture makes when a test loads it: for every contract of the forge build the
 * fixture deployed, the hash of its creation code. A contract with libraries to link is not checked,
 * since forge cannot give its creation code unlinked.
 *
 * It throws when a record's code already differs from the build: the deploy scripts then deployed
 * typed artifacts older than `out/` (`rocketh-forge artifacts` was not run after `forge build`), and
 * every test would fail on it.
 */
export function fixtureCodeChecks(fixture: DeploymentSource, contracts: readonly ForgeContract[]): CodeCheck[] {
	const index = indexContracts(contracts);
	const checks = new Map<string, CodeCheck>();
	for (const [name, record] of Object.entries(fixture.deployments)) {
		const contract = findRecordContract(record, index);
		if (!contract || !record.bytecode) {
			continue;
		}
		const linkReferences = contract.artifact.linkReferences ?? {};
		if (Object.keys(linkReferences).length > 0) {
			continue;
		}
		const artifact = contractKey(contract.sourceName, contract.contractName);
		if (record.bytecode.toLowerCase() !== contract.artifact.bytecode.toLowerCase()) {
			throw new Error(
				`the fixture deployed "${name}" with code that differs from ${artifact} in forge's current build: the typed artifacts are older than \`forge build\`. Run \`rocketh-forge artifacts\` before \`rocketh-forge solidity\`.`,
			);
		}
		checks.set(artifact, {artifact, codeHash: keccak256(contract.artifact.bytecode)});
	}
	return [...checks.values()].sort((a, b) => (a.artifact < b.artifact ? -1 : 1));
}

function solidityString(value: string): string {
	return JSON.stringify(value);
}

function importPath(fromFolder: string, target: string): string {
	let relative = path.posix.relative(fromFolder, target);
	if (!relative.startsWith('.')) {
		relative = `./${relative}`;
	}
	return relative;
}

const HEADER = (license: string) => `// SPDX-License-Identifier: ${license}
// GENERATED by \`rocketh-forge solidity\` (@rocketh/forge). Do not edit and do not commit: it is
// regenerated from your deployments.
pragma solidity ^0.8.13;
`;

/** The source of `DeploymentInterfaces.g.sol`. */
export function interfacesSource(accessors: readonly Accessor[]): string {
	const interfaces = accessors
		.filter((a): a is Accessor & {type: {kind: 'interface'}} => a.type.kind === 'interface')
		.map(
			(a) =>
				`/// @notice the ABI of the deployment "${a.name}"\n${abiToSolidityInterface(a.type.interfaceName, a.type.abi)}`,
		);
	return `${HEADER('UNLICENSED')}${interfaces.length > 0 ? '\n' + interfaces.join('\n\n') + '\n' : ''}`;
}

export type DeploymentsSourceOptions = {
	/** The folder the files are generated into, relative to the project root. */
	outputFolder: string;
	accessors: readonly Accessor[];
	/** The folder of the environments' records, relative to the project root (`deployments`). */
	deploymentsFolder: string;
	/**
	 * The only environments selected by chain (\`rocketh-forge solidity -e\`). By default, every
	 * folder of the deployments folder, listed at test time.
	 */
	environmentNames?: readonly string[];
	fixture?: FixtureData;
	/** The command a stale fixture tells the user to run (default \`REGENERATE_COMMAND\`). */
	regenerateCommand?: string;
};

/** The source of `Deployments.g.sol`. */
export function deploymentsSource(options: DeploymentsSourceOptions): string {
	const {outputFolder, accessors, deploymentsFolder, environmentNames, fixture} = options;
	const regenerateCommand = options.regenerateCommand ?? REGENERATE_COMMAND;
	const imports: string[] = [];
	const typeKey = (type: AccessorType): string | undefined =>
		type.kind === 'contract'
			? `contract:${type.sourceName}:${type.contractName}`
			: type.kind === 'interface'
				? `interface:${type.interfaceName}`
				: undefined;
	const typeAliases = new Map<string, string>();
	let aliasCounter = 0;
	for (const accessor of accessors) {
		const key = typeKey(accessor.type);
		if (key === undefined || typeAliases.has(key)) {
			continue;
		}
		const alias = `__Rocketh_T${aliasCounter++}`;
		typeAliases.set(key, alias);
		if (accessor.type.kind === 'contract') {
			imports.push(
				`import {${accessor.type.contractName} as ${alias}} from ${solidityString(importPath(outputFolder, accessor.type.sourceName))};`,
			);
		} else if (accessor.type.kind === 'interface') {
			imports.push(`import {${accessor.type.interfaceName} as ${alias}} from "./${INTERFACES_FILE}";`);
		}
	}

	const accessorFunctions = accessors.map((accessor) => {
		const {type} = accessor;
		if (type.kind === 'address') {
			return `	/// @notice the address of the deployment "${accessor.name}", a library
	function ${accessor.identifier}(Deployer deployer) internal view returns (address) {
		return __rocketh_require(deployer, ${solidityString(accessor.name)});
	}`;
		}
		const alias = typeAliases.get(typeKey(type)!)!;
		const typeDescription =
			type.kind === 'contract'
				? `${type.sourceName}:${type.contractName}`
				: `${type.interfaceName} (${INTERFACES_FILE})`;
		return `	/// @notice the deployment "${accessor.name}", as ${typeDescription}
	function ${accessor.identifier}(Deployer deployer) internal view returns (${alias}) {
		return ${alias}(__rocketh_require(deployer, ${solidityString(accessor.name)}));
	}`;
	});

	// the environments looked at to find the one on the current chain: listed at test time, so an
	//  environment deployed after the generation is found, unless \`-e\` restricted them
	const environmentList =
		environmentNames !== undefined
			? `	names = new string[](${environmentNames.length});
${environmentNames.map((name, i) => `	names[${i}] = ${solidityString(name)};`).join('\n')}${environmentNames.length > 0 ? '\n' : ''}	deployments;`
			: `	if (!ROCKETH_VM.exists(deployments)) {
		return new string[](0);
	}
	RockethVm.DirEntry[] memory entries = ROCKETH_VM.readDir(deployments);
	names = new string[](entries.length);
	uint256 count;
	for (uint256 i = 0; i < entries.length; i++) {
		string memory name = __rocketh_baseName(entries[i].path);
		// dot folders are not environments
		if (entries[i].isDir && bytes(name).length > 0 && bytes(name)[0] != ".") {
			names[count++] = name;
		}
	}
	assembly ("memory-safe") {
		mstore(names, count)
	}`;

	const fixtureFunctions = fixture
		? `
// Brings the fixture (the state a run of the deploy scripts left on a fresh chain) into forge's
//  EVM, after checking the contracts it deployed are still the ones forge builds.
function __rocketh_loadFixture() {
	// \`forge coverage\` builds without the optimizer, so its code never matches the fixture's: the
	//  check is skipped there, and the tests run against the fixture's code
	if (!__rocketh_isContext(ROCKETH_CONTEXT_COVERAGE)) {
${fixture.codeChecks.map((c) => `		__rocketh_checkCode(${solidityString(c.artifact)}, ${c.codeHash});`).join('\n')}
	}
	ROCKETH_VM.loadAllocs(string.concat(ROCKETH_VM.projectRoot(), ${solidityString(`/${fixture.folder}/allocs.json`)}));
	// a state load carries no block number nor timestamp: set them to the fixture's head, so a
	//  contract that stored one at deployment does not see forge's defaults as being before it
	ROCKETH_VM.roll(${fixture.blockNumber});
	ROCKETH_VM.warp(${fixture.timestamp});
}

function __rocketh_checkCode(string memory artifact, bytes32 expected) view {
	try ROCKETH_VM.getCode(artifact) returns (bytes memory code) {
		if (keccak256(code) == expected) {
			return;
		}
	} catch {}
	revert(
		string.concat(
			"rocketh: the fixture is stale, ",
			artifact,
			${solidityString(` changed since it was generated. Run \`${regenerateCommand}\``)}
		)
	);
}

// forge-std's \`ForgeContext\` values
uint8 constant ROCKETH_CONTEXT_COVERAGE = 2;
uint8 constant ROCKETH_CONTEXT_SCRIPT_BROADCAST = 6;
uint8 constant ROCKETH_CONTEXT_SCRIPT_RESUME = 7;

// \`false\` on a forge too old to have \`vm.isContext\`
function __rocketh_isContext(uint8 context) view returns (bool) {
	try ROCKETH_VM.isContext(context) returns (bool result) {
		return result;
	} catch {
		return false;
	}
}
`
		: '';

	const selection = fixture
		? `	if (
		keccak256(bytes(environmentName)) == keccak256("fixture") ||
		(bytes(environmentName).length == 0 && block.chainid == ${FIXTURE_CHAIN_ID})
	) {
		if (block.chainid != ${FIXTURE_CHAIN_ID}) {
			revert(
				string.concat(
					"rocketh: ${ENVIRONMENT_VARIABLE} names \\"fixture\\", which is made on chain ${FIXTURE_CHAIN_ID}, but the current chain is ",
					ROCKETH_VM.toString(block.chainid)
				)
			);
		}
		// a forge script broadcasting to a node on chain ${FIXTURE_CHAIN_ID} would compute its transactions
		//  against the fixture's state, not the node's
		if (
			__rocketh_isContext(ROCKETH_CONTEXT_SCRIPT_BROADCAST) || __rocketh_isContext(ROCKETH_CONTEXT_SCRIPT_RESUME)
		) {
			revert(
				${solidityString(
					`rocketh: a forge script that broadcasts reads the fixture, not the deployments on the node it broadcasts to; set ${ENVIRONMENT_VARIABLE} to the environment whose deployments it reads (localhost, for instance)`,
				)}
			);
		}
		__rocketh_loadFixture();
		environmentName = "fixture";
		folder = ${solidityString(`${fixture.folder}/deployments`)};
	}`
		: `	// no fixture was generated (\`rocketh-forge solidity --no-fixture\`)`;

	return `${HEADER('UNLICENSED')}
${imports.join('\n')}${imports.length > 0 ? '\n' : ''}
/// @notice The cheatcodes the generated code uses (a subset of forge-std's \`Vm\`, declared here so
///  the generated code needs nothing installed).
interface RockethVm {
	function envOr(string calldata name, string calldata defaultValue) external view returns (string memory value);
	function projectRoot() external view returns (string memory path);
	function exists(string calldata path) external view returns (bool result);
	function readFile(string calldata path) external view returns (string memory data);
	struct DirEntry {
		string errorMessage;
		string path;
		uint64 depth;
		bool isDir;
		bool isSymlink;
	}
	function readDir(string calldata path) external view returns (DirEntry[] memory entries);
	function parseJsonUint(string calldata json, string calldata key) external pure returns (uint256);
	function parseUint(string calldata stringifiedValue) external pure returns (uint256 parsedValue);
	function trim(string calldata input) external pure returns (string memory output);
	function parseJsonAddress(string calldata json, string calldata key) external pure returns (address);
	function parseJsonBytes(string calldata json, string calldata key) external pure returns (bytes memory);
	function loadAllocs(string calldata pathToAllocsJson) external;
	function roll(uint256 newHeight) external;
	function warp(uint256 newTimestamp) external;
	function getCode(string calldata artifactPath) external view returns (bytes memory creationBytecode);
	function etch(address target, bytes calldata newRuntimeBytecode) external;
	function toString(uint256 value) external pure returns (string memory stringifiedValue);
	// \`context\` is forge-std's \`ForgeContext\` enum
	function isContext(uint8 context) external view returns (bool result);
}

RockethVm constant ROCKETH_VM = RockethVm(address(uint160(uint256(keccak256("hevm cheat code")))));

// The address a \`Deployer\` wraps (the bytes of "rocketh-deployer"). \`getDeployer()\` records there
//  which deployments are read: \`abi.encode(environment, folder)\`, placed as code with \`vm.etch\`.
address constant ROCKETH_DEPLOYER_ADDRESS = ${DEPLOYER_ADDRESS};

// A deployment, from its record (deployments/<environment>/<Name>.json).
struct RockethDeployment {
	address payable addr;
	bytes bytecode;
	bytes args;
}

// The deployments rocketh made, by name. Get it with \`getDeployer()\`; then
//  \`deployer.Counter()\` returns the deployment named "Counter", typed.
type Deployer is address;

using RockethDeployments for Deployer global;

// Every function here reads with cheatcodes only, never with a call to a contract, so that
//  \`vm.prank(alice); deployer.Counter().inc();\` sends \`inc\` from alice: \`vm.prank\`, \`vm.expectRevert\`
//  and the like apply to the next call, which is then the one made on what an accessor returns.
library RockethDeployments {
	/// @notice the rocketh environment whose deployments are read ("fixture" for the fixture)
	function environment(Deployer deployer) internal view returns (string memory environmentName) {
		(environmentName, ) = __rocketh_selection(deployer);
	}

	/// @notice whether a deployment exists with that name
	function has(Deployer deployer, string memory name) internal view returns (bool exists) {
		(exists, ) = __rocketh_read(deployer, name);
	}

	/// @notice the deployment's address, or the zero address when there is none with that name
	function getAddress(Deployer deployer, string memory name) internal view returns (address payable addr) {
		(bool exists, string memory json) = __rocketh_read(deployer, name);
		if (exists) {
			addr = payable(ROCKETH_VM.parseJsonAddress(json, ".address"));
		}
	}

	/// @notice the deployment (address, creation code and ABI-encoded constructor arguments), with
	///  the zero address when there is none with that name
	function get(Deployer deployer, string memory name) internal view returns (RockethDeployment memory deployment) {
		(bool exists, string memory json) = __rocketh_read(deployer, name);
		if (exists) {
			deployment.addr = payable(ROCKETH_VM.parseJsonAddress(json, ".address"));
			deployment.bytecode = ROCKETH_VM.parseJsonBytes(json, ".bytecode");
			deployment.args = ROCKETH_VM.parseJsonBytes(json, ".argsData");
		}
	}
${accessorFunctions.length > 0 ? '\n' + accessorFunctions.join('\n\n') + '\n' : ''}
	function __rocketh_require(Deployer deployer, string memory name) private view returns (address payable addr) {
		addr = getAddress(deployer, name);
		if (addr == address(0)) {
			revert(
				string.concat("rocketh: no deployment named \\"", name, "\\" in environment \\"", environment(deployer), "\\"")
			);
		}
	}
}

// What \`getDeployer()\` recorded: the environment read and the folder of its records.
function __rocketh_selection(Deployer deployer) view returns (string memory environmentName, string memory folder) {
	bytes memory selection = Deployer.unwrap(deployer).code;
	if (selection.length == 0) {
		revert("rocketh: this Deployer was not returned by getDeployer(); call getDeployer() first (in setUp(), for a test)");
	}
	return abi.decode(selection, (string, string));
}

function __rocketh_read(Deployer deployer, string memory name) view returns (bool found, string memory json) {
	(, string memory folder) = __rocketh_selection(deployer);
	string memory path = string.concat(folder, "/", name, ".json");
	// not caught: when foundry.toml's fs_permissions does not let forge read the folder, forge's
	//  error says so, where "no deployment named ..." would mislead
	if (!ROCKETH_VM.exists(path)) {
		return (false, "");
	}
	return (true, ROCKETH_VM.readFile(path));
}

// The deployments to read. On first use it picks them, from the environment variable
//  ${ENVIRONMENT_VARIABLE} (a rocketh environment's name, or "fixture") or, when it is not set, the
//  fixture on chain ${FIXTURE_CHAIN_ID} and otherwise the environment whose records were made on the
//  current chain. For the fixture it also loads its state. Call it in \`setUp()\`. It uses cheatcodes
//  only, never a transaction, so a forge script may call it under \`vm.startBroadcast()\`.
function getDeployer() returns (Deployer) {
	if (ROCKETH_DEPLOYER_ADDRESS.code.length > 0) {
		return Deployer.wrap(ROCKETH_DEPLOYER_ADDRESS);
	}
	string memory environmentName = ROCKETH_VM.envOr(${solidityString(ENVIRONMENT_VARIABLE)}, string(""));
	string memory folder;
${selection}
	if (bytes(folder).length == 0) {
		string memory deployments = string.concat(ROCKETH_VM.projectRoot(), ${solidityString('/' + deploymentsFolder)});
		if (bytes(environmentName).length == 0) {
			environmentName = __rocketh_environmentForChain(deployments, block.chainid);
		} else {
			(bool known, uint256 chainId) = __rocketh_chainOf(string.concat(deployments, "/", environmentName));
			if (known && chainId != block.chainid) {
				revert(
					string.concat(
						"rocketh: ${ENVIRONMENT_VARIABLE} names \\"",
						environmentName,
						"\\", whose deployments are on chain ",
						ROCKETH_VM.toString(chainId),
						", but the current chain is ",
						ROCKETH_VM.toString(block.chainid)
					)
				);
			}
		}
		folder = string.concat(${solidityString(deploymentsFolder + '/')}, environmentName);
	}
	folder = string.concat(ROCKETH_VM.projectRoot(), "/", folder);
	// starts with a zero byte (STOP), so a call to the address does nothing
	ROCKETH_VM.etch(ROCKETH_DEPLOYER_ADDRESS, abi.encode(environmentName, folder));
	return Deployer.wrap(ROCKETH_DEPLOYER_ADDRESS);
}

// The environment whose records were made on \`chainId\`, from each environment's \`.chain\` file.
function __rocketh_environmentForChain(string memory deployments, uint256 chainId) view returns (string memory) {
	string[] memory names = __rocketh_environmentNames(deployments);
	string memory found;
	string memory all;
	uint256 count;
	for (uint256 i = 0; i < names.length; i++) {
		(bool known, uint256 environmentChainId) = __rocketh_chainOf(string.concat(deployments, "/", names[i]));
		if (known && environmentChainId == chainId) {
			found = names[i];
			all = count == 0 ? found : string.concat(all, ", ", found);
			count++;
		}
	}
	if (count == 1) {
		return found;
	}
	if (count > 1) {
		revert(
			string.concat(
				"rocketh: the environments ",
				all,
				" all have deployments on chain ",
				ROCKETH_VM.toString(chainId),
				"; set ${ENVIRONMENT_VARIABLE} to the one to read"
			)
		);
	}
	revert(
		string.concat(
			"rocketh: no environment has deployments on chain ",
			ROCKETH_VM.toString(chainId),
			"; set ${ENVIRONMENT_VARIABLE} to the environment to read"
		)
	);
}

function __rocketh_environmentNames(string memory deployments) view returns (string[] memory names) {
${environmentList}
}

// The chain an environment's records were made on: its \`.chain\` file, or the older \`.chainId\`.
function __rocketh_chainOf(string memory folder) view returns (bool known, uint256 chainId) {
	string memory chainFile = string.concat(folder, "/.chain");
	if (ROCKETH_VM.exists(chainFile)) {
		return (true, ROCKETH_VM.parseJsonUint(ROCKETH_VM.readFile(chainFile), ".chainId"));
	}
	string memory chainIdFile = string.concat(folder, "/.chainId");
	if (ROCKETH_VM.exists(chainIdFile)) {
		return (true, ROCKETH_VM.parseUint(ROCKETH_VM.trim(ROCKETH_VM.readFile(chainIdFile))));
	}
	return (false, 0);
}

function __rocketh_baseName(string memory path) pure returns (string memory) {
	bytes memory full = bytes(path);
	uint256 start;
	for (uint256 i = 0; i < full.length; i++) {
		if (full[i] == "/" || full[i] == "\\\\") {
			start = i + 1;
		}
	}
	bytes memory name = new bytes(full.length - start);
	for (uint256 i = 0; i < name.length; i++) {
		name[i] = full[start + i];
	}
	return string(name);
}
${fixtureFunctions}`;
}

/** The interface names, so a caller can tell users what to import. */
export function interfaceNames(accessors: readonly Accessor[]): string[] {
	return accessors.flatMap((a) => (a.type.kind === 'interface' ? [a.type.interfaceName] : []));
}
