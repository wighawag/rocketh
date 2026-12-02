import {resolveTransactionFees, toJSONCompatibleLinkedData, type TransactionFees} from '@rocketh/core';
import {Abi} from 'abitype';
import type {EIP1193Account, EIP1193TransactionData} from 'eip-1193';
import {logs} from 'named-logs';
import type {
	Artifact,
	Create2DeterministicDeploymentInfo,
	DeploymentConstruction,
	Deployment,
	Environment,
	PartialDeployment,
	LinkedDataProvided,
	Libraries,
} from '@rocketh/core/types';
import {
	Address,
	Chain,
	type ContractConstructorArgs,
	encodeDeployData,
	encodeFunctionData,
	encodePacked,
	getAddress,
	getCreate2Address,
	keccak256,
	parseAbi,
	parseTransaction,
	zeroHash,
} from 'viem';

export type {Abi, Chain};

const logger = logs('@rocketh/deploy');

export type DeployResult<TAbi extends Abi> = Deployment<TAbi> & {newlyDeployed: boolean};

export type DeployFunction = <TAbi extends Abi, TChain extends Chain = Chain>(
	name: string,
	args: DeploymentConstruction<TAbi>,
	options?: DeployOptions,
) => Promise<DeployResult<TAbi>>;

/**
 * How a deployment is made deterministic: `true` (create2, zero salt), a salt (create2, the salt
 * LEFT-padded to 32 bytes), or an explicit `{type, salt}` where an absent salt is the zero salt.
 * `deploy` also accepts `false`, meaning "not deterministic".
 */
export type DeterministicOption =
	| true
	| `0x${string}`
	| {
			type: 'create2' | 'create3';
			salt?: `0x${string}`;
	  };

export type DeployOptions = {
	linkedData?: LinkedDataProvided;
	deterministic?: false | DeterministicOption;
	libraries?: {[name: string]: Address};
} & (
	| {
			skipIfAlreadyDeployed?: boolean;
	  }
	| {
			alwaysOverride?: boolean;
	  }
	| {
			strictBytecodeMatch?: boolean;
	  }
);

function linkRawLibrary(bytecode: string, libraryName: string, libraryAddress: string): string {
	const address = libraryAddress.replace('0x', '');
	let encodedLibraryName;
	if (libraryName.startsWith('$') && libraryName.endsWith('$')) {
		encodedLibraryName = libraryName.slice(1, libraryName.length - 1);
	} else {
		encodedLibraryName = keccak256(encodePacked(['string'], [libraryName])).slice(2, 36);
	}
	const pattern = new RegExp(`_+\\$${encodedLibraryName}\\$_+`, 'g');
	if (!pattern.exec(bytecode)) {
		throw new Error(`Can't link '${libraryName}' (${encodedLibraryName}) in \n----\n ${bytecode}\n----\n`);
	}
	return bytecode.replace(pattern, address);
}

function linkRawLibraries(bytecode: string, libraries: {[libraryName: string]: Address}): string {
	for (const libName of Object.keys(libraries)) {
		const libAddress = libraries[libName];
		bytecode = linkRawLibrary(bytecode, libName, libAddress);
	}
	return bytecode;
}

function linkLibraries(
	artifact: {
		bytecode: string;
		linkReferences?: {
			[libraryFileName: string]: {
				[libraryName: string]: Array<{length: number; start: number}>;
			};
		};
	},
	libraries?: {[libraryName: string]: Address},
) {
	let bytecode = artifact.bytecode;

	if (libraries) {
		if (artifact.linkReferences) {
			for (const [fileName, fileReferences] of Object.entries(artifact.linkReferences)) {
				for (const [libName, fixups] of Object.entries(fileReferences)) {
					const addr = libraries[libName];
					if (addr === undefined) {
						continue;
					}

					for (const fixup of fixups) {
						bytecode =
							bytecode.substring(0, 2 + fixup.start * 2) +
							addr.substring(2) +
							bytecode.substring(2 + (fixup.start + fixup.length) * 2);
					}
				}
			}
		} else {
			bytecode = linkRawLibraries(bytecode, libraries);
		}
	}

	// TODO return libraries object with path name <filepath.sol>:<name> for names

	return bytecode;
}

type FactoryParams = {
	chainId: `0x${string}`;
	address: `0x${string}`;
	/**
	 * The deployment's own type and fees, reused for the helper transactions rocketh builds to
	 * bootstrap a factory, so a chain (or a call) that needs legacy transactions gets them there
	 * too. Otherwise a legacy chain could not bootstrap deterministic deployment at all.
	 */
	fees: TransactionFees;
};
/**
 * The create2 deterministic-deployment info for this network, however it was spelled.
 *
 * Split out so the create3 path can read the create2 FACTORY ADDRESS (a pure lookup) without
 * calling `getCreate2Factory`, which reaches the network and may broadcast.
 */
function resolveCreate2Info(env: Environment): Create2DeterministicDeploymentInfo {
	const deploymentInfo =
		'create2' in env.network.deterministicDeployment
			? env.network.deterministicDeployment.create2
			: 'factory' in env.network.deterministicDeployment
				? (env.network.deterministicDeployment as Create2DeterministicDeploymentInfo)
				: undefined;
	if (!deploymentInfo) throw new Error('create2 deterministic deployment info not found');
	return deploymentInfo;
}

