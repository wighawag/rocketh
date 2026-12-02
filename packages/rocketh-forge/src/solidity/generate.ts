/**
 * The Solidity access layer: pure functions from deployment records (and forge's build) to the
 * source of the generated files. Nothing here reads or writes a file; `./index.ts` does.
 *
 * Three files are generated, plus the fixture's data:
 *
 * - `RockethDeployer.sol`: the `RockethDeployer` contract placed at a fixed address on first use (the
 *   mechanism forge-deploy uses), which answers `has`, `getAddress` and `get` by reading the
 *   deployment records with `vm.readFile`. It does not depend on the deployments.
 * - `DeploymentInterfaces.g.sol`: a Solidity interface for each deployment that has no contract type
 *   to return (a diamond, whose ABI is the merge of its facets; a contract that is not in the forge
 *   build).
 * - `Deployments.g.sol`: the `Deployer` type (a user-defined value type over the `RockethDeployer`'s
 *   address), the `RockethDeployments` library attached to it globally with one typed accessor per
 *   deployment (`deployer.Counter()` returns a `Counter`), and `getDeployer()`, which picks the
 *   deployments to read (`ROCKETH_ENVIRONMENT`), loads the fixture when that is what it reads, and
 *   places the `RockethDeployer`.
 *
 * The layer reads deployments and never makes them (ADR 0018); the library is where typed deploy
 * calls would go if they are ever added, as forge-deploy has them.
 */
import path from 'node:path';
import {getAddress, keccak256, toHex} from 'viem';
import {abiItemSignature, abiToSolidityInterface, type AbiItemLike} from './abi-to-solidity.js';
import {assignIdentifiers} from './identifiers.js';
import type {DeploymentRecord, DeploymentSource} from './records.js';
import type {ForgeContract} from '../forge-artifacts.js';

/** The chain id `forge test` runs on by default, and the one the fixture is made on. */
export const FIXTURE_CHAIN_ID = 31337;
/** The environment variable naming the rocketh environment a forge test or script reads. */
export const ENVIRONMENT_VARIABLE = 'ROCKETH_ENVIRONMENT';
/** Where the `RockethDeployer` is placed: the bytes of "rocketh-deployer", padded. */
export const DEPLOYER_ADDRESS = getAddress(toHex('rocketh-deployer', {size: 20}));
/** The command a stale fixture tells the user to run. */
export const REGENERATE_COMMAND = 'forge build && rocketh-forge artifacts && rocketh-forge solidity';

export const DEPLOYER_FILE = 'RockethDeployer.sol';
export const INTERFACES_FILE = 'DeploymentInterfaces.g.sol';
export const DEPLOYMENTS_FILE = 'Deployments.g.sol';

/**
 * Names the generated code declares itself, which a deployment's accessor therefore cannot use: a
 * deployment named after one of them gets a trailing `_` (see `toSolidityIdentifier`).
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
]);

/** The Solidity type an accessor returns. */
export type AccessorType =
	| {kind: 'contract'; sourceName: string; contractName: string}
	| {kind: 'interface'; interfaceName: string; abi: readonly unknown[]};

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
	return false;
}

/**
 * One accessor per deployment name found in any source. A name's type comes from the first source
 * that has it (the fixture first, then the environments in name order); a source where the same name
 * resolves to another type is reported in `warnings`, since the accessor cannot be typed for both.
 */
export function resolveAccessors(
	sources: readonly DeploymentSource[],
	contracts: readonly ForgeContract[],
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
	const identifiers = assignIdentifiers(names, RESERVED_ACCESSOR_NAMES);
	const warnings: string[] = [];
	const accessors: Accessor[] = [];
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
	return {accessors, warnings};
}

