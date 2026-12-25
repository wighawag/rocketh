import type {Abi, AbiConstructor, AbiError, AbiEvent, AbiFallback, AbiFunction, AbiReceive, Narrow} from 'abitype';
import type {
	EIP1193Account,
	EIP1193DATA,
	EIP1193CoreProvider,
	EIP1193QUANTITY,
	EIP1193SignerProvider,
	EIP1193TransactionData,
	EIP1193TransactionReceipt,
	EIP1193WalletProvider,
} from 'eip-1193';
import type {Address, Chain, DeployContractParameters} from 'viem';
import {TransactionHashTracker} from './providers/TransactionHashTracker.js';
import type {UnknownSignerContractCall} from './errors.js';

export type ProgressIndicator = {
	start(msg?: string): ProgressIndicator;
	stop(): ProgressIndicator;
	succeed(msg?: string): ProgressIndicator;
	fail(msg?: string): ProgressIndicator;
};

export type DeployScriptFunction<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsTypes = undefined,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Extra extends Record<string, unknown> = Record<string, unknown>,
> = (env: Environment<NamedAccounts, Data, Deployments, Extra>, args?: ArgumentsTypes) => Promise<void | boolean>;

export interface DeployScriptModule<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsTypes = undefined,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Extra extends Record<string, unknown> = Record<string, unknown>,
> {
	(env: Environment<NamedAccounts, Data, Deployments, Extra>, args?: ArgumentsTypes): Promise<void | boolean>;
	tags?: string[];
	dependencies?: string[];
	runAtTheEnd?: boolean;
	id?: string;
}

export type ScriptCallback<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Extra extends Record<string, unknown> = Record<string, unknown>,
> = (env: Environment<NamedAccounts, Data, Deployments, Extra>) => Promise<void>;

/**
 * Utility type to extract the return value from a higher-order function
 * For functions of type (firstParam: T) => (...args: any[]) => V or (firstParam: T) => V
 */
export type ExtractReturnFunction<T> = T extends (first: any) => infer Return ? Return : never;

/**
 * Utility type to transform an object of higher-order functions by extracting their return types
 * This handles both regular functions and getter functions
 */
export type CurriedFunctions<T> = {
	[K in keyof T]: ExtractReturnFunction<T[K]>;
};

/**
 * Type for the enhanced environment proxy that includes both the original environment
 * and the curried functions
 */
export type EnhancedEnvironment<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Extensions extends Record<string, (env: Environment<NamedAccounts, Data, Deployments>, ...args: any[]) => any> =
		Record<string, (env: Environment<NamedAccounts, Data, Deployments>, ...args: any[]) => any>,
	Extra extends Record<string, unknown> = Record<string, unknown>,
> = Environment<NamedAccounts, Data, Deployments, Extra> & CurriedFunctions<Extensions>;

/**
 * Type for a deploy script function that receives an enhanced environment
 */
export type EnhancedDeployScriptFunction<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsTypes = undefined,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Functions extends Record<string, (env: Environment<NamedAccounts, Data, Deployments>, ...args: any[]) => any> =
		Record<string, (env: Environment<NamedAccounts, Data, Deployments>, ...args: any[]) => any>,
	Extra extends Record<string, unknown> = Record<string, unknown>,
> = (
	env: EnhancedEnvironment<NamedAccounts, Data, Deployments, Functions, Extra>,
	args?: ArgumentsTypes,
) => Promise<void | boolean>;

type ChainBlockExplorer = {
	name: string;
	url: string;
	apiUrl?: string | undefined;
};
type ChainContract = {
	address: Address;
	blockCreated?: number | undefined;
};

type ChainNativeCurrency = {
	name: string;
	/** 2-6 characters long */
	symbol: string;
	decimals: number;
};

type ChainRpcUrls = {
	http: readonly string[];
	webSocket?: readonly string[] | undefined;
};

/**
 * @description Combines members of an intersection into a readable type.
 *
 * @see {@link https://twitter.com/mattpocockuk/status/1622730173446557697?s=20&t=NdpAcmEFXY01xkqU3KO0Mg}
 * @example
 * Prettify<{ a: string } & { b: string } & { c: number, d: bigint }>
 * => { a: string, b: string, c: number, d: bigint }
 */
type Prettify<T> = {
	[K in keyof T]: T[K];
} & {};

export type ChainInfo = {
	/** ID in number form */
	id: number;
	/** Human-readable name */
	name: string;
	/** Collection of block explorers */
	blockExplorers?:
		| {
				[key: string]: ChainBlockExplorer;
				default: ChainBlockExplorer;
		  }
		| undefined;
	/** Collection of contracts */
	contracts?:
		| Prettify<
				{
					[key: string]: ChainContract | {[sourceId: number]: ChainContract | undefined} | undefined;
				} & {
					ensRegistry?: ChainContract | undefined;
					ensUniversalResolver?: ChainContract | undefined;
					multicall3?: ChainContract | undefined;
				}
		  >
		| undefined;
	/** Currency used by chain */
	nativeCurrency: ChainNativeCurrency;
	/** Collection of RPC endpoints */
	rpcUrls: {
		[key: string]: ChainRpcUrls;
		default: ChainRpcUrls;
	};
	/** Source Chain ID (ie. the L1 chain) */
	sourceId?: number | undefined;
	/** Flag for test networks */
	testnet?: boolean | undefined;

	chainType?: 'zksync' | 'op-stack' | 'celo' | 'default';

	genesisHash?: string;

	properties?: Record<string, JSONTypePlusBigInt>;

	// this will bring in the following when reconstructed from the data above

	// /** Custom chain data. */
	// custom?: any;

	// /**
	//  * Modifies how chain data structures (ie. Blocks, Transactions, etc)
	//  * are formatted & typed.
	//  */
	// formatters?: any | undefined;
	// /** Modifies how data (ie. Transactions) is serialized. */
	// serializers?: any | undefined;
	// /** Modifies how fees are derived. */
	// fees?: any | undefined;
};

export type NamedAccountExecuteFunction<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
> = <ArgumentsType = undefined, Deployments extends UnknownDeployments = UnknownDeployments>(
	callback: DeployScriptFunction<NamedAccounts, Data, ArgumentsType, Deployments>,
	options: {tags?: string[]; dependencies?: string[]; id?: string},
) => DeployScriptModule<NamedAccounts, Data, ArgumentsType, Deployments>;

export interface UntypedRequestArguments {
	readonly method: string;
	readonly params?: readonly unknown[] | object;
}
export type UntypedEIP1193Provider = {
	request(requestArguments: UntypedRequestArguments): Promise<unknown>;
};

export type RetryConfig = {
	readonly maxRetries?: number;
	readonly delay?: number;
};

export type ResolvedRetryConfig = Required<Pick<RetryConfig, 'maxRetries' | 'delay'>>;

export type ConfigOverrides = {
	deployments?: string;
	scripts?: string | string[];
};

export type Create2DeterministicDeploymentInfo = {
	factory: `0x${string}`;
	deployer: `0x${string}`;
	funding: string;
	signedTx: `0x${string}`;
};

export type Create3DeterministicDeploymentInfo = {
	salt?: `0x${string}`;
	factory: `0x${string}`;
	bytecode: `0x${string}`;
	proxyBytecode: `0x${string}`;
};

export type DeterministicDeploymentInfo =
	| Create2DeterministicDeploymentInfo
	| {
			create2?: Create2DeterministicDeploymentInfo;
			create3?: Create3DeterministicDeploymentInfo;
	  };

/**
 * The kind of transaction rocketh builds on a chain when the call itself does not say.
 *
 * - `'eip1559'` (the default): an EIP-1559 (type 2) transaction, fees `maxFeePerGas` /
 *   `maxPriorityFeePerGas`.
 * - `'legacy'`: a legacy (type 0) transaction priced with `gasPrice`, for a chain whose node
 *   rejects type 2 transactions.
 *
 * The values are the ones viem uses for a transaction's `type`, and a call that passes its own
 * `type`, `gasPrice` or EIP-1559 fee field decides for itself: this is only the default.
 */
export type ChainTransactionType = 'eip1559' | 'legacy';

/**
 * A secret given by NAME, looked up when the run needs it instead of when the config module loads.
 * Exactly the object Hardhat's `configVariable` returns, so Hardhat's own is accepted without rocketh
 * depending on Hardhat; `configVariable` of `rocketh` makes the same one.
 */
export type ConfigurationVariable = {
	readonly _type: 'ConfigurationVariable';
	/**
	 * At most 64 letters, digits, `_`, `.` or `-`, starting with a letter or `_`. Any other name is
	 * refused without being looked up or shown, since it may be the secret given in its place.
	 */
	readonly name: string;
	/** What the value is put in: each `{variable}` is replaced by it. Defaults to `'{variable}'`. */
	readonly format?: string;
};