/**
 * The runtime code a factory's pre-signed deployment transaction is going to leave at the
 * factory address, read out of the CREATION code it carries. It returns `undefined` when that
 * creation code is not the simple copy-and-return shape this can read.
 *
 * The canonical create2 factory's constructor is twelve bytes,
 * `PUSH1 <len> DUP1 PUSH1 <offset> PUSH1 0 CODECOPY DUP1 PUSH1 0 RETURN`, which returns a
 * fixed slice of its own creation code verbatim. That makes the deployed runtime code
 * derivable from the chain CONFIG alone, with no compiler and no hardcoded constant in this
 * repo: whatever `signedTx` the config carries is what the expectation is computed from.
 *
 * Anything else returns `undefined` and the caller skips the check rather than guessing. A
 * factory whose constructor computes its runtime code cannot be predicted without running an
 * EVM, and refusing to deploy through it would be worse than not checking.
 */
function runtimeCodeReturnedByCreationCode(creationCode: string): `0x${string}` | undefined {
	const hex = creationCode.startsWith('0x') ? creationCode.slice(2) : creationCode;
	// 60 LL 80 60 OO 60 00 39 80 60 00 F3
	const pattern = /^60([0-9a-f]{2})8060([0-9a-f]{2})600039806000f3/i;
	const match = pattern.exec(hex);
	if (!match) return undefined;
	const lengthInBytes = parseInt(match[1], 16);
	const offsetInBytes = parseInt(match[2], 16);
	const start = offsetInBytes * HEX_CHARS_PER_BYTE;
	const end = start + lengthInBytes * HEX_CHARS_PER_BYTE;
	if (end > hex.length) return undefined;
	return `0x${hex.slice(start, end)}` as `0x${string}`;
}

/**
 * Neither this helper nor {@link getCreate3Factory} ever took a signer of its own: every
 * transaction they send goes through `env.broadcastExecution`, which resolves the signer at
 * the single broadcast choke point. They used to receive a `signer` argument that was only
 * forwarded, never read, and existed purely to consume `deploy`'s own
 * `env.addressSigners[address]` lookup. That lookup is gone (see the note in `deploy` below),
 * so the parameter went with it rather than being kept alive by a lookup that exists only to
 * feed it. Both helpers are module-private, so this is not a public signature change.
 */
/**
 * The create2 ADDRESS DERIVATION for this network, from chain config alone: no provider request.
 *
 * This is the one place a create2 address is computed. {@link getCreate2Factory} (which may
 * deploy the factory) and {@link computeDeterministicAddress} (which must not) both return it,
 * so the preview and the real deploy cannot disagree on the formula.
 */
function create2Derivation(env: Environment) {
	const factoryAddress = resolveCreate2Info(env).factory;
	return {
		getExpectedAddress: ({salt, bytecode}: {salt: `0x${string}`; bytecode: `0x${string}`}): `0x${string}` =>
			getCreate2Address({
				bytecode,
				from: factoryAddress,
				salt,
			}),
		encodeData: ({salt, bytecode}: {salt: `0x${string}`; bytecode: `0x${string}`}): `0x${string}` =>
			(salt + (bytecode.slice(2) || '')) as `0x${string}`,
		factoryAddress,
	};
}

async function getCreate2Factory(env: Environment, params: FactoryParams) {
	const deploymentInfo = resolveCreate2Info(env);

	const factoryAddress = deploymentInfo.factory;
	const factoryDeployerAddress = deploymentInfo.deployer;
	const factoryDeploymentData = deploymentInfo.signedTx;
	const funding = BigInt(deploymentInfo.funding);
	const code = await env.network.provider.request({
		method: 'eth_getCode',
		params: [factoryAddress, 'latest'],
	});
	if (code !== '0x') {
		// AN OCCUPIED ADDRESS IS NOT PROOF OF THE RIGHT FACTORY. Every deterministic address
		//  this package computes is derived from the assumption that `factoryAddress` holds the
		//  create2 proxy described by the chain config, and until this check existed the only
		//  thing established was that SOMETHING had code there. That assumption is safe on a
		//  chain running the canonical factory and unfounded anywhere else: the factory address,
		//  the deployer and the pre-signed transaction all come from user-supplied chain config,
		//  and an L2 or a fork can have anything at a given address.
		//
		// The expectation is derived from the config's OWN `signedTx`, so this compares the
		//  config against the chain rather than against a constant baked in here.
		const expectedCode = (() => {
			try {
				const parsed = parseTransaction(factoryDeploymentData as `0x${string}`);
				return parsed.data ? runtimeCodeReturnedByCreationCode(parsed.data) : undefined;
			} catch {
				// An unparsable pre-signed transaction is a config problem, but it is not THIS
				//  function's to report: the deployment below would fail on it loudly anyway.
				return undefined;
			}
		})();
		if (expectedCode && code.toLowerCase() !== expectedCode.toLowerCase()) {
			throw new Error(
				`the create2 factory configured for chain ${env.network.chain.id} is at ${factoryAddress}, but the code there is not the factory its pre-signed deployment transaction creates ` +
					`(on chain: ${(code.length - 2) / 2} bytes, expected: ${(expectedCode.length - 2) / 2} bytes). ` +
					`Every deterministic address is computed from that factory, so deploying through this one would put contracts at addresses rocketh cannot predict. ` +
					`Check this chain's \`deterministicDeployment\` configuration.`,
			);
		}
	}
	if (code === '0x') {
		const balanceHexString = await env.network.provider.request({
			method: 'eth_getBalance',
			params: [factoryDeployerAddress, 'latest'],
		});
		const balance = BigInt(balanceHexString);
		if (balance < funding) {
			const need = funding - balance;
			const balanceToSend = `0x${need.toString(16)}` as `0x${string}`;
			await env.broadcastExecution(
				{
					type: 'object',
					data: {
						...params.fees,
						chainId: params.chainId,
						from: params.address,
						to: factoryDeployerAddress,
						value: balanceToSend,
						gas: `0x${BigInt(21000).toString(16)}`,
					} as EIP1193TransactionData,
				},
				{
					message: `  - Broadcasting Create 2 Factory Funding tx:\n      {hash}\n      {transaction}`,
				},
			);
		}

		await env.broadcastExecution(
			{type: 'raw', from: factoryDeployerAddress, raw: factoryDeploymentData},
			{message: `  - Deploying Create 2 Factory:\n      {hash}\n      {transaction}`},
		);
	}

	return create2Derivation(env);
}