function describeType(type: AccessorType): string {
	return type.kind === 'contract' ? `${type.sourceName}:${type.contractName}` : 'contract with another ABI';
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

/** The source of `RockethDeployer.sol`, which does not depend on the deployments. */
export function deployerSource(): string {
	return `${HEADER('MIT')}
/// @notice The cheatcodes the generated code uses (a subset of forge-std's \`Vm\`, declared here so
///  the generated code needs nothing installed).
interface RockethVm {
	function envOr(string calldata name, string calldata defaultValue) external view returns (string memory value);
	function projectRoot() external view returns (string memory path);
	function readFile(string calldata path) external view returns (string memory data);
	function parseJsonAddress(string calldata json, string calldata key) external pure returns (address);
	function parseJsonBytes(string calldata json, string calldata key) external pure returns (bytes memory);
	function loadAllocs(string calldata pathToAllocsJson) external;
	function roll(uint256 newHeight) external;
	function warp(uint256 newTimestamp) external;
	function getCode(string calldata artifactPath) external view returns (bytes memory creationBytecode);
	function getDeployedCode(string calldata artifactPath) external view returns (bytes memory runtimeBytecode);
	function etch(address target, bytes calldata newRuntimeBytecode) external;
	function allowCheatcodes(address account) external;
	function toString(uint256 value) external pure returns (string memory stringifiedValue);
}

RockethVm constant ROCKETH_VM = RockethVm(address(uint160(uint256(keccak256("hevm cheat code")))));

// Where the \`RockethDeployer\` is placed: the bytes of "rocketh-deployer".
address constant ROCKETH_DEPLOYER_ADDRESS = ${DEPLOYER_ADDRESS};

// A deployment, from its record (deployments/<environment>/<Name>.json).
struct RockethDeployment {
	address payable addr;
	bytes bytecode;
	bytes args;
}

/// @notice Answers which deployments exist, by name, by reading their records. Placed at
///  \`ROCKETH_DEPLOYER_ADDRESS\` by \`getDeployer()\` (see ${DEPLOYMENTS_FILE}).
contract RockethDeployer {
	string internal _environment;
	string internal _folder;

	function init(string calldata environmentName, string calldata recordsFolder) external {
		_environment = environmentName;
		_folder = recordsFolder;
	}

	/// @notice the rocketh environment whose deployments are read ("fixture" for the fixture)
	function environment() external view returns (string memory) {
		return _environment;
	}

	/// @notice whether a deployment exists with that name
	function has(string memory name) public view returns (bool exists) {
		(exists, ) = _read(name);
	}

	/// @notice the deployment's address, or the zero address when there is none with that name
	function getAddress(string memory name) public view returns (address payable addr) {
		(bool exists, string memory json) = _read(name);
		if (exists) {
			addr = payable(ROCKETH_VM.parseJsonAddress(json, ".address"));
		}
	}

	/// @notice the deployment (address, creation code and ABI-encoded constructor arguments), with
	///  the zero address when there is none with that name
	function get(string memory name) public view returns (RockethDeployment memory deployment) {
		(bool exists, string memory json) = _read(name);
		if (exists) {
			deployment.addr = payable(ROCKETH_VM.parseJsonAddress(json, ".address"));
			deployment.bytecode = ROCKETH_VM.parseJsonBytes(json, ".bytecode");
			deployment.args = ROCKETH_VM.parseJsonBytes(json, ".argsData");
		}
	}

	function _read(string memory name) internal view returns (bool exists, string memory json) {
		try ROCKETH_VM.readFile(string.concat(_folder, "/", name, ".json")) returns (string memory content) {
			return (true, content);
		} catch {
			return (false, "");
		}
	}
}
`;
}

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
	/** The environments with records, for the chain id lookup. */
	environments: readonly DeploymentSource[];
	/** The folder of the environments' records, relative to the project root (`deployments`). */
	deploymentsFolder: string;
	fixture?: FixtureData;
};