/**
 * How a run looks up a configuration variable: its raw value by name (`format` is not the resolver's
 * concern), or `undefined` when there is none of that name.
 *
 * It rejects when it could not tell (a store refusing a password, say). The message is then shown to
 * the user, so it must hold no secret.
 */
export type ConfigurationVariableResolver = (name: string) => Promise<string | undefined>;

/**
 * Where a node listens: an http(s) URL, or the configuration variable that holds one, for a URL that is a
 * secret (an API key is part of it). The variable is looked up when the run connects, there is no
 * fallback when it cannot be, and its value stays in the connection (ADR 0032).
 */
export type RpcUrl = string | ConfigurationVariable;

/**
 * A mnemonic, its passphrase or a private key in {@link LocalAccountsUserConfig}. `undefined` is in
 * the type only because that is what `process.env.X` is: an unset or empty secret stops the run, it
 * never means "nothing declared".
 */
export type LocalAccountSecret = string | ConfigurationVariable | undefined;

/**
 * The accounts rocketh holds the keys of and signs for itself (ADR 0019), as a mnemonic or as a list
 * of private keys. A missing `0x` is accepted, as in Hardhat, and so are blanks around a key.
 *
 * The mnemonic form has the options of a Hardhat network's `accounts`, with the same meaning (account
 * `i` is derived at `<path>/<initialIndex + i>`) but a `count` of 10 where Hardhat 3 has 20. Any other
 * option is refused, and so is an English phrase with a word that is not in the BIP-39 list or a wrong
 * checksum: Hardhat ignores both, and either gives other accounts than the ones meant.
 */
export type LocalAccountsUserConfig =
	| {
			readonly mnemonic: LocalAccountSecret;
			/**
			 * The BIP-39 passphrase of the mnemonic (the "25th word"), used as it is, blanks included.
			 * Defaults to `''`, none. Unset or empty in any other way than `''` itself is an error, since
			 * it would give other accounts.
			 */
			readonly passphrase?: LocalAccountSecret;
			/** How many accounts are declared. Defaults to 10. */
			readonly count?: number;
			/** The derivation path the index is appended to. Defaults to `m/44'/60'/0'/0`. */
			readonly path?: string;
			/** The derivation index of account 0. Defaults to 0. */
			readonly initialIndex?: number;
	  }
	| readonly LocalAccountSecret[];

export type ChainUserConfig = {
	/** Where to connect when the run is given no provider. Only a string can end up in the chain's `info`. */
	readonly rpcUrl?: RpcUrl;
	/**
	 * The accounts rocketh signs with here. When declared, a named account given by INDEX (`deployer: 0`)
	 * is the local account at that index, signed by rocketh; otherwise it is the node's
	 * (`eth_accounts`). No other form of named account is affected.
	 *
	 * Read from `chains[<id>]`, then the environment's `overrides`, then `whenForked` on a fork, the
	 * most specific layer that sets it winning WHOLE. A fork reads it from the network it simulates,
	 * so a rehearsal sends as the real accounts (without signing, see `ForkSigning`). `null` means "none
	 * here" and undoes a broader layer; an explicit `undefined` is the same as leaving the key out.
	 */
	readonly localAccounts?: LocalAccountsUserConfig | null;
	/**
	 * What rocketh sends on this chain when a call states no fee option: `'eip1559'` (the
	 * default) or `'legacy'`, for a chain that rejects EIP-1559 transactions. See
	 * `ChainTransactionType`.
	 */
	readonly transactionType?: ChainTransactionType;
	readonly tags?: readonly string[];
	readonly deterministicDeployment?: DeterministicDeploymentInfo;
	readonly info?: ChainInfo;
	readonly pollingInterval?: number;
	readonly properties?: Record<string, JSONTypePlusBigInt>;
	readonly autoImpersonate?: boolean;
	/**
	 * Pay the gas of every transaction an IMPERSONATED account sends, by lending it ETH for that
	 * transaction. Off by default.
	 *
	 * Impersonation (a fork, or a dev node with `autoImpersonate`) lets the node send AS an account
	 * rocketh holds no key for, typically a Safe. That shortcut also makes the account the one
	 * paying for gas, which it never is for real (whoever submits the Safe transaction pays), and a
	 * Safe usually holds no ETH, so the rehearsal fails with "insufficient funds". With this on,
	 * rocketh fills such a transaction's gas limit and fees itself, raises the account's balance by
	 * exactly the most it can cost in gas (`hardhat_setBalance`, which anvil and hardhat both
	 * accept) and, once it is mined, sets it to what it would be had the account paid no gas. Only
	 * gas is lent: value the transaction sends comes from the account's own balance, so a Safe that
	 * cannot afford it fails as it would for real. Only DURING the transaction does the account hold
	 * more than it has, by that transaction's gas budget.
	 *
	 * Accounts rocketh did not impersonate (local keys, node-held accounts) are never touched.
	 * Usually set for forks only, in `environments[<network>].whenForked`.
	 */
	readonly fundImpersonatedAccounts?: boolean;
	/** Policy for an `unsignable` `from` at this chain; see `UnknownSignerPolicy`. */
	readonly onUnknownSigner?: UnknownSignerPolicy;
	readonly autoMine?: boolean;
	readonly confirmationsRequired?: number;
	/**
	 * If true, rocketh moves the deployment records to the environment's `.previous/` folder (or
	 * deletes them, for a store without `archive`) when the recorded genesisHash no longer
	 * matches the chain's genesis, and, on a dev run, when the records were made on another dev
	 * chain id (ADR 0020). Intended for
	 * ephemeral/dev chains that get reset. Defaults to true for the recognised
	 * dev chain ids (1337, 31337); override with `false` to opt out, or `true`
	 * to enable on a custom dev chain.
	 */
	readonly deleteDeploymentsIfDifferentGenesisHash?: boolean;
	/**
	 * Whether rocketh asks for confirmation on this chain: `run` is the one question before the run
	 * (it prints the environment, the chain and the gas prices), `reset` the one before `--reset`
	 * deletes the environment's deployment records. `false` never asks, `true` always asks both, and
	 * an object sets each question, a key it leaves out keeping its default.
	 *
	 * Defaults: a DEV CHAIN asks neither (the node reports 31337, 1337 or an id of the local dev
	 * range that `chains` does not describe, ADR 0020; a dev run on an id of the range reads this from
	 * `chains[31337]`); every other chain asks both. Read from `chains[<id>]`, then the environment's
	 * `overrides`.
	 *
	 * A FORK run reads it from `environments.<name>.whenForked` ALONE (never from `chains[<forked
	 * id>]` or `overrides`, which describe the live chain), over the fork default of asking neither. A
	 * node that does not confirm it is a fork (`anvil_nodeInfo`, `hardhat_metadata`) is not a question:
	 * the run is refused, whatever this says.
	 *
	 * With `--skip-prompts` or `askBeforeProceeding: false`, a run asks for no confirmation, whatever
	 * this says. It can still ask for a keystore's password, which is not a confirmation. `confirm`
	 * never changes the unknown-signer policy (`onUnknownSigner`): a chain that does not ask still
	 * pauses for an account rocketh cannot sign for when a terminal is attached.
	 */
	readonly confirm?: boolean | {readonly run?: boolean; readonly reset?: boolean};
};

export type ChainConfig = {
	readonly tags: readonly string[];
	/** Defaulted to `'eip1559'`. */
	readonly transactionType: ChainTransactionType;
	readonly deterministicDeployment: DeterministicDeploymentInfo;
	readonly info: ChainInfo;
	readonly pollingInterval: number;
	readonly properties: Record<string, JSONTypePlusBigInt>;
	readonly autoImpersonate: boolean;
	/** Defaulted to `false`; see `ChainUserConfig.fundImpersonatedAccounts`. */
	readonly fundImpersonatedAccounts: boolean;
	/**
	 * Left OPTIONAL (unlike `autoImpersonate`, which defaults to `false` here) so the
	 * `'auto'` default has exactly ONE home, `resolveExecutionParams`. Defaulting it
	 * here too would make "no chain-level policy" indistinguishable from "chain-level
	 * policy of `'auto'`" and quietly outrank a future higher-level default.
	 */
	readonly onUnknownSigner?: UnknownSignerPolicy;
	readonly autoMine: boolean;
	readonly confirmationsRequired?: number;
	readonly deleteDeploymentsIfDifferentGenesisHash: boolean;
} & (
	| {
			readonly rpcUrl: RpcUrl;
	  }
	| {
			readonly provider: EIP1193CoreProvider;
	  }
);