/**
 * The create3 ADDRESS DERIVATION for this network and this DEPLOYER, from chain config alone: no
 * provider request. The deployer is an input because the create3 factory namespaces the salt by
 * the account that calls it.
 *
 * It also asserts the create3 config agrees with itself (see below), which is likewise pure, so
 * a preview refuses a contradictory configuration exactly as a deploy does.
 */
function create3Derivation(env: Environment, deployer: `0x${string}`) {
	const deploymentInfo =
		'create3' in env.network.deterministicDeployment ? env.network.deterministicDeployment.create3 : undefined;
	if (!deploymentInfo) throw new Error('create3 deterministic deployment info not found');

	const factoryAddress = deploymentInfo.factory;
	const factoryBytecode = deploymentInfo.bytecode;
	const proxyBytecode = deploymentInfo.proxyBytecode;
	const factorySalt = deploymentInfo.salt || zeroHash;

	// CHECKED WHETHER OR NOT THE FACTORY IS ALREADY THERE. The create3 factory is itself
	//  deployed through the create2 factory, so its address is fully determined by the create2
	//  factory address, this salt and this bytecode, all three from chain config. This asserts
	//  the config agrees with itself.
	//
	// It used to run only on the branch that DEPLOYS the factory, which is the branch where it
	//  matters least: there, a wrong address means the deployment fails visibly. On the other
	//  branch a wrong address means rocketh sends `deployDeterministic` calls to whatever
	//  contract happens to sit at the configured address and records addresses computed from a
	//  formula that does not describe it, and it does so silently.
	//
	// The create2 factory address is read from config directly rather than through
	//  `getCreate2Factory`, which reaches the network and can broadcast: verifying a
	//  configuration must not deploy anything.
	const expectedFactoryAddress = getCreate2Address({
		from: resolveCreate2Info(env).factory,
		salt: factorySalt,
		bytecode: factoryBytecode,
	});
	if (expectedFactoryAddress.toLowerCase() !== factoryAddress.toLowerCase())
		throw new Error(
			`create3 factory at ${factoryAddress} is not the expected address ${expectedFactoryAddress}: ` +
				`this chain's \`deterministicDeployment.create3\` configuration names an address its own bytecode and salt do not produce.`,
		);

	return {
		getExpectedAddress: ({salt}: {salt: `0x${string}`}): `0x${string}` => {
			const namespacedSalt = keccak256(encodePacked(['address', 'bytes32'], [deployer, salt]));

			const proxyAddress = getCreate2Address({
				from: factoryAddress,
				salt: namespacedSalt,
				bytecode: proxyBytecode,
			});

			// This follows the RLP encoding rules for contract addresses created by CREATE
			// prefix ++ address ++ nonce, where:
			// prefix = 0xd6 (0xc0 + 0x16), where 0x16 is length of: 0x94 ++ address ++ 0x01
			// 0x94 = 0x80 + 0x14 (0x14 is the length of an address)
			const rlpEncodedData = encodePacked(
				['bytes1', 'bytes1', 'address', 'bytes1'],
				['0xd6', '0x94', proxyAddress, '0x01'],
			);

			return `0x${keccak256(rlpEncodedData).slice(26)}`;
		},
		encodeData: ({salt, bytecode}: {salt: `0x${string}`; bytecode: `0x${string}`}): `0x${string}` =>
			encodeFunctionData({
				abi: parseAbi(['function deployDeterministic(bytes memory,bytes32) external returns (address)']),
				args: [bytecode, salt],
			}),
		factoryAddress,
		factorySalt,
		factoryBytecode,
	};
}

async function getCreate3Factory(env: Environment, params: FactoryParams) {
	// Derived (and the config checked) BEFORE anything reaches the network.
	const derivation = create3Derivation(env, params.address);
	const code = await env.network.provider.request({
		method: 'eth_getCode',
		params: [derivation.factoryAddress, 'latest'],
	});

	if (code === '0x') {
		const create2 = await getCreate2Factory(env, params);

		await env.broadcastExecution(
			{
				type: 'object',
				data: {
					...params.fees,
					chainId: params.chainId,
					from: params.address,
					to: create2.factoryAddress,
					data: create2.encodeData({salt: derivation.factorySalt, bytecode: derivation.factoryBytecode}),
				} as EIP1193TransactionData,
			},
			{message: `  - Deploying Create 3 Factory:\n      {hash}\n      {transaction}`},
		);
	}

	return derivation;
}

