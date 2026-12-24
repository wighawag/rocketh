import type {EIP1193SignerProvider} from 'eip-1193';
import {bytesToHex, serializeTransaction, type TransactionSerializable, type TypedDataDefinition} from 'viem';
import {hdKeyToAccount, mnemonicToAccount, privateKeyToAccount} from 'viem/accounts';
import {unusableEnglishPhrase} from './english-phrase.js';
import type {ConfigurationVariableResolver, LocalAccountsUserConfig, Signer} from '../types.js';
import {createSecretReader, type SecretReader} from './configuration-variable.js';
import {
	rememberLocalSigner,
	signableTransaction,
	type SignableTransaction,
	type WireTransaction,
} from './signable-transaction.js';

/**
 * LOCAL SIGNING: the accounts rocketh holds the key of and signs for itself
 * (`docs/adr/0019-an-index-names-the-environments-account-and-rocketh-signs-for-it.md`).
 *
 * IMPORT THIS MODULE DYNAMICALLY ONLY, from the branch that has a key to resolve. It is what brings
 * viem's signing code in, and a web app that never gives rocketh a key must not carry it. The import
 * has to target this module rather than `viem/accounts`: a dynamically imported barrel is not
 * tree-shaken, so that would cost the whole namespace. `test/local-private-key.test.ts` checks both.
 */

type LocalAccount = Pick<
	ReturnType<typeof privateKeyToAccount>,
	'address' | 'signTransaction' | 'signMessage' | 'signTypedData'
>;

function bigintOf(value: `0x${string}` | undefined): bigint | undefined {
	return value === undefined ? undefined : BigInt(value);
}

function numberOf(value: `0x${string}` | undefined): number | undefined {
	return value === undefined ? undefined : Number(value);
}

/** `transaction` as viem takes it. */
function serializable(transaction: SignableTransaction): TransactionSerializable {
	const common = {
		to: transaction.to,
		data: transaction.data,
		value: bigintOf(transaction.value),
		nonce: numberOf(transaction.nonce),
		gas: bigintOf(transaction.gas),
	};
	switch (transaction.type) {
		case '0x0':
			return {
				type: 'legacy',
				...common,
				gasPrice: bigintOf(transaction.gasPrice),
				...(transaction.chainId === undefined ? {} : {chainId: Number(transaction.chainId)}),
			};
		case '0x1':
			return {
				type: 'eip2930',
				...common,
				chainId: Number(transaction.chainId),
				accessList: transaction.accessList,
				gasPrice: bigintOf(transaction.gasPrice),
			};
		case '0x2':
			return {
				type: 'eip1559',
				...common,
				chainId: Number(transaction.chainId),
				accessList: transaction.accessList,
				maxFeePerGas: bigintOf(transaction.maxFeePerGas),
				maxPriorityFeePerGas: bigintOf(transaction.maxPriorityFeePerGas),
			};
	}
}

/**
 * Everything signing does before the signature. viem serializes the transaction to sign it, and refuses
 * there what it finds wrong in it (an address with a bad checksum, a tip above the fee cap).
 */
function unsignedTransaction(wireTransaction: WireTransaction): SignableTransaction {
	const transaction = signableTransaction(wireTransaction);
	serializeTransaction(serializable(transaction));
	return transaction;
}

/**
 * An EIP-1193 signer over one local account. The broadcast path asks it for `eth_accounts` and
 * `eth_signTransaction` only; the message methods are for deploy scripts, which reach it as
 * `env.namedSigners.<name>.signer` (to sign a permit, say).
 */