/** The source of `Deployments.g.sol`. */
export function deploymentsSource(options: DeploymentsSourceOptions): string {
	const {outputFolder, accessors, environments, deploymentsFolder, fixture} = options;
	const imports: string[] = [
		`import {RockethDeployer, RockethDeployment, ROCKETH_VM, ROCKETH_DEPLOYER_ADDRESS} from "./${DEPLOYER_FILE}";`,
	];
	const typeAliases = new Map<string, string>();
	let aliasCounter = 0;
	for (const accessor of accessors) {
		const key =
			accessor.type.kind === 'contract'
				? `contract:${accessor.type.sourceName}:${accessor.type.contractName}`
				: `interface:${accessor.type.interfaceName}`;
		if (typeAliases.has(key)) {
			continue;
		}
		const alias = `__Rocketh_T${aliasCounter++}`;
		typeAliases.set(key, alias);
		if (accessor.type.kind === 'contract') {
			imports.push(
				`import {${accessor.type.contractName} as ${alias}} from ${solidityString(importPath(outputFolder, accessor.type.sourceName))};`,
			);
		} else {
			imports.push(`import {${accessor.type.interfaceName} as ${alias}} from "./${INTERFACES_FILE}";`);
		}
	}

	const accessorFunctions = accessors.map((accessor) => {
		const key =
			accessor.type.kind === 'contract'
				? `contract:${accessor.type.sourceName}:${accessor.type.contractName}`
				: `interface:${accessor.type.interfaceName}`;
		const alias = typeAliases.get(key)!;
		const typeDescription =
			accessor.type.kind === 'contract'
				? `${accessor.type.sourceName}:${accessor.type.contractName}`
				: `${accessor.type.interfaceName} (${INTERFACES_FILE})`;
		return `	/// @notice the deployment "${accessor.name}", as ${typeDescription}
	function ${accessor.identifier}(Deployer deployer) internal view returns (${alias}) {
		return ${alias}(__rocketh_require(deployer, ${solidityString(accessor.name)}));
	}`;
	});

	// environment name -> chain id, and chain id -> environment, from the records' `.chain` files
	const knownChains = environments.filter((e) => e.chainId !== undefined);
	const byChain = new Map<number, string[]>();
	for (const e of knownChains) {
		const list = byChain.get(e.chainId!) ?? [];
		list.push(e.name);
		byChain.set(e.chainId!, list);
	}
	const chainLookup = [...byChain.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([chainId, names]) =>
			names.length === 1
				? `	if (chainId == ${chainId}) return ${solidityString(names[0])};`
				: `	if (chainId == ${chainId}) revert(${solidityString(
						`rocketh: the environments ${names.join(', ')} all have deployments on chain ${chainId}; set ${ENVIRONMENT_VARIABLE} to the one to read`,
					)});`,
		)
		.join('\n');
	const chainCheck = knownChains
		.map(
			(e) =>
				`	if (keccak256(bytes(environmentName)) == keccak256(${solidityString(e.name)})) return (true, ${e.chainId});`,
		)
		.join('\n');

	const fixtureFunctions = fixture
		? `
// Brings the fixture (the state a run of the deploy scripts left on a fresh chain) into forge's
//  EVM, after checking the contracts it deployed are still the ones forge builds.
function __rocketh_loadFixture() {
${fixture.codeChecks.map((c) => `	__rocketh_checkCode(${solidityString(c.artifact)}, ${c.codeHash});`).join('\n')}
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
			${solidityString(` changed since it was generated. Run \`${REGENERATE_COMMAND}\``)}
		)
	);
}
`
		: '';

	const selection = fixture
		? `	if (bytes(environmentName).length == 0 && block.chainid == ${FIXTURE_CHAIN_ID}) {
		__rocketh_loadFixture();
		environmentName = "fixture";
		folder = ${solidityString(`${fixture.folder}/deployments`)};
	}`
		: `	// no fixture was generated (\`rocketh-forge solidity --no-fixture\`)`;

	return `${HEADER('UNLICENSED')}
${imports.join('\n')}

// The deployments rocketh made, by name. Get it with \`getDeployer()\`; then
//  \`deployer.Counter()\` returns the deployment named "Counter", typed.
type Deployer is address;

using RockethDeployments for Deployer global;

library RockethDeployments {
	/// @notice the rocketh environment whose deployments are read ("fixture" for the fixture)
	function environment(Deployer deployer) internal view returns (string memory) {
		return RockethDeployer(Deployer.unwrap(deployer)).environment();
	}

	/// @notice whether a deployment exists with that name
	function has(Deployer deployer, string memory name) internal view returns (bool) {
		return RockethDeployer(Deployer.unwrap(deployer)).has(name);
	}

	/// @notice the deployment's address, or the zero address when there is none with that name
	function getAddress(Deployer deployer, string memory name) internal view returns (address payable) {
		return RockethDeployer(Deployer.unwrap(deployer)).getAddress(name);
	}

	/// @notice the deployment (address, creation code and constructor arguments)
	function get(Deployer deployer, string memory name) internal view returns (RockethDeployment memory) {
		return RockethDeployer(Deployer.unwrap(deployer)).get(name);
	}
${accessorFunctions.length > 0 ? '\n' + accessorFunctions.join('\n\n') + '\n' : ''}
	function __rocketh_require(Deployer deployer, string memory name) private view returns (address payable addr) {
		addr = RockethDeployer(Deployer.unwrap(deployer)).getAddress(name);
		if (addr == address(0)) {
			revert(
				string.concat(
					"rocketh: no deployment named \\"",
					name,
					"\\" in environment \\"",
					RockethDeployer(Deployer.unwrap(deployer)).environment(),
					"\\""
				)
			);
		}
	}
}

// The deployments to read. On first use it picks them, from the environment variable
//  ${ENVIRONMENT_VARIABLE} (a rocketh environment's name) or, when it is not set, the fixture on chain
//  ${FIXTURE_CHAIN_ID} and otherwise the environment whose records were made on the current chain. For
//  the fixture it also loads its state. Call it in \`setUp()\`.
function getDeployer() returns (Deployer) {
	if (ROCKETH_DEPLOYER_ADDRESS.code.length > 0) {
		return Deployer.wrap(ROCKETH_DEPLOYER_ADDRESS);
	}
	string memory environmentName = ROCKETH_VM.envOr(${solidityString(ENVIRONMENT_VARIABLE)}, string(""));
	string memory folder;
${selection}
	if (bytes(folder).length == 0) {
		if (bytes(environmentName).length == 0) {
			environmentName = __rocketh_environmentForChain(block.chainid);
		} else {
			(bool known, uint256 chainId) = __rocketh_chainOf(environmentName);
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
	ROCKETH_VM.etch(
		ROCKETH_DEPLOYER_ADDRESS,
		ROCKETH_VM.getDeployedCode(${solidityString(`${outputFolder}/${DEPLOYER_FILE}:RockethDeployer`)})
	);
	ROCKETH_VM.allowCheatcodes(ROCKETH_DEPLOYER_ADDRESS);
	RockethDeployer(ROCKETH_DEPLOYER_ADDRESS).init(environmentName, string.concat(ROCKETH_VM.projectRoot(), "/", folder));
	return Deployer.wrap(ROCKETH_DEPLOYER_ADDRESS);
}

function __rocketh_environmentForChain(uint256 chainId) pure returns (string memory) {
${chainLookup ? chainLookup + '\n' : ''}	revert(
		string.concat(
			"rocketh: no environment has deployments on chain ",
			ROCKETH_VM.toString(chainId),
			"; set ${ENVIRONMENT_VARIABLE} to the environment to read"
		)
	);
}

function __rocketh_chainOf(string memory environmentName) pure returns (bool known, uint256 chainId) {
${chainCheck ? chainCheck + '\n' : ''}	environmentName;
	return (false, 0);
}
${fixtureFunctions}`;
}

/** The interface names, so a caller can tell users what to import. */
export function interfaceNames(accessors: readonly Accessor[]): string[] {
	return accessors.flatMap((a) => (a.type.kind === 'interface' ? [a.type.interfaceName] : []));
}