/**
 * `deploy`'s deterministic options as a factory type and a 32-byte salt. Shared with
 * {@link computeDeterministicAddress} so one spelling always means one salt: `true` and an
 * absent salt are the zero salt, and a hex salt is LEFT-padded to 32 bytes.
 */
function resolveDeterministic(deterministic: DeterministicOption): {
	type: 'create2' | 'create3';
	salt: `0x${string}`;
} {
	const normalizeSalt = (salt: `0x${string}` | boolean | undefined): `0x${string}` =>
		typeof salt === 'string' ? `0x${salt.slice(2).padStart(64, '0')}` : zeroHash;
	if (typeof deterministic !== 'object') return {type: 'create2', salt: normalizeSalt(deterministic)};
	if (deterministic.type === 'create2') return {type: 'create2', salt: normalizeSalt(deterministic.salt)};
	if (deterministic.type === 'create3') return {type: 'create3', salt: normalizeSalt(deterministic.salt)};
	throw new Error(`unknown deterministic type: ${(deterministic as {type: string}).type}`);
}

/**
 * The CREATION CODE a deployment sends: the artifact's bytecode with its libraries linked, then
 * the ABI-encoded constructor arguments. Also returns the linked bytecode alone, which `deploy`
 * needs to separate out the arguments.
 *
 * Shared with {@link computeDeterministicAddress} because a create2 address is a hash of exactly
 * this, so the preview must build it the way `deploy` does, byte for byte.
 */
function encodeCreationCode(
	nameToDisplay: string,
	artifact: {abi: Abi; bytecode: string; linkReferences?: Artifact['linkReferences']},
	args: readonly unknown[] | undefined,
	libraries: {[name: string]: Address} | undefined,
): {bytecode: `0x${string}`; calldata: `0x${string}`} {
	const bytecode = linkLibraries(artifact, libraries) as `0x${string}`;

	if (bytecode.indexOf('$') != -1) {
		// TODO identify which library are missing using linkReferences (if provided)
		throw new Error(`${nameToDisplay} requires library linking`);
	}

	const calldata = encodeDeployData({abi: artifact.abi, bytecode, args} as any); // TODO any
	return {bytecode, calldata};
}

/** Two bytes, big-endian, at the very end of the runtime bytecode. */
const CBOR_LENGTH_SUFFIX_HEX_CHARS = 4;
const HEX_CHARS_PER_BYTE = 2;

/**
 * Remove solc's trailing CBOR METADATA BLOB from a contract's DEPLOYED (runtime) bytecode,
 * returning the code without it — or `undefined` when this bytecode does not credibly end
 * in one.
 *
 * solc appends the blob to the runtime bytecode and terminates it with a two-byte
 * big-endian length of the blob, NOT counting those two bytes. So the removal is
 * `declared length + 2` bytes off the end, and the +2 matters: leaving the length suffix
 * behind makes two contracts whose metadata differ in LENGTH compare unequal on the
 * leftover suffix alone, even after their blobs are gone.
 *
 * THE LENGTH IS VALIDATED, not trusted. Any bytecode ends in SOME two bytes, and reading
 * them as a length is only meaningful when a blob that size could actually be there. A
 * short runtime bytecode (a stub, a hand-written fixture, a minimal proxy) routinely ends
 * in bytes that parse as tens of thousands, and stripping that many characters silently
 * yields an EMPTY string — at which point every such contract compares equal to every
 * other, and a genuinely changed contract is skipped as already deployed. Returning
 * `undefined` instead sends the caller to its no-metadata fallback, which compares the
 * creation bytecode it can trust.
 *
 * Creation bytecode is never used here: the blob can sit at other offsets in it.
 */
function stripCBORMetadata(deployedBytecode: string): string | undefined {
	const hex = deployedBytecode.startsWith('0x') ? deployedBytecode.slice(2) : deployedBytecode;
	const metadataHexChars = cborMetadataHexLength(hex);
	if (metadataHexChars === undefined) {
		return undefined;
	}
	return `0x${hex.slice(0, hex.length - metadataHexChars)}`;
}

/**
 * How many hex characters at the end of this runtime bytecode are the CBOR metadata blob
 * (the blob itself PLUS its two-byte length suffix), or `undefined` when there is no
 * credible blob there.
 *
 * Split out of `stripCBORMetadata` so the same validated arithmetic can be used to read the
 * blob rather than to remove it; the rules it enforces are documented on that function.
 */
function cborMetadataHexLength(bytecodeHex: string): number | undefined {
	const hex = bytecodeHex.startsWith('0x') ? bytecodeHex.slice(2) : bytecodeHex;
	if (hex.length <= CBOR_LENGTH_SUFFIX_HEX_CHARS) {
		return undefined;
	}
	const declaredLengthInBytes = parseInt(hex.slice(-CBOR_LENGTH_SUFFIX_HEX_CHARS), 16);
	if (isNaN(declaredLengthInBytes) || declaredLengthInBytes <= 0) {
		return undefined;
	}
	const metadataHexChars = declaredLengthInBytes * HEX_CHARS_PER_BYTE + CBOR_LENGTH_SUFFIX_HEX_CHARS;
	// it must leave some actual code behind, or it was never a metadata blob
	if (metadataHexChars >= hex.length) {
		return undefined;
	}
	return metadataHexChars;
}