function signerFor(account: LocalAccount): EIP1193SignerProvider {
	function assertOwn(address: unknown): void {
		if (typeof address !== 'string' || address.toLowerCase() !== account.address.toLowerCase()) {
			throw new Error(`this signer (${account.address}) holds no key for ${String(address)}`);
		}
	}
	const request = async (args: {method: string; params?: any}): Promise<unknown> => {
		const params: any[] = args.params ?? [];
		switch (args.method) {
			case 'eth_accounts':
				return [account.address];
			case 'eth_signTransaction':
				assertOwn(params[0]?.from);
				return account.signTransaction(serializable(signableTransaction(params[0])));
			case 'eth_sign':
				assertOwn(params[0]);
				return account.signMessage({message: {raw: params[1]}});
			case 'personal_sign':
				// the reverse order of `eth_sign`
				assertOwn(params[1]);
				return account.signMessage({message: {raw: params[0]}});
			case 'eth_signTypedData_v4': {
				assertOwn(params[0]);
				const typedData = typeof params[1] === 'string' ? JSON.parse(params[1]) : params[1];
				return account.signTypedData(typedData as TypedDataDefinition);
			}
			default:
				throw new Error(`rocketh's local signer does not support the method "${args.method}"`);
		}
	};
	return rememberLocalSigner({request}, unsignedTransaction) as unknown as EIP1193SignerProvider;
}

type MnemonicDeclaration = Exclude<LocalAccountsUserConfig, readonly unknown[]>;

type LocalSigner = Extract<Signer, {type: 'signerOnly'}>;

/**
 * No message here quotes the value: it is almost certainly a real key (wallets export them without
 * the `0x`, the commonest mistake), and an error reaches terminals and public CI logs.
 */
function accountOfPrivateKey(key: string): LocalAccount {
	if (!key.startsWith('0x')) {
		throw new Error(
			`Private key must start with 0x (got a value of ${key.length} characters that does not; it is not shown).`,
		);
	}
	if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
		throw new Error(
			`Private key must be 0x followed by 64 hex digits (got a value of ${key.length} characters; it is not shown).`,
		);
	}
	try {
		return privateKeyToAccount(key as `0x${string}`);
	} catch {
		// Not a cause: the library's message may describe the value.
		throw new Error(`Private key is not a valid secp256k1 key (it is not shown).`);
	}
}

/** The built-in `privateKey:<key>` protocol, used when the config registers none of its own. */
export async function localPrivateKey(protocolString: string): Promise<LocalSigner> {
	const account = accountOfPrivateKey(protocolString.slice(protocolString.indexOf(':') + 1));
	return {type: 'signerOnly', signer: signerFor(account)};
}

/** The local accounts an environment declares, addressable by index. */
export type LocalAccounts = {
	readonly count: number;
	/** The account at `index`, which must be an integer from 0 to `count - 1`. */
	at(index: number): LocalSigner & {address: `0x${string}`};
	/** The private key of that account, for a node that has to hold it. Never show it. */
	privateKeyAt(index: number): `0x${string}`;
};

/**
 * Why a `localAccounts` declaration cannot be used. `problem` is a sentence fragment to show, and
 * never quotes a value: any field of a mistaken declaration may be holding the secret.
 */
export type LocalAccountsFailure = {
	readonly reason:
		| 'empty-local-account-secret'
		| 'configuration-variable-not-found'
		| 'configuration-variable-unreadable'
		| 'invalid-local-accounts';
	readonly problem: string;
};

// The path anvil, Hardhat and `@webevm/devnode` default to, so that an index is the same address there.
// The count is anvil's and devnode's (Hardhat 3 declares 20).
const DEFAULT_COUNT = 10;
const DEFAULT_PATH = `m/44'/60'/0'/0`;

/** Every option of the mnemonic form; the type checks that none is missing. */
const MNEMONIC_OPTIONS = Object.keys({
	mnemonic: true,
	passphrase: true,
	count: true,
	path: true,
	initialIndex: true,
} satisfies Record<keyof MnemonicDeclaration, true>);

/** Derivation indexes from here on are the hardened ones (BIP-32), written with a `'`. */
const FIRST_HARDENED_INDEX = 2 ** 31;