/**
 * Whether rocketh SIGNS on a fork run the transactions of the accounts it signs for (`localAccounts`, a
 * private key, a signer protocol returning `signerOnly`), as `environments.<name>.whenForked.signTransactions`.
 *
 * `false`, the default: it does not. The fork node sends them by impersonating the account, with the nonce,
 * gas and fees rocketh would have signed. A fork node such as anvil reports the forked network's chain id,
 * so what is signed for the fork is valid on the live network, for whoever runs the node
 * (`docs/adr/0030-a-fork-run-does-not-sign.md`).
 *
 * To sign is to choose what to do when the fork's chain id is a real one, meaning not a local dev one (31337,
 * 1337, or one of the local dev range that `chains` does not describe): `'refuse'` the run, or `'allow'` it.
 */
export type ForkSigning = false | {readonly onRealChainId: 'refuse' | 'allow'};

export type DeploymentEnvironmentConfig = {
	/**
	 * The chain this environment is on. OPTIONAL, so that an entry may exist only to say where a
	 * fork of this network listens (`whenForked` below): declaring one is then a single line and
	 * does not require looking up a chain id. When it is declared it is both the id the identity
	 * check compares the node against and, on a fork, the second source for the SIMULATED chain id
	 * (`resolveForkDescriptor`).
	 */
	readonly chain?: number;
	readonly scripts?: string | readonly string[];
	readonly overrides?: Omit<ChainUserConfig, 'info'>;
	/**
	 * What differs when the run is a FORK of this network, and nothing else.
	 *
	 * A fork of mainnet is configured LIKE mainnet: it inherits `chains[<this chain>]` and this
	 * entry's `overrides`, and states here only what is true of the fork alone, above all the local
	 * endpoint it listens on. It is the same override bag as `overrides` (an endpoint, tags,
	 * impersonation, deterministic-deployment settings), plus `signTransactions`, layered ON TOP of it
	 * and applied only when the run is a fork, so the order is `chains[<id>]`, then `overrides`, then
	 * this, most specific last (`docs/adr/0014-a-fork-run-simulates-one-chain-and-talks-to-another.md`).
	 *
	 * Declaring it does NOT put a run into fork mode, and the CONDITIONAL name says so: a run is a
	 * fork because of how it was INVOKED, and this key only supplies the overrides once that has
	 * happened. Were the presence of configuration the switch, a user who described their fork once
	 * would find every later run forked.
	 */
	readonly whenForked?: Omit<ChainUserConfig, 'info'> & {
		/** Exists here only: off a fork it means nothing. See `ForkSigning`. */
		readonly signTransactions?: ForkSigning;
	};
};

export type Chains = {
	readonly [id: number]: ChainUserConfig;
};

export type Environments = {
	readonly [name: string]: DeploymentEnvironmentConfig;
};

/**
 * What a caller says when it points rocketh at a node somebody else forked: WHICH network that
 * node is simulating, and its chain id when the caller happens to know it.
 *
 * rocketh ATTACHES to a fork, it does not create one, so nothing here says where to fork FROM or
 * at which block. Those belong to the creation half an in-process engine would need, and this bag
 * is shaped to grow them (ADR 0014).
 */
export type ForkInput = {
	/**
	 * The environment NAME of the network being forked (`'mainnet'`). It is also the deployment
	 * folder the run reads, which is the whole point of forking: BE that network for records.
	 */
	readonly fork: string;
	/**
	 * The forked network's own chain id, when the caller knows it (hardhat-deploy has the forked
	 * network's configuration; core cannot turn a name into an id, since the name-to-chain map
	 * lives on the other side of the dependency edge, in `@rocketh/node`).
	 */
	readonly chainId?: number;
};

/**
 * What the run is SIMULATING, surfaced as `env.network.fork` and absent (falsy) when the run is
 * not a fork at all, which is how every consumer reads it.
 *
 * The two chain identities of a fork run are easy to conflate, so: this describes the SIMULATED
 * chain, the network being forked. The CONNECTED chain, whatever the node itself reports, stays
 * `env.network.chain` and is what a transaction must declare (ADR 0014).
 */
export type ForkDescriptor = {
	/** The name of the network being simulated, as named by whoever started the run. */
	readonly networkName: string;
	/**
	 * The SIMULATED network's chain id, ESTABLISHED rather than assumed: supplied with the fork
	 * input, else declared as `environments[<networkName>].chain`. Absent when neither said, and
	 * deliberately NOT filled in from the provider, whose id is the connected chain's (under
	 * hardhat, the local engine's 31337).
	 */
	readonly chainId?: number;
};

export type SignerProtocolFunction = (protocolString: string) => Promise<Signer>;
export type SignerProtocol = {
	getSigner: SignerProtocolFunction;
};

/**
 * THE EXPORT DATA: what the deployments export writes, and what a config export's `format` function
 * receives. A PUBLISHED format with a listed shape and a stability promise (ADR 0025): the fields of
 * {@link ContractExport}, {@link ExportedDeployments} and {@link ExportedDeploymentsByChain} are not
 * removed, renamed or given a different meaning in any 0.x release.
 *
 * Defined here, in `@rocketh/core`, rather than beside the writer in `@rocketh/node`, because
 * `UserConfig.export[].format` is typed with them and core cannot import from `@rocketh/node` (the
 * dependency runs the other way). `@rocketh/node` and `@rocketh/export` re-export them.
 */

/** One deployment in the export: its address and ABI, and what an indexer or a frontend needs besides. */
export interface ContractExport {
	/** Where the contract is deployed (the record's `address`). */
	address: `0x${string}`;
	/** Its ABI (the record's `abi`: on a proxy, diamond or router record, the merged ABI). */
	abi: Abi;
	/** ABI-encoded constructor arguments; only with `bytecode: true` (`rocketh-export --bytecode`). */
	argsData?: string;
	/** Creation code; only with `bytecode: true` (`rocketh-export --bytecode`). */
	bytecode?: `0x${string}`;
	/** The user data the deploy script attached, as recorded. */
	linkedData?: LinkedData;
	/** The block of the deployment transaction, when one was recorded: where an indexer starts syncing. */
	startBlock?: number;
}

/**
 * One environment's export: what `rocketh-export -e <environment>` writes, and, for the environment
 * the export is written for, what a config export's `format` receives as `context.environment`.
 */
export type ExportedDeployments = {
	/** The chain the environment's records were written on, as the config describes it (no functions). */
	chain: ChainInfo;
	/** The environment's name (its folder under the deployments folder). */
	name: string;
	/** Every deployment of the environment, by deployment name. */
	contracts: {[name: string]: ContractExport};
};

/**
 * Every environment's export, keyed by chain id (decimal, as recorded), then by environment name
 * (ADR 0024): what `rocketh-export --all` writes, and what a config export's `format` receives. Each
 * entry is exactly the {@link ExportedDeployments} of that environment.
 */
export type ExportedDeploymentsByChain = {
	[chainId: string]: {[environmentName: string]: ExportedDeployments};
};

/**
 * What a config export's `format` function receives besides the export data: the environment the
 * export is written for, when there is one.
 */
export type ExportFormatterContext = {
	/**
	 * The environment the export is written FOR: the deploy run's own environment at the end of a run,
	 * the one `rocketh-export -e <environment>` names; `undefined` when none was given (a bare
	 * `rocketh-export`), and at the end of a run whose environment holds no deployment. It is that
	 * environment's entry of the keyed data (the same object), so its chain id is `environment.chain.id`
	 * and its name `environment.name`.
	 *
	 * What a `format` does without it is up to it: write every environment, return `undefined` to leave
	 * the file as it is, or throw (an export failure naming the entry).
	 */
	environment?: ExportedDeployments;
};

/**
 * A config export's `format` function: given every environment's export data (keyed by chain id then
 * environment name) and the environment the export is written for, it returns the file's contents,
 * which are written as they are to each of the entry's paths. It may return a promise, which is
 * awaited.
 *
 * Returning `undefined` writes NOTHING for this call, leaving the previous file untouched: what a
 * file of one environment returns when `context.environment` is `undefined` (a bare
 * `rocketh-export`), so regenerating the other files does not blank it.
 */
export type ExportFormatter = (
	deployments: ExportedDeploymentsByChain,
	context: ExportFormatterContext,
) => string | undefined | Promise<string | undefined>;

/**
 * One entry of `UserConfig.export`: a file a deploy run writes at its end, after every successful run
 * that saved its deployments, under `rocketh` and `hardhat deploy` alike, and that `rocketh-export`
 * writes without deploying (so a file that is not committed is regenerated on a fresh clone), the same
 * file byte for byte. It always covers EVERY environment under the deployments folder: the built-in
 * formats write the keyed object (`rocketh-export --all --out <path>`), and a `format` function
 * receives it, with the environment the export is written for, to write a project's own shape (one
 * environment's file included).
 *
 * Validated when the config is loaded, before any run: a path whose extension is not `.ts`, `.js` or
 * `.json` (without `format`), a `format` that is not a function, a blank `devChainName`, and the
 * removed `all` and `namedExports` fields are refused.
 */