/** The trailing CBOR metadata blob of a runtime bytecode, or `undefined` when it has none. */
function extractCBORMetadata(deployedBytecode: string): string | undefined {
	const hex = deployedBytecode.startsWith('0x') ? deployedBytecode.slice(2) : deployedBytecode;
	const metadataHexChars = cborMetadataHexLength(hex);
	if (metadataHexChars === undefined) {
		return undefined;
	}
	return hex.slice(hex.length - metadataHexChars);
}

/**
 * Is the code ALREADY ON CHAIN at an address the contract this artifact describes?
 *
 * Only create3 needs to ask. A create2 address is derived from the creation bytecode, so
 * code at the computed address can only have come from that same bytecode; a create3
 * address is derived from the DEPLOYER and the SALT alone, so the same salt used for two
 * different contracts lands both on the same address, and the second run has to notice.
 *
 * IT COMPARES RUNTIME CODE WITH RUNTIME CODE. It used to compare what `eth_getCode`
 * returned against the CREATION bytecode (`transactionData.data`), which is a different
 * artifact of a different length, so it never matched and the check threw on every
 * create3 redeploy whose local record was missing, which is precisely the recovery case it
 * exists to serve.
 *
 * THE DEFAULT COMPARISON IS THE CBOR METADATA BLOB, not the whole code, because an
 * `immutable` variable is written into the runtime code AT CONSTRUCTION: the artifact
 * carries zeros where the deployed contract carries the values, so a verbatim comparison
 * calls a contract with immutables a stranger. The metadata blob is a hash of the source
 * and the compiler settings, INCLUDING which contract in the file was compiled, so it
 * identifies the contract while ignoring the constructor's work. `strictBytecodeMatch`
 * asks for the verbatim comparison, and bytecode with no metadata blob (a stub, a
 * `--no-cbor-metadata` build) falls back to it since there is nothing else to compare.
 */
function onChainCodeIsTheArtifact(
	onChainCode: string,
	artifactDeployedBytecode: string | undefined,
	strictBytecodeMatch: boolean,
): boolean {
	if (!artifactDeployedBytecode) {
		// Nothing to compare against: an artifact with no `deployedBytecode` cannot contradict
		//  what is on chain, so it does not get to refuse it.
		return true;
	}
	if (!strictBytecodeMatch) {
		const onChainMetadata = extractCBORMetadata(onChainCode);
		const artifactMetadata = extractCBORMetadata(artifactDeployedBytecode);
		if (onChainMetadata !== undefined && artifactMetadata !== undefined) {
			return onChainMetadata === artifactMetadata;
		}
	}
	return onChainCode.toLowerCase() === artifactDeployedBytecode.toLowerCase();
}

function areLibrariesIdentical(oldLibs: Libraries, newLibs: Libraries) {
	const oldKeys = Object.keys(oldLibs || {});
	const newKeys = Object.keys(newLibs || {});

	if (oldKeys.length !== newKeys.length) {
		return false;
	}

	for (const key of newKeys) {
		const oldAddress = oldLibs[key]?.toLowerCase();
		const newAddress = newLibs[key]?.toLowerCase();

		if (oldAddress !== newAddress) {
			return false;
		}
	}

	return true;
}

const CANNOT_CARRY_BLOBS = 'a blob (EIP-4844) transaction cannot create a contract, so a deployment cannot carry it';

/**
 * The construction options whose TYPE `deploy` accepts (it is viem's `DeployContractParameters`)
 * but which it cannot put on a deployment transaction, each with the reason and what to do instead.
 * An option the type accepts is either honoured or refused here, never silently dropped.
 *
 * Every other option of that type is used: `gas`, `value`, `maxFeePerGas`, `maxPriorityFeePerGas`,
 * `gasPrice` and `nonce` go on the transaction, `args` is encoded into it, `type` is honoured for
 * `'eip1559'` and `'legacy'` (any other is refused, and so is a fee field contradicting the type:
 * see `resolveTransactionFees` in `@rocketh/core`), and `assertChainId` is satisfied by
 * construction: the `chainId` rocketh signs for is the one the connected node reported.
 */
const REFUSED_DEPLOY_OPTIONS: {[field: string]: string} = {
	authorizationList:
		'an EIP-7702 transaction cannot create a contract, so a deployment cannot carry it. Send the delegation as its own transaction',
	blobs: CANNOT_CARRY_BLOBS,
	blobVersionedHashes: CANNOT_CARRY_BLOBS,
	kzg: CANNOT_CARRY_BLOBS,
	sidecars: CANNOT_CARRY_BLOBS,
	maxFeePerBlobGas: CANNOT_CARRY_BLOBS,
	dataSuffix:
		'on a deployment the suffix would become part of the init code and of the recorded constructor arguments, so a deterministic address and a verification would both include it. Pass what you need as a constructor argument instead',
};