/** The paths Hardhat accepts, a trailing slash included. */
function isDerivationPath(path: unknown): path is string {
	return (
		typeof path === 'string' &&
		/^m(?:\/\d+'?)+\/?$/.test(path) &&
		(path.match(/\d+/g) ?? []).every((index) => Number(index) < FIRST_HARDENED_INDEX)
	);
}

function isWholeNumber(value: unknown): value is number {
	return Number.isSafeInteger(value) && (value as number) >= 0;
}

function numbered(
	count: number,
	accountAt: (index: number) => LocalAccount,
	privateKeyAt: (index: number) => `0x${string}`,
): LocalAccounts {
	return {
		count,
		privateKeyAt,
		at(index) {
			const account = accountAt(index);
			return {type: 'signerOnly', signer: signerFor(account), address: account.address};
		},
	};
}

/** The order the problems of a list are reported in; the first one decides the reason. */
const FAILURE_ORDER: readonly LocalAccountsFailure['reason'][] = [
	'empty-local-account-secret',
	'configuration-variable-not-found',
	'configuration-variable-unreadable',
	'invalid-local-accounts',
];

function together(failures: LocalAccountsFailure[]): LocalAccountsFailure {
	failures.sort((a, b) => FAILURE_ORDER.indexOf(a.reason) - FAILURE_ORDER.indexOf(b.reason));
	return {reason: failures[0].reason, problem: failures.map(({problem}) => problem).join('; ')};
}

/**
 * The account of a key in a list. Blanks around the key and a missing `0x` are accepted, as Hardhat does
 * (its `normalizeHexString`): a secret is stored as a wallet exports it. A named account's own key stays
 * strict (`accountOfPrivateKey`), since a bare one there reads as a reference.
 */
function accountOfListedKey(value: string): {account: LocalAccount; privateKey: `0x${string}`} {
	const digits = /^(?:0x)?([0-9a-f]{64})$/i.exec(value.trim())?.[1];
	if (digits === undefined) {
		throw new Error(
			`Private key must be 64 hex digits, with or without a 0x before them (got a value of ${value.length} characters; it is not shown).`,
		);
	}
	return {account: accountOfPrivateKey(`0x${digits}`), privateKey: `0x${digits}`};
}

async function accountsOfPrivateKeys(
	keys: readonly unknown[],
	readSecret: SecretReader,
): Promise<LocalAccounts | LocalAccountsFailure> {
	const accounts: ReturnType<typeof accountOfListedKey>[] = [];
	const failures: LocalAccountsFailure[] = [];
	// By position rather than `forEach`, which would skip a hole in the list and shift every index.
	for (let index = 0; index < keys.length; index++) {
		const key = await readSecret(keys[index], `its key ${index}`);
		if ('reason' in key) {
			failures.push(key);
			continue;
		}
		if (key.marker) {
			failures.push({reason: 'invalid-local-accounts', problem: `${key.label} ${key.marker}`});
			continue;
		}
		try {
			accounts.push(accountOfListedKey(key.secret));
		} catch (err) {
			failures.push({
				reason: 'invalid-local-accounts',
				problem: `${key.label} is unusable: ${(err as Error).message.replace(/\.$/, '')}`,
			});
		}
	}
	return failures.length > 0
		? together(failures)
		: numbered(
				accounts.length,
				(index) => accounts[index].account,
				(index) => accounts[index].privateKey,
			);
}

/**
 * An option the mnemonic form does not have, refused because ignoring it would give other accounts
 * without a word. Named only when it reads as an option: a mistaken declaration may hold the secret as
 * a key.
 */
function unknownOptions(declaration: MnemonicDeclaration): string | undefined {
	const unknown = Object.keys(declaration).filter((key) => !MNEMONIC_OPTIONS.includes(key));
	if (unknown.length === 0) {
		return undefined;
	}
	const named = unknown.filter((key) => /^[a-z][A-Za-z]{0,31}$/.test(key)).map((key) => `\`${key}\``);
	const hidden = unknown.length - named.length;
	const found = [
		...(named.length > 0 ? [`the unknown option${named.length === 1 ? '' : 's'} ${named.join(', ')}`] : []),
		...(hidden > 0 ? [`${hidden} unknown option${hidden === 1 ? '' : 's'} whose name is not shown`] : []),
	];
	return `it has ${found.join(' and ')} (the options are ${MNEMONIC_OPTIONS.map((key) => `\`${key}\``).join(', ')})`;
}

/** The passphrase, `''` when there is none. One that is there but unset is a failure, never "none". */
async function readPassphrase(
	declaration: MnemonicDeclaration,
	readSecret: SecretReader,
): Promise<{secret: string} | LocalAccountsFailure> {
	if (!('passphrase' in declaration) || declaration.passphrase === '') {
		return {secret: ''};
	}
	const passphrase = await readSecret(declaration.passphrase, 'its `passphrase`');
	return 'reason' in passphrase && passphrase.reason === 'empty-local-account-secret'
		? {...passphrase, problem: `${passphrase.problem} (for a mnemonic without one, leave it out or give '')`}
		: passphrase;
}

async function accountsOfMnemonic(
	declaration: MnemonicDeclaration,
	readSecret: SecretReader,
): Promise<LocalAccounts | LocalAccountsFailure> {
	const invalid = (problem: string): LocalAccountsFailure => ({reason: 'invalid-local-accounts', problem});
	const {count = DEFAULT_COUNT, path = DEFAULT_PATH, initialIndex = 0} = declaration;
	// Before the phrase is read: reading it may ask the user for a password.
	const unknown = unknownOptions(declaration);
	if (unknown) {
		return invalid(unknown);
	}
	if (!isDerivationPath(path)) {
		return invalid(`its \`path\` is not a derivation path such as ${DEFAULT_PATH}`);
	}
	if (!isWholeNumber(count) || !isWholeNumber(initialIndex) || initialIndex + count > FIRST_HARDENED_INDEX) {
		return invalid('its `count` and `initialIndex` must be non-negative integers adding up to at most 2^31');
	}
	const mnemonic = await readSecret(declaration.mnemonic, 'its `mnemonic`');
	const passphrase = await readPassphrase(declaration, readSecret);
	if ('reason' in mnemonic || 'reason' in passphrase) {
		return together([mnemonic, passphrase].filter((secret) => 'reason' in secret));
	}
	if (mnemonic.marker) {
		return invalid(`${mnemonic.label} ${mnemonic.marker}`);
	}
	// Trimmed, as Hardhat does: a trailing newline would otherwise be another phrase.
	const phrase = mnemonic.secret.trim();
	let parent: ReturnType<ReturnType<typeof mnemonicToAccount>['getHdKey']>;
	try {
		// The phrase is stretched ONCE, here, since that is the slow part; each account is one step below
		//  this key.
		parent = mnemonicToAccount(phrase, {
			passphrase: passphrase.secret,
			path: path.replace(/\/$/, '') as `m/44'/60'/${string}`,
		}).getHdKey();
	} catch {
		// Not a cause: the library's message may quote the phrase.
		return invalid(`${mnemonic.label} is not a phrase of 12, 15, 18, 21 or 24 words separated by single spaces`);
	}
	// Split as it was to derive the key.
	const unusable = unusableEnglishPhrase(phrase.normalize('NFKD').split(' '), mnemonic.label);
	if (unusable) {
		return invalid(unusable);
	}
	const accountAt = (index: number) =>
		// relative to `parent`, which viem's type for an absolute Ethereum path does not model
		hdKeyToAccount(parent, {path: `m/${initialIndex + index}` as `m/44'/60'/${string}`});
	return numbered(count, accountAt, (index) => bytesToHex(accountAt(index).getHdKey().privateKey!));
}

/**
 * The accounts a `localAccounts` value declares, or why it cannot be used. It does not throw for a
 * bad declaration, so that every named account needing it is reported together. EVERY key of a list
 * is checked, whichever index the run uses: an unset one is a mistake in the environment file.
 */
export async function deriveLocalAccounts(
	declaration: LocalAccountsUserConfig,
	resolveConfigurationVariable: ConfigurationVariableResolver | undefined,
): Promise<LocalAccounts | LocalAccountsFailure> {
	const readSecret = createSecretReader(resolveConfigurationVariable);
	if (Array.isArray(declaration)) {
		return accountsOfPrivateKeys(declaration, readSecret);
	}
	// The type says so already; a JavaScript config can still give the phrase itself.
	if (typeof declaration !== 'object' || declaration === null) {
		return {
			reason: 'invalid-local-accounts',
			problem: 'it is neither `{mnemonic}` nor a list of private keys',
		};
	}
	return accountsOfMnemonic(declaration as MnemonicDeclaration, readSecret);
}