export type ExportUserConfig = {
	/**
	 * The output path(s), whose EXTENSION picks the format: `.ts` a default export `as const`, `.js` a
	 * default export (with its `.d.ts`), `.json` plain JSON. Relative to the working directory.
	 *
	 * With `format`, the extension picks nothing: the formatter's string is written as is, so any
	 * extension is accepted.
	 */
	readonly path: string | readonly string[];
	/** Include each deployment's bytecode, as `rocketh-export --bytecode` does. */
	readonly bytecode?: boolean;
	/**
	 * The name to export a dev chain under, as `rocketh-export --dev-chain-name` does: used exactly as
	 * given, only for a dev folder recorded with an id in the local dev range. Refused when blank.
	 */
	readonly devChainName?: string;
	/**
	 * Write the file with this function instead of a built-in format: it receives every environment's
	 * export data, keyed by chain id then environment name, and the environment the export is written
	 * for ({@link ExportFormatterContext}), and returns the file's contents.
	 */
	readonly format?: ExportFormatter;
};

export type UserConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
> = {
	readonly environments?: Environments;
	readonly chains?: Chains;
	/**
	 * When true, viem's default public RPC endpoint for a chain (e.g.
	 * `https://<id>.rpc.thirdweb.com`) is merged into that chain's
	 * `info.rpcUrls`. Defaults to false: only an RPC url set explicitly in the
	 * config appears in `info.rpcUrls`, so a default/public endpoint is never
	 * baked into serialized chain info (e.g. a frontend export or wallet
	 * "add network" data). Deploying still falls back to viem's default RPC
	 * regardless of this flag (it is provided separately, not via `info`).
	 */
	readonly includeDefaultRPCUrlsInChainInfos?: boolean;
	readonly defaultChainProperties?: Record<string, JSONTypePlusBigInt>;
	readonly deployments?: string;
	readonly scripts?: string | readonly string[];
	readonly accounts?: NamedAccounts;
	readonly data?: Data;
	readonly signerProtocols?: Record<string, SignerProtocolFunction>;
	readonly defaultPollingInterval?: number;
	readonly retry?: RetryConfig;
	/**
	 * Default policy for an `unsignable` `from`, across EVERY chain (see
	 * `UnknownSignerPolicy`). A per-chain `chains[id].onUnknownSigner` overrides it,
	 * and a run-level `ExecutionParams.onUnknownSigner` overrides both.
	 *
	 * Exists so "never prompt me anywhere" is ONE line rather than one per chain
	 * entry. Omitted means the built-in default `'auto'`.
	 */
	readonly onUnknownSigner?: UnknownSignerPolicy;
	/**
	 * Exports written at the end of every successful deploy run that saved its deployments, under
	 * `rocketh` and `hardhat deploy` alike, so a frontend's contracts file is regenerated by the
	 * deployment that changed it with no wrapper. Skipped after a run that threw, on a fork, on a run that
	 * did not save, and when no environment holds a deployment. The command line's `--export` /
	 * `--export-all` ADD to these; they never replace them. `rocketh-export` writes them too, without
	 * deploying (its output flags add to them as well, unless `--only`). See {@link ExportUserConfig}.
	 */
	readonly export?: readonly ExportUserConfig[];
};

export type ResolvedUserConfig<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
> = Omit<UserConfig<NamedAccounts, Data>, 'retry'> & {
	readonly retry: ResolvedRetryConfig;
	readonly deployments: string;
	readonly scripts: readonly string[];
	readonly defaultPollingInterval: number;
};

export type ExecutionParams<Extra extends Record<string, unknown> = Record<string, unknown>> = {
	/** An environment NAME, or a `ForkInput` saying which network a forked node is simulating. */
	environment?: string | ForkInput;
	tags?: string[];
	saveDeployments?: boolean;
	askBeforeProceeding?: boolean;
	reportGasUse?: boolean;
	/** Print the events of each transaction the run sends, by name. Off by default. */
	logEvents?: boolean;
	defaultPollingInterval?: number;
	extra?: Extra;
	provider?: EIP1193CoreProvider;
	config?: ConfigOverrides;
	autoImpersonate?: boolean;
	/** Run-level `fundImpersonatedAccounts` (see `ChainUserConfig`); wins over the chain config. */
	fundImpersonatedAccounts?: boolean;
	/** Run-level policy for an `unsignable` `from`; wins over the chain config. */
	onUnknownSigner?: UnknownSignerPolicy;
	autoMine?: boolean;
	reset?: boolean;
	/**
	 * RUN-LEVEL legacy gas price, in wei, for every transaction this run builds whose call states
	 * no fee option (no `type`, `gasPrice`, `maxFeePerGas` or `maxPriorityFeePerGas`). Such a
	 * call behaves exactly as if it had passed this `gasPrice`: it is sent as a legacy (type 0)
	 * transaction, on any chain.
	 *
	 * Precedence, highest first: the call's own fee options (a call stating ANY of them decides
	 * its whole fee set, and none of the run-level values apply to it), then these run-level
	 * values, then the chain's `transactionType` default.
	 *
	 * Refused at startup together with `maxFeePerGas` or `maxPriorityFeePerGas`, and when it is
	 * not a non-negative integer (a `bigint`).
	 */
	gasPrice?: bigint;
	/**
	 * RUN-LEVEL EIP-1559 max fee per gas, in wei. Applies like `gasPrice` above (only to a call
	 * that states no fee option), and like the per-call field it sends an EIP-1559 (type 2)
	 * transaction even on a chain declared `transactionType: 'legacy'`. May be given without
	 * `maxPriorityFeePerGas`, in which case whoever signs fills the other one.
	 */
	maxFeePerGas?: bigint;
	/** RUN-LEVEL EIP-1559 max priority fee per gas, in wei. See `maxFeePerGas`. */
	maxPriorityFeePerGas?: bigint;
	/**
	 * How this run may ask a human something. Carried HERE, on the run parameters,
	 * rather than only on the executor, so it reaches the environment on every
	 * construction path — including `loadEnvironmentFromStore`, which is how
	 * hardhat-deploy gets an environment and where no executor is in scope (ADR 0007).
	 * This is the road `autoImpersonate` already travels.
	 *
	 * A runtime that supplies one (`@rocketh/node`) may still be unable to ask for
	 * free text, so what matters downstream is the per-CAPABILITY predicate
	 * `env.canPromptForText()`, not the presence of this field.
	 */
	promptExecutor?: PromptExecutor;
	/**
	 * How this run looks up a configuration variable: a secret of `localAccounts`, or an `rpcUrl`. Supplied by
	 * the RUNTIME, since core can read neither files nor the process environment in a browser
	 * (ADR 0002); `@rocketh/node` reads the environment variable of that name, else Hardhat's keystore
	 * (ADR 0027). Carried here for the same reason as `promptExecutor`: to reach every construction path.
	 *
	 * Asked only for a variable the run needs, one at a time and once per name. Without it, a variable
	 * that is needed stops the run.
	 */
	resolveConfigurationVariable?: ConfigurationVariableResolver;
	/**
	 * What a notice calls the accounts `provider` lists (`eth_accounts`), completing "one of". Defaults to
	 * "the node's own accounts". For an entry point whose provider lists others: hardhat-deploy names the
	 * hardhat network that configures them.
	 */
	nodeAccountsName?: string;
	/**
	 * Set when `provider` signs `eth_sendTransaction` itself instead of handing it to the node: what does
	 * so and how to stop it, completing "rocketh does not sign on a fork, and". Such a provider cannot send
	 * without a signature, so a fork run that does not sign (`ForkSigning`) refuses to send through it from
	 * an account rocketh holds the key of. hardhat-deploy sets it for an `http` network with `accounts`.
	 */
	providerSigns?: string;
};

export type {Abi, AbiConstructor, AbiError, AbiEvent, AbiFallback, AbiFunction, AbiReceive};
export type Libraries = {readonly [libraryName: string]: EIP1193Account};

export type GasEstimate = 'infinite' | `${number}`;
export type CreationGasEstimate = {
	readonly codeDepositCost: GasEstimate;
	readonly executionCost: GasEstimate;
	readonly totalCost: GasEstimate;
};

export type GasEstimates = {
	readonly creation?: CreationGasEstimate;
	readonly external?: {
		readonly [signature: string]: GasEstimate;
	};
	readonly internal?: {
		readonly [signature: string]: GasEstimate;
	};
};