/** Throws for an option the deploy construction type accepts but a deployment cannot honour. */
function refuseUnsupportedDeployOptions(nameToDisplay: string, args: {[field: string]: unknown}): void {
	for (const [field, reason] of Object.entries(REFUSED_DEPLOY_OPTIONS)) {
		if (args[field] !== undefined) {
			throw new Error(`deploy "${nameToDisplay}": "${field}" is not supported: ${reason}.`);
		}
	}
}

export function deploy(env: Environment): <TAbi extends Abi>(
	name: string, // '' allow to not save it
	args: DeploymentConstruction<TAbi>,
	options?: DeployOptions,
) => Promise<DeployResult<TAbi>> {
	return async <TAbi extends Abi>(name: string, args: DeploymentConstruction<TAbi>, options?: DeployOptions) => {
		const nameToDisplay = name || '<no name>';
		// Refused at the call, BEFORE any early return, so the answer does not depend on whether the
		//  deployment already exists.
		refuseUnsupportedDeployOptions(nameToDisplay, args as unknown as {[field: string]: unknown});
		// Decided here for the same reason: a contradictory fee option (`gasPrice` with an EIP-1559
		//  fee, an unsupported `type`) is refused whether or not the deployment would be reused.
		//  `accessList` is not passed: a deployment does not put one on the wire.
		const fees = resolveTransactionFees(
			`deploy "${nameToDisplay}"`,
			{
				type: args.type,
				gasPrice: args.gasPrice,
				maxFeePerGas: args.maxFeePerGas,
				maxPriorityFeePerGas: args.maxPriorityFeePerGas,
			},
			env.network.transactionType,
			// the run-level fee defaults (`--gas-price` and co.), used only when this call states none
			env.network,
		);
		const skipIfAlreadyDeployed = options && 'skipIfAlreadyDeployed' in options && options.skipIfAlreadyDeployed;
		const alwaysOverride = options && 'alwaysOverride' in options && options.alwaysOverride;
		const strictBytecodeMatch = options && 'strictBytecodeMatch' in options && options.strictBytecodeMatch;

		if (alwaysOverride && skipIfAlreadyDeployed) {
			throw new Error(`conflicting options: "alwaysOverride" and "skipIfAlreadyDeployed"`);
		}

		const existingDeployment = name && env.getOrNull(name);
		if (existingDeployment && skipIfAlreadyDeployed) {
			// logger.info(
			// 	`deployment for ${nameToDisplay} at ${existingDeployment.address}, skipIfAlreadyDeployed: true => we skip`,
			// );
			return {...(existingDeployment as Deployment<TAbi>), newlyDeployed: false};
		}

		const {account, artifact, ...viemArgs} = args;
		const address = env.resolveAccount(account);

		// TODO throw specific error if artifact not found
		const artifactToUse = artifact;

		const {bytecode, calldata} = encodeCreationCode(
			nameToDisplay,
			artifactToUse,
			(viemArgs as {args?: readonly unknown[]}).args,
			options?.libraries,
		);
		const argsData = `0x${calldata.replace(bytecode, '')}` as `0x${string}`;

		// if (existingDeployment) {
		// 	logger.info(`existing deployment for ${nameToDisplay} at ${existingDeployment.address}`);
		// }

		if (existingDeployment && !alwaysOverride) {
			const previousDeployedBytecode = existingDeployment.deployedBytecode;
			const previousArgsData = existingDeployment.argsData;
			const newlyDeployedBytecode = artifactToUse.deployedBytecode;
			let bytecodeMatches: boolean;
			const previousDeployedBytecodeWithoutCBOR =
				previousDeployedBytecode && !strictBytecodeMatch ? stripCBORMetadata(previousDeployedBytecode) : undefined;
			const newlyDeployedBytecodeWithoutCBOR =
				newlyDeployedBytecode && !strictBytecodeMatch ? stripCBORMetadata(newlyDeployedBytecode) : undefined;

			if (previousDeployedBytecodeWithoutCBOR !== undefined && newlyDeployedBytecodeWithoutCBOR !== undefined) {
				// NON-STRICT MATCHING: compare the runtime bytecode with its trailing CBOR METADATA
				//  BLOB removed, so a recompile that changed only the metadata (a different absolute
				//  source path, a bumped compiler patch, an added comment) does not look like a new
				//  contract and trigger a redeploy — or, for a proxy, an UPGRADE. This is the
				//  default and ADR 0004 is why; `strictBytecodeMatch: true` compares verbatim.
				//
				// Each side is stripped by ITS OWN declared length (see `stripCBORMetadata`). Using
				//  one side's length for both was wrong whenever the two compilations produced
				//  metadata of DIFFERENT lengths, which an absolute source path alone can cause: the
				//  cut then landed at a different offset in each, leaving a fragment of one blob in
				//  the comparison and reporting a difference that does not exist.
				bytecodeMatches =
					areLibrariesIdentical(existingDeployment.libraries || {}, options?.libraries || {}) &&
					previousDeployedBytecodeWithoutCBOR === newlyDeployedBytecodeWithoutCBOR;
			} else {
				const linkedPreviousBytecode = linkLibraries(
					{bytecode: existingDeployment.bytecode, linkReferences: existingDeployment.linkReferences},
					existingDeployment.libraries,
				);
				bytecodeMatches = linkedPreviousBytecode === bytecode;
			}

			if (bytecodeMatches && previousArgsData === argsData) {
				logger.info(`reusing "${nameToDisplay}" at ${getAddress(existingDeployment.address)}`);
				return {...(existingDeployment as Deployment<TAbi>), newlyDeployed: false};
			}
		}

		const partialDeployment: PartialDeployment<TAbi> = {
			...artifactToUse,
			argsData,
			linkedData: toJSONCompatibleLinkedData(options?.linkedData),
			libraries: options?.libraries,
		};

		// NO SIGNER LOOKUP HERE, deliberately. `deploy` used to look up
		// `env.addressSigners[address]` and throw `cannot get signer for ${address}` at this
		// point, which short-circuited a deploy from an account rocketh cannot sign for BEFORE
		// the transaction was even built — so it never reached the single `broadcastTransaction`
		// choke point where the unknown-signer seam lives, and the user got an opaque error
		// instead of the transaction to execute on their Safe (ADR 0006).
		//
		// The check was also the wrong question. It tested for the PRESENCE of a signer entry,
		// and a named account declared as a bare address always has one
		// (`{type:'remote', signer: provider}`), so it never fired for the canonical named-Safe
		// case and fired only for an address passed literally, which has no entry at all. The
		// seam asks the right question (signability, recorded at setup) for both spellings.
		const chainId = `0x${env.network.chain.id.toString(16)}` as `0x${string}`;
		// Guarded on `!== undefined`, NOT on truthiness, and the difference is not cosmetic: `&&`
		//  returns its LEFT operand when that operand is falsy, so `0n` passed through as the bigint
		//  `0n` rather than a 0x quantity, putting a bigint on the wire where the type says
		//  `0x${string}`. The `?:` spelling does not leak a type but would silently DROP an explicit
		//  zero, which matters most for `nonce`: nonce 0 is the first transaction of any fresh account,
		//  not a missing value. Every numeric field of the literal below follows the same rule, as the
		//  `execute` path in `@rocketh/read-execute` does (and as `resolveTransactionFees` does for the
		//  fee fields).
		//
		// The cast is for the legacy arm only: `eip-1193` models `chainId` on type 1 and type 2
		//  transactions but not on a legacy one, while rocketh declares it on every transaction it
		//  builds (a node-held account's node checks it, and it is what EIP-155 signs for).
		const transactionData = {
			...fees,
			from: address,
			chainId,
			data: calldata,
			gas: viemArgs.gas !== undefined ? (`0x${viemArgs.gas.toString(16)}` as `0x${string}`) : undefined,
			...(viemArgs.value !== undefined && {
				value: `0x${viemArgs.value.toString(16)}` as `0x${string}`,
			}),
			nonce: viemArgs.nonce !== undefined ? (`0x${viemArgs.nonce.toString(16)}` as `0x${string}`) : undefined,
		} as EIP1193TransactionData;

		let expectedAddress: `0x${string}` | undefined = undefined;
		if (options?.deterministic) {
			const {type: deterministicType, salt} = resolveDeterministic(options.deterministic);

			const bytecode = transactionData.data || '0x';

			const factoryParams = {chainId, address, fees};
			const create =
				deterministicType === 'create2'
					? await getCreate2Factory(env, factoryParams)
					: await getCreate3Factory(env, factoryParams);

			expectedAddress = create.getExpectedAddress({salt, bytecode});

			const codeAlreadyDeployed = await env.network.provider.request({
				method: 'eth_getCode',
				params: [expectedAddress, 'latest'],
			});

			if (!codeAlreadyDeployed) {
				throw new Error(`invalid code : ${codeAlreadyDeployed}`);
			} else if (codeAlreadyDeployed !== '0x') {
				if (
					deterministicType === 'create3' &&
					!onChainCodeIsTheArtifact(codeAlreadyDeployed, artifactToUse.deployedBytecode, !!strictBytecodeMatch)
				)
					throw new Error(
						`${expectedAddress} already holds code that is not "${nameToDisplay}" (on chain: ${(codeAlreadyDeployed.length - 2) / 2} bytes, artifact: ${((artifactToUse.deployedBytecode?.length || 2) - 2) / 2} bytes). ` +
							`A create3 address depends only on the deployer and the salt, so this salt has already been used by another contract from this account: pick a different salt, or deploy the contract that is there.`,
					);
				env.showMessage(`contract was already deterministically deployed at ${expectedAddress}`);
				if (name) {
					const deployment = await env.save(
						name,
						{
							address: expectedAddress,
							...partialDeployment,
						},
						{considerItAsFreshDeployment: true},
					);
					return {...(deployment as Deployment<TAbi>), newlyDeployed: false};
				} else {
					return {address: expectedAddress, ...partialDeployment, newlyDeployed: false};
				}
			}

			transactionData.data = create.encodeData({salt, bytecode});
			transactionData.to = create.factoryAddress;
		}

		const deployment = await env.broadcastDeployment(
			name,
			{
				type: 'object',
				data: transactionData,
			},
			partialDeployment,
			{
				message: `  - Deploying {name} ${
					options?.deterministic ? '(deterministically)' : ''
				} with tx:\n      {hash}\n      {transaction}`,
				expectedAddress,
			},
		);

		return {...(deployment as Deployment<TAbi>), newlyDeployed: true};
	};
}

