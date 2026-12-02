import {describe, it, expect, afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {keccak256} from 'viem';
import {
	abiToSolidityInterface,
	allocsFromAnvilDump,
	assignIdentifiers,
	deploymentsSource,
	fixtureCodeChecks,
	generateSolidity,
	readForgeArtifacts,
	readFoundryConfig,
	resolveAccessors,
	toSolidityIdentifier,
	DEPLOYER_ADDRESS,
	type DeploymentRecord,
	type DeploymentSource,
	type FixtureChain,
	type ForgeContract,
} from '../src/index.js';

/**
 * `rocketh-forge solidity` turns deployment records into Solidity a forge test or script reads
 * them through: `deployer.Counter()` returns the deployment named "Counter", typed. These tests run
 * the generator on records built from the `basic` forge fixture, with no forge and no chain; the
 * generated code is compiled and run by a real `forge test` in `forge-e2e.test.ts`.
 */
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const contracts = readForgeArtifacts(readFoundryConfig(path.join(fixtures, 'basic')));

function contract(sourceName: string, contractName: string): ForgeContract {
	const found = contracts.find((c) => c.sourceName === sourceName && c.contractName === contractName);
	if (!found) {
		throw new Error(`no ${sourceName}:${contractName} in the fixture`);
	}
	return found;
}

/** A record as `deploy` writes it from an artifact (ADR 0015's always-present fields). */
function recordOf(c: ForgeContract, address: `0x${string}`, extra: Partial<DeploymentRecord> = {}): DeploymentRecord {
	return {
		address,
		abi: c.artifact.abi,
		bytecode: c.artifact.bytecode,
		argsData: '0x',
		metadata: c.artifact.metadata,
		...extra,
	};
}

const greeter = contract('src/Greeter.sol', 'Greeter');
const counter = contract('src/Counter.sol', 'Counter');
const incrementLibrary = contract('src/Counter.sol', 'Increment');

/**
 * `c` as if it were declared in `sourceName` and compiled by solc `version`: what forge's build has
 * for a contract pinned to another compiler version than the rest of the project.
 */
function compiledBy(c: ForgeContract, version: string, sourceName: string, contractName: string): ForgeContract {
	const metadata = JSON.parse(c.artifact.metadata);
	metadata.compiler.version = version;
	metadata.settings.compilationTarget = {[sourceName]: contractName};
	return {
		...c,
		sourceName,
		contractName,
		artifact: {...c.artifact, sourceName, contractName, metadata: JSON.stringify(metadata)},
	};
}

const ownerFunction = {
	type: 'function',
	name: 'owner',
	inputs: [],
	outputs: [{name: '', type: 'address', internalType: 'address'}],
	stateMutability: 'view',
} as const;

const facetsFunction = {
	type: 'function',
	name: 'facets',
	inputs: [],
	outputs: [
		{
			name: 'facets_',
			type: 'tuple[]',
			internalType: 'struct IDiamondLoupe.Facet[]',
			components: [
				{name: 'facetAddress', type: 'address', internalType: 'address'},
				{name: 'functionSelectors', type: 'bytes4[]', internalType: 'bytes4[]'},
			],
		},
	],
	stateMutability: 'view',
} as const;

function fixtureSource(deployments: Record<string, DeploymentRecord>): DeploymentSource {
	return {
		kind: 'fixture',
		name: 'fixture',
		folder: 'generated/solidity/fixture/deployments',
		deployments,
	};
}

describe('@rocketh/forge - deployments in Solidity', () => {
	describe('the type each accessor returns', () => {
		it('is the contract the record was deployed from', () => {
			const {accessors} = resolveAccessors(
				[fixtureSource({Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001')})],
				contracts,
			);
			expect(accessors).toEqual([
				{
					name: 'Greeter',
					identifier: 'Greeter',
					type: {kind: 'contract', sourceName: 'src/Greeter.sol', contractName: 'Greeter'},
					sources: ['fixture'],
				},
			]);
		});

		it("is the implementation's contract for a proxy, at the proxy's address", () => {
			/**
			 * A proxy's `<name>` record carries the implementation's metadata and the MERGED ABI of the
			 * implementation and the proxy; its accessor is typed as the implementation, as in TypeScript.
			 */
			const {accessors} = resolveAccessors(
				[
					fixtureSource({
						Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000002', {
							abi: [...greeter.artifact.abi, ownerFunction],
							implementation: '0x0000000000000000000000000000000000000003',
						}),
					}),
				],
				contracts,
			);
			expect(accessors[0].type).toEqual({kind: 'contract', sourceName: 'src/Greeter.sol', contractName: 'Greeter'});
		});

		it('is an interface from the merged ABI for a diamond', () => {
			const abi = [...greeter.artifact.abi, facetsFunction];
			const {accessors} = resolveAccessors(
				[
					fixtureSource({
						MyDiamond: {
							address: '0x0000000000000000000000000000000000000004',
							abi,
							bytecode: '0x00',
							argsData: '0x',
							metadata: greeter.artifact.metadata,
							facets: [],
						},
					}),
				],
				contracts,
			);
			expect(accessors[0].type).toEqual({kind: 'interface', interfaceName: 'IMyDiamond', abi});
		});

		it('is an interface from the ABI for a contract outside the forge build, or a record whose ABI was merged', () => {
			const {accessors} = resolveAccessors(
				[
					fixtureSource({
						Greeter_Proxy: {
							address: '0x0000000000000000000000000000000000000005',
							abi: [ownerFunction],
							argsData: '0x',
							metadata: JSON.stringify({
								settings: {compilationTarget: {'solc_0.8/proxy/EIP173Proxy.sol': 'EIP173Proxy'}},
							}),
						},
						Routed: recordOf(greeter, '0x0000000000000000000000000000000000000006', {
							abi: [...greeter.artifact.abi, ownerFunction],
						}),
					}),
				],
				contracts,
			);
			expect(
				accessors.map((a) => [a.name, a.type.kind, a.type.kind === 'interface' ? a.type.interfaceName : '']),
			).toEqual([
				['Greeter_Proxy', 'interface', 'IGreeter_Proxy'],
				['Routed', 'interface', 'IRouted'],
			]);
		});

		it('is an address for a library, which Solidity cannot use as a type', () => {
			/**
			 * A deployed library (deployed to be linked into contracts) has no contract type a variable
			 * can hold: its accessor returns its address.
			 */
			const {accessors} = resolveAccessors(
				[fixtureSource({Increment: recordOf(incrementLibrary, '0x0000000000000000000000000000000000000001')})],
				contracts,
			);
			expect(accessors[0].type).toEqual({kind: 'address'});
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors,
				deploymentsFolder: 'deployments',
			});
			expect(source).toContain('function Increment(Deployer deployer) internal view returns (address) {');
			expect(source).toContain('return __rocketh_require(deployer, "Increment");');
			expect(source).not.toContain('import {Increment');
		});

		it('is an address for a library outside the forge build, recognised by its code', () => {
			const {accessors} = resolveAccessors(
				[
					fixtureSource({
						ExternalLibrary: {
							address: '0x0000000000000000000000000000000000000001',
							abi: incrementLibrary.artifact.abi,
							deployedBytecode: incrementLibrary.artifact.deployedBytecode,
							argsData: '0x',
						},
					}),
				],
				contracts,
			);
			expect(accessors[0].type).toEqual({kind: 'address'});
		});

		it('is an interface for a contract whose compiler version cannot share a compilation unit with the rest', () => {
			/**
			 * `Deployments.g.sol` imports the source of every contract it returns, in one compilation unit
			 * (with `pragma solidity ^0.8.13`). A contract compiled by another solc version than the
			 * others, or by one older than 0.8.13, cannot be imported there: its accessor returns an
			 * interface generated from its ABI instead, and the user is told.
			 */
			const pinnedOld = compiledBy(greeter, '0.8.10+commit.fc410830', 'src/PinnedOld.sol', 'PinnedOld');
			const pinnedOther = compiledBy(counter, '0.8.20+commit.a1b79de6', 'src/PinnedOther.sol', 'PinnedOther');
			const withPinned = [...contracts, pinnedOld, pinnedOther];
			const {accessors, warnings} = resolveAccessors(
				[
					fixtureSource({
						Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001'),
						Counter: recordOf(counter, '0x0000000000000000000000000000000000000002'),
						PinnedOld: recordOf(pinnedOld, '0x0000000000000000000000000000000000000003'),
						PinnedOther: recordOf(pinnedOther, '0x0000000000000000000000000000000000000004'),
					}),
				],
				withPinned,
			);
			expect(accessors.map((a) => [a.name, a.type.kind])).toEqual([
				['Counter', 'contract'],
				['Greeter', 'contract'],
				['PinnedOld', 'interface'],
				['PinnedOther', 'interface'],
			]);
			expect(accessors[2].type).toEqual({kind: 'interface', interfaceName: 'IPinnedOld', abi: greeter.artifact.abi});
			expect(warnings).toEqual([
				'deployment "PinnedOld" is a src/PinnedOld.sol:PinnedOld compiled by solc 0.8.10, which cannot share a compilation unit with the other deployments (solc 0.8.28); its accessor returns the interface IPinnedOld, generated from its ABI',
				'deployment "PinnedOther" is a src/PinnedOther.sol:PinnedOther compiled by solc 0.8.20, which cannot share a compilation unit with the other deployments (solc 0.8.28); its accessor returns the interface IPinnedOther, generated from its ABI',
			]);
		});

		it('keeps the contract type when every deployed contract was compiled by the same version, at least 0.8.13', () => {
			const newer = compiledBy(greeter, '0.8.30+commit.73712a01', 'src/Newer.sol', 'Newer');
			const {accessors, warnings} = resolveAccessors(
				[fixtureSource({Newer: recordOf(newer, '0x0000000000000000000000000000000000000001')})],
				[...contracts, newer],
			);
			expect(accessors[0].type).toMatchObject({kind: 'contract', contractName: 'Newer'});
			expect(warnings).toEqual([]);
			const old = compiledBy(greeter, '0.8.12+commit.f00d7308', 'src/Old.sol', 'Old');
			const onlyOld = resolveAccessors(
				[fixtureSource({Old: recordOf(old, '0x0000000000000000000000000000000000000001')})],
				[...contracts, old],
			);
			// alone, but older than the generated code's floor
			expect(onlyOld.accessors[0].type.kind).toBe('interface');
		});

		it("uses the solc version foundry.toml pins, or --solc, instead of the majority's", () => {
			/**
			 * The majority rule guesses. When the project says which solc builds its contracts (\`solc\` or
			 * \`solc_version\` in foundry.toml's active profile, or \`rocketh-forge solidity --solc\`), the
			 * contracts compiled by that version are the ones returned as contracts; the others keep
			 * the interface fallback.
			 */
			const pinnedOther = compiledBy(counter, '0.8.20+commit.a1b79de6', 'src/PinnedOther.sol', 'PinnedOther');
			const sources = [
				fixtureSource({
					Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001'),
					Counter: recordOf(counter, '0x0000000000000000000000000000000000000002'),
					PinnedOther: recordOf(pinnedOther, '0x0000000000000000000000000000000000000004'),
				}),
			];
			const {accessors, warnings} = resolveAccessors(sources, [...contracts, pinnedOther], {
				solc: {version: '0.8.20', origin: "foundry.toml's solc"},
			});
			expect(accessors.map((a) => [a.name, a.type.kind])).toEqual([
				['Counter', 'interface'],
				['Greeter', 'interface'],
				['PinnedOther', 'contract'],
			]);
			expect(warnings[0]).toBe(
				'deployment "Counter" is a src/Counter.sol:Counter compiled by solc 0.8.28, which cannot share a compilation unit with Deployments.g.sol, compiled by solc 0.8.20 (foundry.toml\'s solc); its accessor returns the interface ICounter, generated from its ABI',
			);

			// a version too old for the generated code: every contract is an interface, and the user is told
			const tooOld = resolveAccessors(sources, [...contracts, pinnedOther], {
				solc: {version: '0.8.10', origin: '--solc'},
			});
			expect(tooOld.accessors.every((a) => a.type.kind === 'interface')).toBe(true);
			expect(tooOld.warnings[0]).toBe(
				'solc 0.8.10 (--solc) is older than 0.8.13, which the generated code needs: Deployments.g.sol cannot compile with it',
			);
		});

		it('takes the first source that has the deployment, and warns when another disagrees', () => {
			const sepolia: DeploymentSource = {
				kind: 'environment',
				name: 'sepolia',
				folder: 'deployments/sepolia',
				deployments: {
					Greeter: recordOf(counter, '0x0000000000000000000000000000000000000007'),
					OnlyOnSepolia: recordOf(greeter, '0x0000000000000000000000000000000000000008'),
				},
			};
			const {accessors, warnings} = resolveAccessors(
				[fixtureSource({Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001')}), sepolia],
				contracts,
			);
			expect(accessors.map((a) => [a.name, a.sources])).toEqual([
				['Greeter', ['fixture', 'sepolia']],
				['OnlyOnSepolia', ['sepolia']],
			]);
			expect(accessors[0].type).toMatchObject({contractName: 'Greeter'});
			expect(warnings).toEqual([
				'deployment "Greeter" is a src/Greeter.sol:Greeter in fixture but a src/Counter.sol:Counter in sepolia; its accessor returns the first',
			]);
		});
	});

	describe('deployment names as Solidity identifiers', () => {
		it('maps a name that is not an identifier predictably', () => {
			expect(toSolidityIdentifier('Counter')).toBe('Counter');
			expect(toSolidityIdentifier('My-Token.v2')).toBe('My_Token_v2');
			expect(toSolidityIdentifier('1inch')).toBe('_1inch');
			expect(toSolidityIdentifier('address')).toBe('address_');
			expect(toSolidityIdentifier('uint256')).toBe('uint256_');
			// names the generated code declares itself
			const {accessors} = resolveAccessors(
				[
					fixtureSource({
						has: recordOf(greeter, '0x0000000000000000000000000000000000000001'),
						Deployer: recordOf(greeter, '0x0000000000000000000000000000000000000002'),
					}),
				],
				contracts,
			);
			expect(accessors.map((a) => [a.name, a.identifier])).toEqual([
				['Deployer', 'Deployer_'],
				['has', 'has_'],
			]);
		});

		it("reserves the names typed deploy calls would take, forge-deploy's among them", () => {
			/**
			 * The accessors live on `Deployer` next to whatever is added to it later. The names typed
			 * deploy calls would use (forge-deploy's members, and its `deploy_<Contract>` functions) are
			 * reserved now, so adding them never renames an accessor a test already uses.
			 */
			const names = [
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
				'deploy_Counter',
				'deployCounter',
			];
			const {accessors} = resolveAccessors(
				[
					fixtureSource(
						Object.fromEntries(
							names.map((name) => [name, recordOf(greeter, '0x0000000000000000000000000000000000000001')]),
						),
					),
				],
				contracts,
			);
			expect(Object.fromEntries(accessors.map((a) => [a.name, a.identifier]))).toEqual({
				save: 'save_',
				deploy: 'deploy_',
				newDeployments: 'newDeployments_',
				ignoreDeployment: 'ignoreDeployment_',
				isTagEnabled: 'isTagEnabled_',
				activatePrank: 'activatePrank_',
				deactivatePrank: 'deactivatePrank_',
				prankStatus: 'prankStatus_',
				setAutoBroadcast: 'setAutoBroadcast_',
				autoBroadcasting: 'autoBroadcasting_',
				// the `deploy_` prefix: a leading `_`, as for a name starting with a digit
				deploy_Counter: '_deploy_Counter',
				deployCounter: 'deployCounter',
			});
		});

		it('refuses two names mapping to the same identifier, naming both', () => {
			expect(() => assignIdentifiers(['My-Token', 'My_Token'])).toThrow(
				'the deployments "My-Token" and "My_Token" both map to the Solidity identifier "My_Token"; rename one of them',
			);
		});
	});

	describe('the generated Solidity', () => {
		it('imports each contract type under an alias, so an accessor can share its name', () => {
			const {accessors} = resolveAccessors(
				[
					fixtureSource({
						Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001'),
						OtherGreeter: recordOf(greeter, '0x0000000000000000000000000000000000000002'),
						MyDiamond: {address: '0x0000000000000000000000000000000000000003', abi: [facetsFunction], facets: []},
					}),
				],
				contracts,
			);
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors,
				deploymentsFolder: 'deployments',
			});
			expect(source).toContain('import {Greeter as __Rocketh_T0} from "../../src/Greeter.sol";');
			expect(source).toContain('import {IMyDiamond as __Rocketh_T1} from "./DeploymentInterfaces.g.sol";');
			expect(source).toContain('function Greeter(Deployer deployer) internal view returns (__Rocketh_T0) {');
			expect(source).toContain('function OtherGreeter(Deployer deployer) internal view returns (__Rocketh_T0) {');
			expect(source).toContain('return __Rocketh_T0(__rocketh_require(deployer, "OtherGreeter"));');
			expect(source).toContain('using RockethDeployments for Deployer global;');
			// no fixture: chain 31337 is looked up like any other chain
			expect(source).not.toContain('ROCKETH_VM.loadAllocs(');
		});

		it('selects the deployments from ROCKETH_ENVIRONMENT, else the fixture on 31337, else by chain id', () => {
			/**
			 * The chain of each environment is read at test time from \`deployments/<environment>/.chain\`
			 * (or the older \`.chainId\`), and the environments are listed at test time too, so an
			 * environment deployed after the generation is selected without regenerating.
			 */
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors: [],
				deploymentsFolder: 'deployments',
				fixture: {
					folder: 'generated/solidity/fixture',
					blockNumber: 12n,
					timestamp: 1700000000n,
					codeChecks: [{artifact: 'src/Greeter.sol:Greeter', codeHash: keccak256(greeter.artifact.bytecode)}],
				},
			});
			expect(source).toContain('ROCKETH_VM.envOr("ROCKETH_ENVIRONMENT", string(""))');
			expect(source).toContain('(bytes(environmentName).length == 0 && block.chainid == 31337)');
			expect(source).toContain('string memory deployments = string.concat(ROCKETH_VM.projectRoot(), "/deployments");');
			expect(source).toContain('RockethVm.DirEntry[] memory entries = ROCKETH_VM.readDir(deployments);');
			expect(source).toContain('string memory chainFile = string.concat(folder, "/.chain");');
			expect(source).toContain('string memory chainIdFile = string.concat(folder, "/.chainId");');
			expect(source).toContain('"; set ROCKETH_ENVIRONMENT to the one to read"');
			expect(source).not.toMatch(/if \(chainId == \d+\)/);
			expect(source).toContain('ROCKETH_VM.roll(12);');
			expect(source).toContain('ROCKETH_VM.warp(1700000000);');
			expect(source).toContain(
				`__rocketh_checkCode("src/Greeter.sol:Greeter", ${keccak256(greeter.artifact.bytecode)});`,
			);
			expect(source).toContain('"/generated/solidity/fixture/allocs.json"');
			expect(source).toContain('folder = string.concat("deployments/", environmentName);');
		});

		it('looks only at the environments -e named, when it was given', () => {
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors: [],
				deploymentsFolder: 'deployments',
				environmentNames: ['mainnet', 'sepolia'],
			});
			expect(source).toContain('names = new string[](2);\n\tnames[0] = "mainnet";\n\tnames[1] = "sepolia";');
			expect(source).not.toContain('ROCKETH_VM.readDir(');
		});

		it('declares an interface for an ABI, with its structs, events and errors', () => {
			const source = abiToSolidityInterface('IExample', [
				facetsFunction,
				{
					type: 'function',
					name: 'deposit',
					inputs: [
						{name: 'to', type: 'address'},
						{name: 'data', type: 'bytes'},
					],
					outputs: [],
					stateMutability: 'payable',
				},
				{
					type: 'event',
					name: 'Transfer',
					inputs: [
						{name: 'from', type: 'address', indexed: true},
						{name: 'to', type: 'address', indexed: true},
						{name: 'value', type: 'uint256', indexed: false},
					],
					anonymous: false,
				},
				{type: 'error', name: 'NotOwner', inputs: [{name: 'account', type: 'address'}]},
				// a merge of facets can list an entry twice
				facetsFunction,
				{type: 'constructor', inputs: [], stateMutability: 'nonpayable'},
			]);
			expect(source).toBe(`interface IExample {
	struct Facet {
		address facetAddress;
		bytes4[] functionSelectors;
	}

	function facets() external view returns (Facet[] memory facets_);
	function deposit(address to, bytes calldata data) external payable;
	event Transfer(address indexed from, address indexed to, uint256 value);
	error NotOwner(address account);
}`);
		});

		it('never renames an ABI item, since that would change its selector: one Solidity cannot declare is left out, with a warning', () => {
			/**
			 * A function named `require` or `global` is legal in an interface (it shadows a builtin, or is
			 * a contextual keyword) and is declared as is. One named after a reserved keyword (an ABI from
			 * another compiler, or an old solc that did not reserve it) cannot be declared under its own
			 * name, and any other name calls another selector: it is left out of the interface.
			 */
			const abi = [
				{type: 'function', name: 'require', inputs: [{name: 'ok', type: 'bool'}], outputs: [], stateMutability: 'view'},
				{type: 'function', name: 'global', inputs: [], outputs: [], stateMutability: 'nonpayable'},
				{type: 'function', name: 'override', inputs: [], outputs: [], stateMutability: 'nonpayable'},
				{type: 'event', name: 'unchecked', inputs: [], anonymous: false},
				{type: 'error', name: 'this', inputs: []},
			];
			expect(abiToSolidityInterface('IOdd', abi)).toBe(`interface IOdd {
	function require(bool ok) external view;
	function global() external;
}`);
			const {warnings} = resolveAccessors(
				[fixtureSource({Odd: {address: '0x0000000000000000000000000000000000000001', abi}})],
				contracts,
			);
			const leftOut = (item: string) =>
				`deployment "Odd": its ABI's ${item} is left out of IOdd: Solidity cannot declare it under that name; it is not renamed, since under another name it would have another selector`;
			expect(warnings).toEqual([leftOut('function override()'), leftOut('event unchecked()'), leftOut('error this()')]);
		});

		it('leaves out, with a warning, an event or error sharing a name solc refuses to share, and never renames it', () => {
			/**
			 * A diamond's merged ABI can have a function and an event (or an error) of the same name,
			 * from different facets. Solidity has one namespace for them in a contract, so the interface
			 * would not compile; renaming either would change its selector (or topic). The function is
			 * kept (it is what a test calls), and the event or error left out. Likewise an error
			 * sharing an event's name, an error overloaded (Solidity cannot overload errors), and a
			 * function named after the interface itself. A struct, whose name is not part of any
			 * selector, is renamed instead.
			 */
			const facetStruct = {
				name: 'facet',
				type: 'tuple',
				internalType: 'struct IDiamondLoupe.Transfer',
				components: [{name: 'facetAddress', type: 'address'}],
			};
			const abi = [
				{type: 'function', name: 'Transfer', inputs: [facetStruct], outputs: [], stateMutability: 'nonpayable'},
				{type: 'event', name: 'Transfer', inputs: [{name: 'to', type: 'address', indexed: true}], anonymous: false},
				{type: 'error', name: 'Transfer', inputs: []},
				{type: 'event', name: 'Paused', inputs: [], anonymous: false},
				{type: 'error', name: 'Paused', inputs: []},
				{type: 'error', name: 'Bad', inputs: [{name: 'value', type: 'uint256'}]},
				{type: 'error', name: 'Bad', inputs: [{name: 'who', type: 'address'}]},
				{type: 'event', name: 'Moved', inputs: [{name: 'value', type: 'uint256', indexed: false}], anonymous: false},
				{type: 'event', name: 'Moved', inputs: [{name: 'who', type: 'address', indexed: false}], anonymous: false},
				{type: 'function', name: 'IClash', inputs: [], outputs: [], stateMutability: 'nonpayable'},
			];
			expect(abiToSolidityInterface('IClash', abi)).toBe(`interface IClash {
	struct Transfer_ {
		address facetAddress;
	}

	function Transfer(Transfer_ calldata facet) external;
	event Paused();
	error Bad(uint256 value);
	event Moved(uint256 value);
	event Moved(address who);
}`);
			const {warnings} = resolveAccessors(
				[fixtureSource({Clash: {address: '0x0000000000000000000000000000000000000001', abi, facets: []}})],
				contracts,
			);
			const leftOut = (item: string, reason: string) =>
				`deployment "Clash": its ABI's ${item} is left out of IClash: ${reason}; it is not renamed, since under another name it would have another selector`;
			expect(warnings).toEqual([
				leftOut('event Transfer(address)', 'a function of the same ABI has its name, which Solidity does not allow'),
				leftOut('error Transfer()', 'a function of the same ABI has its name, which Solidity does not allow'),
				leftOut('error Paused()', 'an event of the same ABI has its name, which Solidity does not allow'),
				leftOut(
					'error Bad(address)',
					'another error of the same ABI has its name, and Solidity cannot overload an error',
				),
				leftOut('function IClash()', 'it has the name of the interface, which Solidity does not allow for a function'),
			]);
		});

		it('reads a record only after checking it exists, so a missing fs_permissions entry is reported as such', () => {
			/**
			 * `vm.exists` and `vm.readFile` revert with forge's own message when `foundry.toml` does not
			 * let the test read the folder; that error is let through rather than turned into "no
			 * deployment named X".
			 */
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors: [],
				deploymentsFolder: 'deployments',
			});
			expect(source).toContain('if (!ROCKETH_VM.exists(path)) {');
			expect(source).not.toContain('try ROCKETH_VM.readFile');
		});

		it('reads with cheatcodes only, so vm.prank and vm.expectRevert apply to the call made on what an accessor returns', () => {
			/**
			 * `vm.prank(alice); deployer.Counter().inc();` must send `inc` from alice. A call from the
			 * accessor to a contract would be the "next call" the prank applies to; a cheatcode call is
			 * not. So the generated code declares no contract and makes no external call other than to
			 * the cheatcode address, and `getDeployer()` records its pick as code (\`vm.etch\`), not
			 * with a transaction, so a forge script under broadcast sends nothing for it either.
			 */
			const {accessors} = resolveAccessors(
				[fixtureSource({Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001')})],
				contracts,
			);
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors,
				deploymentsFolder: 'deployments',
			});
			expect(source).not.toMatch(/^contract /m);
			expect(source).not.toContain('allowCheatcodes');
			expect(source).not.toContain('.init(');
			expect(source).toContain('bytes memory selection = Deployer.unwrap(deployer).code;');
			expect(source).toContain('ROCKETH_VM.etch(ROCKETH_DEPLOYER_ADDRESS, abi.encode(environmentName, folder));');
			expect(source).toContain('struct RockethDeployment {');
		});

		it('selects the fixture when ROCKETH_ENVIRONMENT names it, refuses it under a broadcast, and skips the code check under coverage', () => {
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors: [],
				deploymentsFolder: 'deployments',
				fixture: {
					folder: 'generated/solidity/fixture',
					blockNumber: 1n,
					timestamp: 1n,
					codeChecks: [{artifact: 'src/Greeter.sol:Greeter', codeHash: keccak256(greeter.artifact.bytecode)}],
				},
			});
			expect(source).toContain('keccak256(bytes(environmentName)) == keccak256("fixture")');
			expect(source).toContain('__rocketh_isContext(ROCKETH_CONTEXT_SCRIPT_BROADCAST)');
			expect(source).toContain('if (!__rocketh_isContext(ROCKETH_CONTEXT_COVERAGE)) {');
			expect(source).toContain(
				'Run `forge build --skip test --skip script && rocketh-forge artifacts && rocketh-forge solidity`',
			);
		});

		it('wraps the address spelling "rocketh-deployer" in a Deployer', () => {
			expect(DEPLOYER_ADDRESS).toBe('0x726F636b6574682d6465706C6F79657200000000');
		});
	});

	describe('the fixture', () => {
		it('checks at setUp() the code of every contract it deployed from the build, except one to link', () => {
			const checks = fixtureCodeChecks(
				fixtureSource({
					Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001'),
					Greeter2: recordOf(greeter, '0x0000000000000000000000000000000000000002'),
					Counter: recordOf(counter, '0x0000000000000000000000000000000000000003'),
				}),
				contracts,
			);
			expect(checks).toEqual([{artifact: 'src/Greeter.sol:Greeter', codeHash: keccak256(greeter.artifact.bytecode)}]);
		});

		it('refuses a fixture deployed from typed artifacts older than the build', () => {
			expect(() =>
				fixtureCodeChecks(
					fixtureSource({
						Greeter: recordOf(greeter, '0x0000000000000000000000000000000000000001', {bytecode: '0x6000'}),
					}),
					contracts,
				),
			).toThrow(/Run `rocketh-forge artifacts` before `rocketh-forge solidity`/);
		});

		it("converts anvil's state dump to the alloc map vm.loadAllocs reads", () => {
			const dump = {
				block: {number: '0x3', timestamp: '0x65'},
				accounts: {
					'0xF39Fd6e51aad88F6F4ce6aB8827279cffFb92266': {nonce: 2, balance: '0x10', code: '0x', storage: {}},
					'0x5fbdb2315678afecb367f032d93f642f64180aa3': {
						nonce: 1,
						balance: '0x0',
						code: '0x6080',
						storage: {'0x0': '0x2a'},
					},
				},
			};
			const hex = `0x${gzipSync(Buffer.from(JSON.stringify(dump))).toString('hex')}`;
			expect(allocsFromAnvilDump(hex).allocs).toEqual({
				'0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266': {balance: '0x10', nonce: '0x2', code: '0x', storage: {}},
				'0x5fbdb2315678afecb367f032d93f642f64180aa3': {
					balance: '0x0',
					nonce: '0x1',
					code: '0x6080',
					storage: {
						'0x0000000000000000000000000000000000000000000000000000000000000000':
							'0x000000000000000000000000000000000000000000000000000000000000002a',
					},
				},
			});
		});
	});

	describe('generateSolidity, with the fixture chain swapped out', () => {
		let tmp: string | undefined;
		afterEach(() => {
			if (tmp) {
				fs.rmSync(tmp, {recursive: true, force: true});
				tmp = undefined;
			}
		});

		it('runs the deploy scripts on the chain it is given and writes the fixture and the accessors', async () => {
			/**
			 * The fixture source is a seam: anvil today, the in-process chain of spec `in-process-chain`
			 * later. Anything providing a `FixtureChain` makes the fixture.
			 */
			tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-solidity-'));
			fs.cpSync(path.join(fixtures, 'basic'), tmp, {recursive: true});
			fs.mkdirSync(path.join(tmp, 'deployments', 'sepolia'), {recursive: true});
			fs.writeFileSync(path.join(tmp, 'deployments', 'sepolia', '.chain'), JSON.stringify({chainId: '11155111'}));
			fs.writeFileSync(
				path.join(tmp, 'deployments', 'sepolia', 'Greeter.json'),
				JSON.stringify(recordOf(greeter, '0x0000000000000000000000000000000000000009')),
			);
			// left by an earlier generation, for a deployment the scripts no longer make
			fs.mkdirSync(path.join(tmp, 'generated', 'solidity', 'fixture', 'deployments'), {recursive: true});
			fs.writeFileSync(path.join(tmp, 'generated', 'solidity', 'fixture', 'deployments', 'Removed.json'), '{}');

			const events: string[] = [];
			const chain: FixtureChain = {
				provider: {request: async () => '0x7a69'} as unknown as FixtureChain['provider'],
				async dumpState() {
					events.push('dump');
					return {
						allocs: {
							'0x0000000000000000000000000000000000000001': {balance: '0x0', nonce: '0x1', code: '0x00', storage: {}},
						},
						blockNumber: 5n,
						timestamp: 1234n,
					};
				},
				async close() {
					events.push('close');
				},
			};
			const result = await generateSolidity({
				root: tmp,
				fixtureChain: async ({chainId}) => {
					events.push(`start ${chainId}`);
					return chain;
				},
				runDeployScripts: async (provider) => {
					events.push(`run on ${provider === chain.provider ? 'the fixture chain' : 'something else'}`);
					return {Greeter: recordOf(greeter, '0x00000000000000000000000000000000000000aa')};
				},
			});

			expect(events).toEqual(['start 31337', 'run on the fixture chain', 'dump', 'close']);
			expect(result.accessors.map((a) => [a.name, a.sources])).toEqual([['Greeter', ['fixture', 'sepolia']]]);
			const generated = path.join(tmp, 'generated', 'solidity');
			expect(fs.readdirSync(path.join(generated, 'fixture', 'deployments'))).toEqual(['Greeter.json']);
			expect(JSON.parse(fs.readFileSync(path.join(generated, 'fixture', 'allocs.json'), 'utf8'))).toEqual({
				'0x0000000000000000000000000000000000000001': {balance: '0x0', nonce: '0x1', code: '0x00', storage: {}},
			});
			const deployments = fs.readFileSync(path.join(generated, 'Deployments.g.sol'), 'utf8');
			expect(deployments).toContain('ROCKETH_VM.roll(5);');
			expect(fs.readdirSync(generated).sort()).toEqual(['DeploymentInterfaces.g.sol', 'Deployments.g.sol', 'fixture']);
			expect(fs.existsSync(path.join(generated, 'DeploymentInterfaces.g.sol'))).toBe(true);
			// the basic fixture's foundry.toml does not let forge read these folders: the user is told how
			expect(result.fsPermissionsHint).toContain(
				'fs_permissions = [{access = "read", path = "./generated/solidity"}, {access = "read", path = "./deployments"}]',
			);
		});

		it('warns that an environment named "fixture" cannot be selected by name, since that name selects the fixture', async () => {
			tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-solidity-'));
			fs.cpSync(path.join(fixtures, 'basic'), tmp, {recursive: true});
			fs.mkdirSync(path.join(tmp, 'deployments', 'fixture'), {recursive: true});
			fs.writeFileSync(
				path.join(tmp, 'deployments', 'fixture', 'Greeter.json'),
				JSON.stringify(recordOf(greeter, '0x0000000000000000000000000000000000000009')),
			);
			const result = await generateSolidity({
				root: tmp,
				fixtureChain: async () => ({
					provider: {} as FixtureChain['provider'],
					dumpState: async () => ({allocs: {}, blockNumber: 0n, timestamp: 0n}),
					close: async () => {},
				}),
				runDeployScripts: async () => ({}),
			});
			expect(result.warnings).toContain(
				'an environment is named "fixture" (deployments/fixture/), which ROCKETH_ENVIRONMENT=fixture cannot select: that name selects the fixture',
			);
		});

		it('reads the solc version foundry.toml pins, which --solc overrides', async () => {
			tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-solidity-'));
			fs.cpSync(path.join(fixtures, 'basic'), tmp, {recursive: true});
			fs.appendFileSync(path.join(tmp, 'foundry.toml'), 'solc = "0.8.20"\n');
			const generate = (solc?: string) =>
				generateSolidity({
					root: tmp,
					solc,
					fixtureChain: async () => ({
						provider: {} as FixtureChain['provider'],
						dumpState: async () => ({allocs: {}, blockNumber: 0n, timestamp: 0n}),
						close: async () => {},
					}),
					runDeployScripts: async () => ({Greeter: recordOf(greeter, '0x00000000000000000000000000000000000000aa')}),
				});
			const pinned = await generate();
			expect(pinned.accessors[0].type.kind).toBe('interface');
			expect(pinned.warnings[0]).toContain(
				"cannot share a compilation unit with Deployments.g.sol, compiled by solc 0.8.20 (foundry.toml's solc, profile default)",
			);
			const overridden = await generate('0.8.28');
			expect(overridden.accessors[0].type.kind).toBe('contract');
			expect(overridden.warnings).toEqual([]);
			await expect(generate('latest')).rejects.toThrow('--solc takes a solc version (0.8.28, say), not "latest"');
		});

		it('stops the chain when the deploy scripts fail', async () => {
			tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-solidity-'));
			fs.cpSync(path.join(fixtures, 'basic'), tmp, {recursive: true});
			let closed = false;
			await expect(
				generateSolidity({
					root: tmp,
					fixtureChain: async () => ({
						provider: {} as FixtureChain['provider'],
						dumpState: async () => ({allocs: {}, blockNumber: 0n, timestamp: 0n}),
						close: async () => {
							closed = true;
						},
					}),
					runDeployScripts: async () => {
						throw new Error('a deploy script failed');
					},
				}),
			).rejects.toThrow('a deploy script failed');
			expect(closed).toBe(true);
		});
	});
});