export type Storage = {
	readonly astId: number;
	readonly contract: string; // canonical name <path>:<name>
	readonly label: string; // variable name
	readonly offset: number;
	readonly slot: `${number}`; // slot bytes32
	readonly type: string; // "t_mapping(t_uint256,t_struct(Cell)12382_storage)"
};
export type TypeDef = {
	readonly encoding: 'inplace' | string; // TODO
	readonly label: 'address' | 'byte24' | string; // TODO
	readonly numberOfBytes: `${number}`;
	readonly key?: string; // ref to another typedef
	readonly value?: string;
	readonly members?: readonly Storage[];
};

export type DevEventDoc = {
	readonly details?: string;
	readonly params?: {readonly [name: string]: string};
};

export type DevErrorDoc = {
	readonly details?: string; // TODO check if it can exists
	readonly params?: {readonly [name: string]: string};
};

export type DevMethodDoc = {
	readonly details?: string; // TODO check if it can exists
	readonly params?: {readonly [name: string]: string};
	readonly returns?: {
		readonly [key: string | `_${number}`]: string; // description
	};
	// Allow arbitrary `@custom:*` natspec tags (e.g. `@custom:oz-upgrades-unsafe-allow`).
	// See issue #44.
	readonly [key: `@custom:${string}`]: string;
};

export type NoticeUserDoc = {
	readonly notice?: string;
};

export type DevDoc = {
	readonly events?: {
		[signature: string]: DevEventDoc;
	};
	readonly errors?: {
		[signature: string]: readonly DevErrorDoc[];
	};
	readonly methods: {
		[signature: string]: DevMethodDoc;
	};
	readonly kind?: 'dev';
	readonly version?: number;
	readonly title?: string;
	readonly author?: string;
};

export type UserDoc = {
	readonly events?: {
		readonly [signature: string]: NoticeUserDoc;
	};
	readonly errors?: {
		readonly [signature: string]: readonly NoticeUserDoc[];
	};
	readonly kind?: 'user';
	readonly methods: {
		readonly [signature: string]: NoticeUserDoc;
	};
	readonly version?: number;
	readonly notice?: string;
};

export type JSONTypePlusBigInt =
	bigint | string | number | boolean | null | JSONTypePlusBigInt[] | {[key: string]: JSONTypePlusBigInt};
export type LinkedDataProvided = Record<string, JSONTypePlusBigInt>;

export type JSONType = string | number | boolean | null | JSONType[] | {[key: string]: JSONType};
export type LinkedData = Record<string, JSONType>;

export type StorageLayout = {
	readonly storage: readonly Storage[];
	readonly types: {
		readonly [name: string]: TypeDef;
	} | null;
};

export type MinimalDeployment<TAbi extends Abi = Abi> = {
	readonly address: EIP1193Account;
	readonly abi: Narrow<TAbi>;
};

export type Deployment<TAbi extends Abi> = MinimalDeployment<TAbi> & {
	readonly bytecode: EIP1193DATA;
	readonly argsData: EIP1193DATA;
	readonly metadata: string;

	readonly transaction?: {
		readonly hash: EIP1193DATA;
		readonly origin?: EIP1193Account;
		readonly nonce?: EIP1193DATA;
	};
	readonly receipt?: {
		blockHash: EIP1193DATA;
		blockNumber: EIP1193QUANTITY;
		transactionIndex: EIP1193QUANTITY;
	};
	readonly numDeployments?: number;
	/**
	 * On a proxied deployment's `<name>` record (written by `@rocketh/proxy`): the address
	 * of the implementation THIS RECORD DESCRIBES, meaning the one whose `abi` (merged),
	 * `bytecode`, `deployedBytecode` and `metadata` the record carries.
	 *
	 * It is what the run that WROTE the record established (ADR 0012): the implementation
	 * it deployed the proxy with, the one it upgraded the proxy to, or the one it read from
	 * the proxy's EIP-1967 implementation slot when it brought the record in line with the
	 * chain. It is NOT a promise about the chain at the time you read it: a proxy can be
	 * upgraded out of band (by a Safe executing a deferred upgrade, say), and the record
	 * only learns that on the next run that reaches the proxy. Read the slot when you need
	 * the live answer.
	 *
	 * It is also not the same thing as the `<name>_Implementation` record's address, which
	 * is the implementation most recently DEPLOYED. The two differ while an upgrade is
	 * pending, for instance after one was deferred to an unsignable owner: the new
	 * implementation is deployed and recorded, the proxy (and so this field) still points
	 * at the old one.
	 *
	 * Absent on every record that is not a proxy's `<name>` record, and on a proxy record
	 * written by a version of `@rocketh/proxy` that predates the field, until a later
	 * `deployViaProxy` call for that name reads the proxy's slot and rewrites the record
	 * (a call that `upgradeIndex` short-circuits hands the stored record back untouched).
	 */
	readonly implementation?: EIP1193Account;
	readonly libraries?: Libraries;
	readonly linkedData?: LinkedData;
	readonly deployedBytecode?: EIP1193DATA;
	readonly linkReferences?: any; // TODO
	readonly deployedLinkReferences?: any; // TODO
	readonly contractName?: string;
	readonly sourceName?: string; // relative path
	readonly devdoc?: DevDoc;
	readonly evm?: {
		readonly gasEstimates?: GasEstimates | null;
	} & any;
	readonly storageLayout?: StorageLayout;
	readonly userdoc?: UserDoc;
} & Record<string, unknown>;

export type Artifact<TAbi extends Abi = Abi> = {
	readonly abi: TAbi;
	readonly bytecode: EIP1193DATA;
	readonly metadata: string;
	readonly deployedBytecode?: EIP1193DATA;
	readonly linkReferences?: any; // TODO
	readonly deployedLinkReferences?: any; // TODO
	readonly contractName?: string;
	readonly sourceName?: string; // relative path
	readonly devdoc?: DevDoc;
	readonly evm?: {
		readonly gasEstimates?: GasEstimates | null;
	} & any;
	readonly storageLayout?: StorageLayout;
	readonly userdoc?: UserDoc;
};

export type AccountDefinition = EIP1193Account | string | number;

/**
 * A named account: one definition for every network, or a per-network map (environment name,
 * chain id, then `default`). A per-network value of `null` means the account is ABSENT on that
 * network, as in hardhat-deploy v1: the name then has no entry in `namedAccounts` or
 * `namedSigners`, and `ResolvedNamedAccounts` types it as possibly `undefined`. Only an explicit
 * `null` means absent; a network with no entry and no `default` is still refused.
 */
export type AccountType =
	| AccountDefinition
	| {
			[networkOrChainId: string | number]: AccountDefinition | null;
	  };

export type ResolvedAccount = {
	address: EIP1193Account;
} & Signer;

export type UnknownDeployments = Record<string, Deployment<Abi>>;
export type UnknownNamedAccounts = {
	[name: string]: EIP1193Account;
};

export type UnresolvedUnknownNamedAccounts = {
	[name: string]: AccountType;
};

/** `true` when an account definition is a per-network map with at least one `null` value. */
type MayBeAbsentAccount<Def> = Def extends object ? (null extends Def[keyof Def] ? true : false) : false;

/**
 * The resolved address of every named account. A name whose per-network map holds a `null`
 * value may be absent on the current network, so it is an OPTIONAL key (`EIP1193Account |
 * undefined`) and a script must handle `undefined` for it; every other name stays required.
 *
 * It is two mapped types rather than one conditional value type on purpose: a generic
 * `Environment<NamedAccounts>` must stay assignable to `Environment<UnresolvedUnknownNamedAccounts>`,
 * and a deferred conditional value type is not, while an optional key is (an optional property
 * relates to the target's index signature).
 */
export type ResolvedNamedAccounts<T extends UnresolvedUnknownNamedAccounts> = {
	[Property in keyof T as MayBeAbsentAccount<T[Property]> extends true ? never : Property]: EIP1193Account;
} & {
	[Property in keyof T as MayBeAbsentAccount<T[Property]> extends true ? Property : never]?: EIP1193Account;
};

export type DataType<T> = {
	[networkOrChainId: string | number]: T;
};

export type UnknownData = {
	[name: string]: unknown;
};

export type UnresolvedNetworkSpecificData = {
	[name: string]: DataType<unknown>;
};

export type ResolvedNetworkSpecificData<T extends UnresolvedNetworkSpecificData> = {
	[Property in keyof T]: T[Property] extends DataType<infer U> ? U : never;
};

export type Signer =
	| {type: 'signerOnly'; signer: EIP1193SignerProvider}
	| {type: 'remote'; signer: EIP1193CoreProvider}
	| {type: 'wallet'; signer: EIP1193WalletProvider};