/**
 * The constructor arguments of a contract with ABI `TAbi`, as `computeDeterministicAddress` takes
 * them (the same tuple `deploy`'s `args` takes).
 *
 * Our own name for viem's `ContractConstructorArgs`, the way `DeploymentConstruction` wraps viem's
 * deploy parameters, and not merely a convenience: a public signature that mentions a viem type
 * directly makes a consumer's emitted declarations name viem, and a project with
 * `declaration: true` that never imports `viem` itself then fails under pnpm with TS2883 ("cannot
 * be named without a reference to ... viem"). A type this package exports is always nameable
 * through the package the consumer imported.
 */
export type ConstructorArgs<TAbi extends Abi> = ContractConstructorArgs<TAbi>;

export type ComputeDeterministicAddressOptions<TDeterministic extends DeterministicOption = DeterministicOption> = {
	/**
	 * The account that WILL deploy, as named in `deploy`. A create3 address depends on it (the
	 * create3 factory namespaces the salt by the caller); a create2 address does not, but it is
	 * required for both so the call reads like the `deploy` it previews.
	 */
	account: string | EIP1193Account;
	/** The same `deterministic` value the `deploy` call will be given. */
	deterministic: TDeterministic;
	/** The same `libraries` the `deploy` call will be given: they are part of the create2 creation code. */
	libraries?: {[name: string]: Address};
};

