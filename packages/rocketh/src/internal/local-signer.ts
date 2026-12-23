import type {EIP1193SignerProvider} from 'eip-1193';
import type {TypedDataDefinition} from 'viem';
import {hdKeyToAccount, mnemonicToAccount, privateKeyToAccount} from 'viem/accounts';
import type {LocalAccountsUserConfig, Signer} from '../types.js';
import {isEmptySecret} from './empty-secret.js';

/**
 * LOCAL SIGNING: the accounts rocketh holds the key of and signs for itself
 * (`docs/adr/0019-an-index-names-the-environments-account-and-rocketh-signs-for-it.md`).
 *
 * IMPORT THIS MODULE DYNAMICALLY ONLY, from the branch that has a key to resolve. It is what brings
 * viem's signing code in, and a web app that never gives rocketh a key must not carry it. The import
 * has to target this module rather than `viem/accounts`: a dynamically imported barrel is not
 * tree-shaken, so that would cost the whole namespace. `test/local-private-key.test.ts` checks both.
 */

/** What the wire carries, for the fields a signature covers. */
type WireTransaction = {
	type?: string;
	from: `0x${string}`;
	to?: `0x${string}`;
	data?: `0x${string}`;
	chainId?: `0x${string}`;
	nonce?: `0x${string}`;
	gas?: `0x${string}`;
	value?: `0x${string}`;
	gasPrice?: `0x${string}`;
	maxFeePerGas?: `0x${string}`;
	maxPriorityFeePerGas?: `0x${string}`;
	accessList?: readonly {address: `0x${string}`; storageKeys: readonly `0x${string}`[]}[];
};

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

function signTransaction(account: LocalAccount, transaction: WireTransaction): Promise<`0x${string}`> {
	const common = {
		to: transaction.to,
		data: transaction.data,
		value: bigintOf(transaction.value),
		nonce: numberOf(transaction.nonce),
		gas: bigintOf(transaction.gas),
	};
	const type = transaction.type ?? '0x0';
	if (type === '0x0') {
		// Without a chain id the signature is still valid, and replayable on another chain
		//  (pre EIP-155). rocketh always sets one; a caller that leaves it out asked for that.
		return account.signTransaction({
			type: 'legacy',
			...common,
			gasPrice: bigintOf(transaction.gasPrice),
			...(transaction.chainId === undefined ? {} : {chainId: Number(transaction.chainId)}),
		});
	}
	if (type !== '0x1' && type !== '0x2') {
		throw new Error(`rocketh's local signer cannot sign transaction type ${type} (only 0x0, 0x1 and 0x2)`);
	}
	if (transaction.chainId === undefined) {
		throw new Error(`a transaction of type ${type} needs its chainId to be signed`);
	}
	const chainId = Number(transaction.chainId);
	if (type === '0x1') {
		return account.signTransaction({
			type: 'eip2930',
			...common,
			chainId,
			accessList: transaction.accessList,
			gasPrice: bigintOf(transaction.gasPrice),
		});
	}
	return account.signTransaction({
		type: 'eip1559',
		...common,
		chainId,
		accessList: transaction.accessList,
		maxFeePerGas: bigintOf(transaction.maxFeePerGas),
		maxPriorityFeePerGas: bigintOf(transaction.maxPriorityFeePerGas),
	});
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
				return signTransaction(account, params[0]);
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
	return {request} as unknown as EIP1193SignerProvider;
}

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
};

/**
 * Why a `localAccounts` declaration cannot be used. `problem` is a sentence fragment to show, and
 * never quotes a value: any field of a mistaken declaration may be holding the secret.
 */
export type LocalAccountsFailure = {
	readonly reason: 'empty-local-account-secret' | 'invalid-local-accounts';
	readonly problem: string;
};

// The path anvil, Hardhat and `@webevm/devnode` default to, so that an index is the same address there.
// The count is anvil's and devnode's (Hardhat 3 declares 20).
const DEFAULT_COUNT = 10;
const DEFAULT_PATH = `m/44'/60'/0'/0`;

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

function numbered(count: number, accountAt: (index: number) => LocalAccount): LocalAccounts {
	return {
		count,
		at(index) {
			const account = accountAt(index);
			return {type: 'signerOnly', signer: signerFor(account), address: account.address};
		},
	};
}