/**
 * Whether rocketh can actually sign a transaction for an address, and how.
 *
 * Derived from the resolved `Signer` variant plus node state, in this precedence:
 * `local` > `node` > `impersonated` > `unsignable`.
 *
 * - `local` — the resolved signer is `signerOnly` OR `wallet`; a signature is
 *   produced without the node's help. `signerOnly` is what the `privateKey`
 *   protocol and hardware/remote signer protocols return. `wallet` is an
 *   external wallet provider and is currently never constructed in this repo.
 * - `node` — the resolved signer is `remote` and the address is present in
 *   `eth_accounts` (the node holds the key).
 * - `impersonated` — the resolved signer is `remote`, the address is absent
 *   from `eth_accounts`, and auto-impersonation succeeded for it.
 * - `unsignable` — none of the above (an address never seen during setup, or a
 *   named account with a `remote` signer that neither the node holds nor
 *   impersonation could take on).
 */
export type Signability = 'local' | 'node' | 'impersonated' | 'unsignable';

/**
 * What rocketh does when a transaction's `from` is still `unsignable` after
 * auto-impersonation ran (see ADR 0006).
 *
 * - `throw` — surface an `UnknownSignerError` carrying the transaction a human
 *   or multisig must execute out-of-band.
 * - `ask` — PAUSE and resolve interactively: present the transaction, let the
 *   human execute it out-of-band (on their Safe) and paste back the resulting
 *   transaction hash, then continue the run with that transaction. Requires the
 *   run to be able to ask a human for text (`env.canPromptForText()`); where it
 *   cannot, `ask` degrades to `throw`. CAPABILITY IS A CEILING: asking for `ask`
 *   can never make a run interactive that has no way to reach a human, which is
 *   what keeps CI un-hangable even when a script hardcodes the value.
 * - `auto` — the default, and CAPABILITY-AWARE: it resolves to `ask` when a text
 *   prompt is available for the run and to `throw` when it is not.
 *
 * This is a POLICY, deliberately orthogonal to `autoImpersonate`, which is a
 * NODE CAPABILITY switch that runs BEFORE the seam: if impersonation resolved
 * the account, the account is signable and no policy is consulted. There is
 * therefore no `'impersonate'` value here — that would conflate "can this node
 * fake signatures?" with "what should happen when we genuinely cannot sign?".
 */
export type UnknownSignerPolicy = 'throw' | 'ask' | 'auto';

/**
 * A scoped override of the resolved `onUnknownSigner` policy, pushed on the
 * environment for the duration of one action (this is what
 * `@rocketh/unknown-signer`'s `catchUnknownSigner` does).
 *
 * It is an OBJECT rather than a bare policy string so a later slice can carry
 * extra per-scope fields (e.g. what to do with a prompt's answer) without
 * re-cutting the seam.
 *
 * A frame forces `throw` over `ask`, NEVER over impersonation: it is read only
 * inside the seam's `unsignable` branch, so a signable account broadcasts
 * identically whether or not a frame is pushed (ADR 0006).
 */
export type UnknownSignerPolicyFrame = {
	readonly policy: UnknownSignerPolicy;
};

/** The signer of every named account; `undefined` where the account itself may be absent. */
export type ResolvedNamedSigners<T extends {[name: string]: EIP1193Account | undefined}> = {
	[Property in keyof T]: undefined extends T[Property] ? Signer | undefined : Signer;
};

export type UnknownDeploymentsAcrossNetworks = Record<string, UnknownDeployments>;

export type ResolvedExecutionParams<Extra extends Record<string, unknown> = Record<string, unknown>> = {
	readonly environment: {
		readonly name: string;
		readonly tags: readonly string[];
		/** What this run simulates, or absent when it is not a fork. See `ForkDescriptor`. */
		readonly fork?: ForkDescriptor;
		readonly deterministicDeployment: DeterministicDeploymentInfo;
		readonly autoImpersonate?: boolean;
		/** Resolved as: execution param > chain config (of the SIMULATED network on a fork) > `false`. */
		readonly fundImpersonatedAccounts: boolean;
		/** Resolved as: execution param > chain config > `'auto'`. */
		readonly onUnknownSigner: UnknownSignerPolicy;
		readonly confirmationsRequired?: number;
		readonly autoMine: boolean;
		readonly deleteDeploymentsIfDifferentGenesisHash: boolean;
		/** From the chain config of the SIMULATED network, defaulted to `'eip1559'`. */
		readonly transactionType: ChainTransactionType;
		/**
		 * The local accounts declared for this run and WHERE in the config, absent when none are. It
		 * holds secrets: it stays here and is never copied onto `Environment`.
		 */
		readonly localAccounts?: {readonly declaredIn: string; readonly value: LocalAccountsUserConfig};
		/** On a FORK run only, validated and defaulted to `false`. See `ForkSigning`. */
		readonly signTransactions?: ForkSigning;
	};
	/** The CONNECTED chain, as surfaced on `Environment['network']['chain']`. See there. */
	readonly chain: ChainInfo;
	readonly tags: readonly string[];
	readonly saveDeployments: boolean;
	readonly reset: boolean;
	/**
	 * Whether to ask before the run (the environment, the chain, the gas prices). Resolved from
	 * `ExecutionParams.askBeforeProceeding` (false: ask nothing), the chain's `confirm` and its
	 * default (a dev chain does not ask; every other chain does).
	 *
	 * On a FORK run it is what `environments.<name>.whenForked.confirm` asks for, `false` by default.
	 */
	readonly askBeforeRun: boolean;
	/** Whether to ask before `reset` deletes the records; resolved as `askBeforeRun` is. */
	readonly askBeforeReset: boolean;
	readonly reportGasUse: boolean;
	readonly logEvents: boolean;
	readonly pollingInterval: number;
	readonly extra?: Extra;
	readonly provider: EIP1193CoreProvider;
	readonly scripts: readonly string[];
	/** Passed through verbatim from `ExecutionParams.promptExecutor` (see there). */
	readonly promptExecutor?: PromptExecutor;
	/** Passed through verbatim from `ExecutionParams.resolveConfigurationVariable` (see there). */
	readonly resolveConfigurationVariable?: ConfigurationVariableResolver;
	/** Passed through verbatim from `ExecutionParams.nodeAccountsName` (see there). */
	readonly nodeAccountsName?: string;
	/** Passed through verbatim from `ExecutionParams.providerSigns` (see there). */
	readonly providerSigns?: string;
	/** Run-level fee default, validated; see `ExecutionParams.gasPrice`. */
	readonly gasPrice?: bigint;
	/** Run-level fee default, validated; see `ExecutionParams.maxFeePerGas`. */
	readonly maxFeePerGas?: bigint;
	/** Run-level fee default, validated; see `ExecutionParams.maxPriorityFeePerGas`. */
	readonly maxPriorityFeePerGas?: bigint;
};

export type TransactionToBroadcast =
	{type: 'object'; data: EIP1193TransactionData} | {type: 'raw'; from: `0x${string}`; raw: `0x${string}`};

/**
 * ONE TRANSACTION A RUN BROADCAST, as remembered by that run (see
 * `Environment['capturedTransactions']`).
 *
 * It holds the INTENT plus who sent it, and nothing else. Deliberately absent: gas,
 * fees, nonce, hash and receipt (recording them invites a consumer to replay them, and
 * nobody wants the fee market of the moment the run happened), and any account NAME (the
 * address is what a Safe consumer proposes to and what a replay pranks, while a name is a
 * join over config any consumer can redo from the address, and is ambiguous where several
 * named accounts resolve to one address). The rule behind both: capture what cannot be
 * RECOMPUTED, omit what can.
 *
 * The two arms MIRROR `TransactionToBroadcast`, which is what the choke point receives,
 * down to the spelling of the `type` discriminant:
 *
 * - `intent`: rocketh COMPOSED this transaction. Intent rather than the signed payload is
 *   a decision, not a shortcut: a signature commits to a nonce, so a signed transaction can
 *   only ever be replayed by that sender at that nonce, while an intent replays at any
 *   nonce, under any prank, in any order. It is also the ONLY thing that exists for an
 *   impersonated sender, since the node fabricates the sender and no signed payload is
 *   produced anywhere.
 * - `raw`: rocketh merely RELAYED an already-signed transaction (`@rocketh/deploy` relays
 *   the Nick's-method deterministic-deployment factory transaction whenever the factory is
 *   absent). No intent exists to record: the canonical factory address derives from that
 *   exact sender and nonce, so replaying it as an intent from another sender would land the
 *   factory somewhere else. It is designed to be replayed verbatim by anyone, so it is
 *   captured as itself.
 *
 * `signability` is on the INTENT arm ONLY, and that is a correction rather than an
 * omission. `addressSignability` reports `'unsignable'` for any address it never saw during
 * setup, and a raw relayer is not a run account, so a raw entry would be labelled
 * `unsignable`, which this system reads as "a human already sent it out of band, do not
 * replay it", of the one entry that MUST be replayed on every fresh node. A raw relay has
 * no signer question: rocketh holds no signer for it and never asked for one.
 *
 * Every optional field is ABSENT rather than `null` or `'0x'` when the transaction did not
 * carry it: a deployment has no `to`, and the deterministic-factory funding transfer
 * genuinely has no `data`. `value` is the 0x QUANTITY the choke point saw, never a bigint,
 * so the list stays serialisable by a plain `JSON.stringify`. `from` is kept as the
 * transaction carried it (a user-facing VALUE), not as the lowercased lookup key.
 */