export type Create2DeterministicAddress = {type: 'create2'; address: `0x${string}`};

export type Create3DeterministicAddress = {
	type: 'create3';
	address: `0x${string}`;
	/**
	 * Whether the address ALREADY HOLDS CODE. It says nothing about whose: a create3 address
	 * ignores the bytecode, so that code may be this contract (from an earlier run) or a
	 * different one deployed from the same account with the same salt. `deploy` tells the two
	 * apart, recording the first as already deployed and refusing the second.
	 */
	occupied: boolean;
};

export type DeterministicAddress = Create2DeterministicAddress | Create3DeterministicAddress;

/** The result for a given `deterministic` option: only an explicit create3 reports `occupied`. */
export type DeterministicAddressFor<TDeterministic extends DeterministicOption> = TDeterministic extends {
	type: 'create3';
}
	? Create3DeterministicAddress
	: TDeterministic extends {type: 'create2'} | true | `0x${string}`
		? Create2DeterministicAddress
		: DeterministicAddress;

/**
 * The address a deterministic `deploy` WILL land on, computed WITHOUT deploying anything. The
 * rocketh replacement for hardhat-deploy v1's `deployments.deterministic(name, options)`.
 *
 * Pass the artifact, the constructor arguments and the options the later `deploy` call will use:
 *
 * ```ts
 * const {address} = await env.computeDeterministicAddress(artifacts.A, [], {
 *   account: 'deployer',
 *   deterministic: {type: 'create3', salt: '0xa1'},
 * });
 * ```
 *
 * IT NEVER SENDS A TRANSACTION. `deploy` funds and deploys the create2 / create3 factories when a
 * chain lacks them; this does not, because a preview that deploys a factory is not a preview. The
 * address is computed by the same derivation and salt normalisation `deploy` uses, from chain
 * config, so it is right whether or not the factories exist yet.
 *
 * - **create2** makes no provider request at all. The address is a hash of the factory address,
 *   the salt and the creation code, so the constructor arguments and libraries matter. It
 *   assumes the configured factory is the one on chain; `deploy` verifies that before using it.
 * - **create3** makes exactly one read, `eth_getCode` at the computed address, to report
 *   `occupied`. The bytecode and constructor arguments do not enter a create3 address, which is
 *   what lets two contracts each take the other's address in their constructors.
 *
 * What it does NOT promise: that the address is still free when `deploy` runs, or, for an
 * occupied create3 address, that the code there is this contract (see `occupied`).
 */
export function computeDeterministicAddress(
	env: Environment,
): <TAbi extends Abi, const TDeterministic extends DeterministicOption>(
	artifact: Artifact<TAbi>,
	args: ConstructorArgs<TAbi>,
	options: ComputeDeterministicAddressOptions<TDeterministic>,
) => Promise<DeterministicAddressFor<TDeterministic>> {
	return async <TAbi extends Abi, const TDeterministic extends DeterministicOption>(
		artifact: Artifact<TAbi>,
		args: ConstructorArgs<TAbi>,
		options: ComputeDeterministicAddressOptions<TDeterministic>,
	): Promise<DeterministicAddressFor<TDeterministic>> => {
		const result = await computeAddress(env, artifact, args as readonly unknown[], options);
		return result as DeterministicAddressFor<TDeterministic>;
	};
}

async function computeAddress(
	env: Environment,
	artifact: Artifact,
	args: readonly unknown[],
	options: ComputeDeterministicAddressOptions,
): Promise<DeterministicAddress> {
	const {type, salt} = resolveDeterministic(options.deterministic);
	if (type === 'create2') {
		const nameToDisplay = artifact.contractName || '<artifact>';
		const {calldata} = encodeCreationCode(nameToDisplay, artifact, args, options.libraries);
		return {type, address: create2Derivation(env).getExpectedAddress({salt, bytecode: calldata})};
	}
	const address = create3Derivation(env, env.resolveAccount(options.account)).getExpectedAddress({salt});
	// One read, never a send: whether the address already holds code (see `occupied`).
	const code = await env.network.provider.request({method: 'eth_getCode', params: [address, 'latest']});
	return {type, address, occupied: !!code && code !== '0x'};
}