function accountsOfPrivateKeys(keys: readonly unknown[]): LocalAccounts | LocalAccountsFailure {
	const accounts: LocalAccount[] = [];
	const empty: string[] = [];
	const invalid: string[] = [];
	// By position rather than `forEach`, which would skip a hole in the list and shift every index.
	for (let index = 0; index < keys.length; index++) {
		const key = keys[index];
		if (key === undefined || key === null || (typeof key === 'string' && isEmptySecret(key))) {
			empty.push(`its key ${index} is unset or empty`);
		} else if (typeof key !== 'string') {
			invalid.push(`its key ${index} is not a string`);
		} else {
			try {
				accounts.push(accountOfPrivateKey(key));
			} catch (err) {
				invalid.push(`its key ${index} is unusable: ${(err as Error).message.replace(/\.$/, '')}`);
			}
		}
	}
	if (empty.length + invalid.length > 0) {
		return {
			reason: empty.length > 0 ? 'empty-local-account-secret' : 'invalid-local-accounts',
			problem: [...empty, ...invalid].join('; '),
		};
	}
	return numbered(accounts.length, (index) => accounts[index]);
}

function accountsOfMnemonic(
	declaration: Exclude<LocalAccountsUserConfig, readonly unknown[]>,
): LocalAccounts | LocalAccountsFailure {
	const invalid = (problem: string): LocalAccountsFailure => ({reason: 'invalid-local-accounts', problem});
	const mnemonic: unknown = declaration.mnemonic;
	const {count = DEFAULT_COUNT, path = DEFAULT_PATH, initialIndex = 0} = declaration;
	if (mnemonic === undefined || mnemonic === null || (typeof mnemonic === 'string' && isEmptySecret(mnemonic))) {
		return {reason: 'empty-local-account-secret', problem: 'its `mnemonic` is unset or empty'};
	}
	if (typeof mnemonic !== 'string') {
		return invalid('its `mnemonic` is not a string');
	}
	if (!isDerivationPath(path)) {
		return invalid(`its \`path\` is not a derivation path such as ${DEFAULT_PATH}`);
	}
	if (!isWholeNumber(count) || !isWholeNumber(initialIndex) || initialIndex + count > FIRST_HARDENED_INDEX) {
		return invalid('its `count` and `initialIndex` must be non-negative integers adding up to at most 2^31');
	}
	let parent: ReturnType<ReturnType<typeof mnemonicToAccount>['getHdKey']>;
	try {
		// Trimmed, as Hardhat does: a trailing newline would otherwise be another phrase. The phrase is
		//  stretched ONCE, here, since that is the slow part; each account is one step below this key.
		parent = mnemonicToAccount(mnemonic.trim(), {
			path: path.replace(/\/$/, '') as `m/44'/60'/${string}`,
		}).getHdKey();
	} catch {
		// Not a cause: the library's message may quote the phrase.
		return invalid('its `mnemonic` is not a phrase of 12, 15, 18, 21 or 24 words separated by single spaces');
	}
	return numbered(count, (index) =>
		// relative to `parent`, which viem's type for an absolute Ethereum path does not model
		hdKeyToAccount(parent, {path: `m/${initialIndex + index}` as `m/44'/60'/${string}`}),
	);
}

/**
 * The accounts a `localAccounts` value declares, or why it cannot be used. It does not throw for a
 * bad declaration, so that every named account needing it is reported together. EVERY key of a list
 * is checked, whichever index the run uses: an unset one is a mistake in the environment file.
 */
export function deriveLocalAccounts(declaration: LocalAccountsUserConfig): LocalAccounts | LocalAccountsFailure {
	if (Array.isArray(declaration)) {
		return accountsOfPrivateKeys(declaration);
	}
	// The type says so already; a JavaScript config can still give the phrase itself.
	if (typeof declaration !== 'object' || declaration === null) {
		return {
			reason: 'invalid-local-accounts',
			problem: 'it is neither `{mnemonic}` nor a list of private keys',
		};
	}
	return accountsOfMnemonic(declaration as Exclude<LocalAccountsUserConfig, readonly unknown[]>);
}