export type CapturedTransaction = {from: `0x${string}`} & (
	| {
			type: 'intent';
			to?: `0x${string}`;
			value?: `0x${string}`;
			data?: `0x${string}`;
			signability: Signability;
	  }
	| {type: 'raw'; raw: `0x${string}`}
);

export interface Environment<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	Deployments extends UnknownDeployments = UnknownDeployments,
	Extra extends Record<string, unknown> = Record<string, unknown>,
> {
	readonly name: string;
	readonly context: {
		readonly saveDeployments: boolean;
		readonly autoMine: boolean;
		readonly retry: ResolvedRetryConfig;
	};
	readonly tags: {readonly [tag: string]: boolean};
	readonly network: {
		/**
		 * The CONNECTED chain: what this run is talking to. Its `id` is the id the NODE reported,
		 * which is also the `chainId` every transaction rocketh builds declares, because a locally
		 * signed transaction commits to that value and the node rejects any other (ADR 0014).
		 *
		 * On a FORK that is deliberately NOT the network being simulated: only the id follows the
		 * node, while the rest of the description (the name, above all the `rpcUrls`) keeps
		 * describing the local fork node. What the run SIMULATES is `network.fork`, and that is
		 * what configuration, deployment records and semantics follow.
		 */
		readonly chain: Chain;
		readonly provider: TransactionHashTracker;
		/**
		 * The network this run is a fork OF, or absent when it is not a fork. Truthy exactly when
		 * the run is one, so `if (env.network.fork)` reads as it always has.
		 */
		readonly fork?: ForkDescriptor;
		readonly deterministicDeployment: DeterministicDeploymentInfo;
		/**
		 * What a transaction rocketh builds is sent as when the call states no fee option (see
		 * `ChainTransactionType`). Read by `@rocketh/deploy` and `@rocketh/read-execute`, which
		 * treat an absent value as `'eip1559'` so an environment built by an older `rocketh` still
		 * behaves as it always did.
		 */
		readonly transactionType: ChainTransactionType;
		/**
		 * The RUN-LEVEL legacy gas price (`ExecutionParams.gasPrice`, e.g. `--gas-price`), NOT the
		 * chain's current gas price: absent unless the run set it. A call that states no fee option
		 * is sent as if it had passed it. Precedence, highest first: the call's own fee options (a
		 * call stating any of them decides its whole fee set), then the run-level values, then
		 * `transactionType`.
		 */
		readonly gasPrice?: bigint;
		/** The RUN-LEVEL EIP-1559 max fee per gas (`ExecutionParams.maxFeePerGas`); see `gasPrice`. */
		readonly maxFeePerGas?: bigint;
		/**
		 * The RUN-LEVEL EIP-1559 max priority fee per gas (`ExecutionParams.maxPriorityFeePerGas`);
		 * see `gasPrice`.
		 */
		readonly maxPriorityFeePerGas?: bigint;
	};
	readonly deployments: Deployments;
	/**
	 * Every transaction THIS RUN broadcast, in the true order it broadcast them (see
	 * `CapturedTransaction`).
	 *
	 * It sits here, alongside `deployments` and `tags`, because the environment IS what a run
	 * returns: a caller that ran the deployment in process reads the list off it with no file
	 * and no path agreed in advance. Accumulated at the single broadcast choke point, so no
	 * send path can escape it, and UNCONDITIONALLY: capture is not a fork feature, and the
	 * consumer filters.
	 *
	 * ORDERING IS THE ONLY PROMISE. rocketh does not group, does not batch and never decides
	 * what belongs in one proposal: a consumer segments the list itself, watching
	 * `signability` (and `from`) change between consecutive entries. That keeps rocketh from
	 * ever having to be CORRECT about segmentation, only honest about ordering. Capture
	 * happens on the SUCCESS path of each arm, so for broadcasts issued concurrently the order
	 * is the one the run OBSERVED them complete in.
	 *
	 * It is what the run DID, not what it still owes: a transaction DEFERRED under the `throw`
	 * policy never happened and produces no entry, while one resolved through `ask` DID happen
	 * (a human executed it out of band) and is captured with `signability: 'unsignable'`. The
	 * one thing it does not cover is transactions a PREVIOUS run broadcast and this one merely
	 * adopted through pending-transaction recovery: those never passed this run's choke point.
	 */
	readonly capturedTransactions: readonly CapturedTransaction[];
	readonly namedAccounts: ResolvedNamedAccounts<NamedAccounts>;
	readonly data: ResolvedNetworkSpecificData<Data>;
	readonly namedSigners: ResolvedNamedSigners<ResolvedNamedAccounts<NamedAccounts>>;
	readonly unnamedAccounts: EIP1193Account[];
	// unnamedSigners: {type: 'remote'; signer: EIP1193CoreProvider}[];
	/**
	 * Signers indexed by address. The keys are always LOWERCASE, so index it with a lowercased
	 * address (`resolveAccount` already returns one). The address VALUES exposed by
	 * `namedAccounts`/`unnamedAccounts` are left as resolved and may be checksummed.
	 */
	readonly addressSigners: {[name: `0x${string}`]: Signer};
	/**
	 * Signability indexed by address, computed after auto-impersonation runs.
	 * The keys are always LOWERCASE, matching `addressSigners`. Looking up an
	 * address that was never seen during setup returns `'unsignable'` rather than
	 * `undefined`, so callers never have to handle a third case.
	 */
	readonly addressSignability: {[address: `0x${string}`]: Signability};

	/**
	 * Run `action` with a policy frame that overrides the resolved `onUnknownSigner`
	 * for its duration. `@rocketh/unknown-signer` calls this (it depends on
	 * `@rocketh/core` only, which is why it is typed here rather than left as an
	 * untyped environment internal).
	 *
	 * A frame changes what happens to an `unsignable` account ONLY. It never turns
	 * a `local` / `node` / `impersonated` account into a throw: the frame is
	 * consulted INSIDE the unsignable branch of the seam (ADR 0006).
	 *
	 * ONE VERB, NOT TWO. This used to be `pushUnknownSignerPolicy` /
	 * `popUnknownSignerPolicy`, and two independent verbs can only ever be
	 * implemented by ambient mutable state: the caller owned the `try`/`finally`, so
	 * forgetting it stranded a frame over the rest of the run, and the frame stack
	 * was part of the published contract rather than an implementation detail.
	 * Scoping the action instead makes a stranded frame unrepresentable and leaves
	 * HOW the scope is stored up to the environment.
	 *
	 * That freedom is the point. The current implementation is a stack, which is
	 * DYNAMIC SCOPE over a sequential run: `Promise.all` of two actions inside one
	 * scope leaks the frame between them, in both directions (ADR 0006). Fixing that
	 * needs the scope to follow the async causal chain instead
	 * (`AsyncLocalStorage` on Node, `AsyncContext` when it ships for browsers), and
	 * with this signature that is a change of implementation behind one method
	 * rather than another change to this interface.
	 */
	runUnderUnknownSignerPolicy<T>(frame: UnknownSignerPolicyFrame, action: () => Promise<T>): Promise<T>;

	/**
	 * Record a deployment under `name`.
	 *
	 * `numDeployments` counts how many times the RECORD changed, whether rocketh made
	 * the change or merely observed it. An upgrade performed by a Safe out-of-band and
	 * picked up on the next run counts exactly like one rocketh sent itself, because
	 * from the record's point of view the same thing happened.
	 *
	 * `considerItAsFreshDeployment` ASSERTS the count is 1. It is not "save without
	 * incrementing": it declares that this address holds a contract deployed once, of
	 * which this is the first record. Use it when recording something that already
	 * existed on chain (a CREATE3 address that already holds the right code), and NOT
	 * to refresh a record whose history you want to keep, because it will erase it.
	 *
	 * `keepNumDeployments` is that refresh: it rewrites the record and carries the stored
	 * count over unchanged (1 when there is no stored record). Use it ONLY when nothing
	 * changed on chain and the record merely gains a field it was missing, such as a
	 * proxy record written before `implementation` was recorded. Counting such a rewrite
	 * would tell `upgradeIndex` (which reads the count as the number of upgrade steps
	 * run) that a step ran when none did. Combining it with `considerItAsFreshDeployment`
	 * is refused, because the two assert different counts.
	 */
	save<TAbi extends Abi = Abi>(
		name: string,
		deployment: Deployment<TAbi>,
		options?: {considerItAsFreshDeployment?: boolean; keepNumDeployments?: boolean},
	): Promise<Deployment<TAbi>>;
	/**
	 * Broadcast a transaction that is not a contract deployment (`execute`, `executeByName`
	 * and `tx` all funnel here).
	 *
	 * `options.contract` is the ORIGIN metadata of a contract call: pass it when the
	 * transaction encodes a function call, so an `UnknownSignerError` raised for an
	 * unsignable `from` can name the function the user must execute out-of-band rather
	 * than showing only an address. Leave it out for a plain transaction, a value
	 * transfer or a deploy — there is no function to name. It carries no `name`: the
	 * deployment name is resolved at the throw site from the deployment records at `to`
	 * (by name only, without merging their ABIs), so callers never have to look it up
	 * (ADR 0006). It MAY carry `abi`, the called function's ABI entry, which only the call
	 * site knows reliably.
	 *
	 * `options.abi` is the ABI to decode a revert with, should the transaction be mined but
	 * revert: pass the called contract's full ABI when the call site knows it. Its errors are
	 * tried first, then those of the deployment records at `to`, then `Error(string)` and
	 * `Panic(uint256)`. It is what lets a call to a contract the environment has no record of
	 * report its custom error.
	 */
	broadcastExecution(
		transaction: TransactionToBroadcast,
		options?: {message?: string; contract?: Omit<UnknownSignerContractCall, 'name'>; abi?: Abi},
	): Promise<EIP1193TransactionReceipt>;
	broadcastDeployment<TAbi extends Abi = Abi>(
		name: string,
		transaction: TransactionToBroadcast,
		partialDeployment: PartialDeployment<TAbi>,
		options?: {message?: string; expectedAddress?: `0x${string}`},
	): Promise<Deployment<TAbi>>;
	get<TAbi extends Abi>(name: string): Deployment<TAbi>;
	getOrNull<TAbi extends Abi>(name: string): Deployment<TAbi> | null;
	fromAddressToNamedABI<TAbi extends Abi>(address: Address): {mergedABI: TAbi; names: string[]};
	fromAddressToNamedABIOrNull<TAbi extends Abi>(address: Address): {mergedABI: TAbi; names: string[]} | null;
	/**
	 * Whether this run can ask a human for free TEXT (e.g. "paste the transaction
	 * hash you executed on your Safe").
	 *
	 * Per-CAPABILITY, never per-executor: it is true only when the run's
	 * `PromptExecutor` actually implements `promptText`. `@rocketh/web`'s prompt
	 * exists but returns `{proceed: true}` without asking anyone, so presence proves
	 * nothing (ADR 0007). Capability is a CEILING: a policy or a per-call override
	 * may narrow what is done, but can never ask a human where this reports false.
	 */
	canPromptForText(): boolean;
	showMessage(message: string): void;
	showProgress(message?: string): ProgressIndicator;
	resolveAccountOrUndefined(account: string | EIP1193Account): `0x${string}` | undefined;
	resolveAccount(account: string | EIP1193Account): `0x${string}`;
	hasMigrationBeenDone(id: string): boolean;
	readonly extra?: Extra;
}

