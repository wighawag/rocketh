import type {EIP1193SignerProvider} from 'eip-1193';
import type {TypedDataDefinition} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import type {Signer} from '../types.js';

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

type LocalAccount = ReturnType<typeof privateKeyToAccount>;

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

/**
 * The built-in `privateKey:<key>` protocol, used when the config registers none of its own.
 *
 * No message here quotes the value: it is almost certainly a real key (wallets export them without
 * the `0x`, the commonest mistake), and an error reaches terminals and public CI logs.
 */
export async function localPrivateKey(protocolString: string): Promise<Extract<Signer, {type: 'signerOnly'}>> {
	const key = protocolString.slice(protocolString.indexOf(':') + 1);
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
	let account: LocalAccount;
	try {
		account = privateKeyToAccount(key as `0x${string}`);
	} catch {
		// Not a cause: the library's message may describe the value.
		throw new Error(`Private key is not a valid secp256k1 key (it is not shown).`);
	}
	return {type: 'signerOnly', signer: signerFor(account)};
}
