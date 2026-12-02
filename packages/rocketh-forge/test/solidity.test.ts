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
		chainId: 31337,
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

		it('takes the first source that has the deployment, and warns when another disagrees', () => {
			const sepolia: DeploymentSource = {
				kind: 'environment',
				name: 'sepolia',
				chainId: 11155111,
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
				environments: [],
				deploymentsFolder: 'deployments',
			});
			expect(source).toContain('import {Greeter as __Rocketh_T0} from "../../src/Greeter.sol";');
			expect(source).toContain('import {IMyDiamond as __Rocketh_T1} from "./DeploymentInterfaces.g.sol";');
			expect(source).toContain('function Greeter(Deployer deployer) internal view returns (__Rocketh_T0) {');
			expect(source).toContain('function OtherGreeter(Deployer deployer) internal view returns (__Rocketh_T0) {');
			expect(source).toContain('return __Rocketh_T0(__rocketh_require(deployer, "OtherGreeter"));');
			expect(source).toContain('using RockethDeployments for Deployer global;');
			// no fixture: chain 31337 is looked up like any other chain
			expect(source).not.toContain('loadAllocs');
		});

		it('selects the deployments from ROCKETH_ENVIRONMENT, else the fixture on 31337, else by chain id', () => {
			const environments: DeploymentSource[] = [
				{kind: 'environment', name: 'mainnet', chainId: 1, folder: 'deployments/mainnet', deployments: {}},
				{kind: 'environment', name: 'sepolia', chainId: 11155111, folder: 'deployments/sepolia', deployments: {}},
				{
					kind: 'environment',
					name: 'sepolia-staging',
					chainId: 11155111,
					folder: 'deployments/sepolia-staging',
					deployments: {},
				},
			];
			const source = deploymentsSource({
				outputFolder: 'generated/solidity',
				accessors: [],
				environments,
				deploymentsFolder: 'deployments',
				fixture: {
					folder: 'generated/solidity/fixture',
					blockNumber: 12n,
					timestamp: 1700000000n,
					codeChecks: [{artifact: 'src/Greeter.sol:Greeter', codeHash: keccak256(greeter.artifact.bytecode)}],
				},
			});
			expect(source).toContain('ROCKETH_VM.envOr("ROCKETH_ENVIRONMENT", string(""))');
			expect(source).toContain('if (bytes(environmentName).length == 0 && block.chainid == 31337) {');
			expect(source).toContain('if (chainId == 1) return "mainnet";');
			expect(source).toContain(
				'if (chainId == 11155111) revert("rocketh: the environments sepolia, sepolia-staging all have deployments on chain 11155111; set ROCKETH_ENVIRONMENT to the one to read");',
			);
			expect(source).toContain('ROCKETH_VM.roll(12);');
			expect(source).toContain('ROCKETH_VM.warp(1700000000);');
			expect(source).toContain(
				`__rocketh_checkCode("src/Greeter.sol:Greeter", ${keccak256(greeter.artifact.bytecode)});`,
			);
			expect(source).toContain('"/generated/solidity/fixture/allocs.json"');
			expect(source).toContain('folder = string.concat("deployments/", environmentName);');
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

		it('places the RockethDeployer at the address spelling "rocketh-deployer"', () => {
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
			expect(deployments).toContain('if (chainId == 11155111) return "sepolia";');
			expect(deployments).toContain('ROCKETH_VM.roll(5);');
			expect(fs.existsSync(path.join(generated, 'RockethDeployer.sol'))).toBe(true);
			expect(fs.existsSync(path.join(generated, 'DeploymentInterfaces.g.sol'))).toBe(true);
			// the basic fixture's foundry.toml does not let forge read these folders: the user is told how
			expect(result.fsPermissionsHint).toContain(
				'fs_permissions = [{access = "read", path = "./generated/solidity"}, {access = "read", path = "./deployments"}]',
			);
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