export type DeploymentConstruction<TAbi extends Abi> = Omit<
	DeployContractParameters<TAbi>,
	'bytecode' | 'account' | 'abi' | 'chain'
> & {account: string | EIP1193Account; artifact: Artifact<TAbi>};

export type PartialDeployment<TAbi extends Abi = Abi> = Artifact<TAbi> & {
	argsData: EIP1193DATA;
	libraries?: Libraries;
	linkedData?: LinkedData;
};

export type PendingDeployment<TAbi extends Abi = Abi> = {
	type: 'deployment';
	name: string;
	transaction: {
		hash: `0x${string}`;
		nonce?: `0x${string}`;
		origin?: `0x${string}`;
	};
	partialDeployment: PartialDeployment<TAbi>;
	expectedAddress?: `0x${string}`; // TODO we could make that a event specification so we can get address from factory event
};

export type PendingExecution = {
	type: 'execution';
	description?: string;
	transaction: {
		hash: `0x${string}`;
		nonce?: `0x${string}`;
		origin?: `0x${string}`;
	};
};

export type PendingTransaction = PendingDeployment | PendingExecution;

export type DeploymentStore = {
	listFiles(deploymentsFolder: string, environmentName: string, filter?: (name: string) => boolean): Promise<string[]>;
	deleteAll(deploymentsFolder: string, environmentName: string): Promise<void>;
	/**
	 * OPTIONAL. Move every record of an environment (files and folders such as `solcInputs`,
	 * dot-files included) into its subfolder `archiveName`, REPLACING whatever that subfolder held,
	 * so only the last archive is kept and archives never nest. Does nothing when the environment
	 * has no folder.
	 *
	 * Used when a dev chain was reset or restarted with a new chain id: the previous records are
	 * moved aside instead of deleted, so an unexpected reset can be undone by hand
	 * (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`). A store without it gets today's
	 * `deleteAll` instead, and the notice says nothing was kept.
	 */
	archive?(deploymentsFolder: string, environmentName: string, archiveName: string): Promise<void>;
	hasFile(deploymentsFolder: string, environmentName: string, name: string): Promise<boolean>;
	writeFile(deploymentsFolder: string, environmentName: string, name: string, content: string): Promise<void>;
	writeFileWithChainInfo(
		chainInfo: {chainId: string; genesisHash?: string},
		deploymentsFolder: string,
		environmentName: string,
		name: string,
		content: string,
	): Promise<void>;
	readFile(deploymentsFolder: string, environmentName: string, name: string): Promise<string>;
	deleteFile(deploymentsFolder: string, environmentName: string, name: string): Promise<void>;
};

export type ModuleObject<
	NamedAccounts extends UnresolvedUnknownNamedAccounts = UnresolvedUnknownNamedAccounts,
	Data extends UnresolvedNetworkSpecificData = UnresolvedNetworkSpecificData,
	ArgumentsType = undefined,
> = {id: string; module: DeployScriptModule<NamedAccounts, Data, ArgumentsType>};

export type PromptAnswer = {
	proceed: boolean;
};

/**
 * What asking a human for free TEXT can yield: the text they typed, or the fact
 * that they aborted (Ctrl-C, or a runtime that gave up). A caller must handle
 * both; there is deliberately no "undefined means cancelled" convention, which is
 * the shape that hides mistakes.
 *
 * This is a GENERIC text primitive, so it does not judge the text: an EMPTY string
 * is a VALUE (`{value: ''}`), NOT a cancellation. Only the caller knows what its
 * prompt makes sense to receive, so the caller VALIDATES: a resolver asking for a
 * transaction hash must reject `''` (and anything else malformed) itself, and
 * decide whether that means re-ask, abort or defer.
 */
export type TextPromptAnswer = {value: string} | {cancelled: true};

/**
 * What asking a human for free TEXT looks like on the wire.
 *
 * `initial` is a HINT, not a contract: an implementation that has no way to offer a
 * starting value ignores it and the caller still works, which is what keeps the field
 * safe to add to an interface every runtime implements. The caller therefore may not
 * assume the answer came back pre-filled — it re-reads whatever the human submitted,
 * exactly as it would without the hint.
 *
 * It exists so a re-ask does not throw away what the human already typed: the
 * interactive unknown-signer resolver re-asks a hash the node could not find with that
 * hash offered back, so a truncated paste or a dropped character costs an edit rather
 * than a re-run.
 */
export type TextPromptRequest = {
	type: 'text';
	name: string;
	message: string;
	/** A starting value to offer the human, e.g. the answer they gave to the same question a moment ago. */
	initial?: string;
};

/** What asking a human for a SECRET (a password) looks like. */
export type SecretPromptRequest = {
	type: 'secret';
	name: string;
	message: string;
};

export interface PromptExecutor {
	prompt(request: {type: 'confirm'; name: string; message: string}): Promise<PromptAnswer>;
	/**
	 * Ask a human for free TEXT (e.g. "paste the transaction hash").
	 *
	 * OPTIONAL, and its ABSENCE IS the capability signal: a runtime that cannot
	 * sensibly ask a human to type a hash (the browser) simply does not implement it
	 * (ADR 0007). Never infer the ability from the mere presence of a
	 * `PromptExecutor`: `@rocketh/web` ships one whose confirm auto-proceeds without
	 * asking anyone. Check `env.canPromptForText()` instead.
	 */
	promptText?(request: TextPromptRequest): Promise<TextPromptAnswer>;
	/**
	 * Ask a human for a SECRET, showing nothing of what they type.
	 *
	 * OPTIONAL for the same reason as `promptText`: its absence says that nobody can be asked. A
	 * runtime must not fall back to `promptText`, which shows the answer.
	 */
	promptSecret?(request: SecretPromptRequest): Promise<TextPromptAnswer>;
	exit(): void;
}
