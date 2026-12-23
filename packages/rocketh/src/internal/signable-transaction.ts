/**
 * What rocketh's local signer signs of a transaction. Apart from the signer itself, which brings viem in
 * and is only imported dynamically, because a fork run sends the same transaction without a signature
 * (`docs/adr/0030-a-fork-run-does-not-sign.md`).
 */

/** What the wire carries, for the fields a signature covers. */
export type WireTransaction = {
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

type CommonFields = Pick<WireTransaction, 'from' | 'to' | 'data' | 'nonce' | 'gas' | 'value'>;

export type SignableTransaction = CommonFields &
	(
		| ({type: '0x0'} & Pick<WireTransaction, 'chainId' | 'gasPrice'>)
		| ({type: '0x1'; chainId: `0x${string}`} & Pick<WireTransaction, 'accessList' | 'gasPrice'>)
		| ({type: '0x2'; chainId: `0x${string}`} & Pick<
				WireTransaction,
				'accessList' | 'maxFeePerGas' | 'maxPriorityFeePerGas'
		  >)
	);

/**
 * `transaction` with the fields the local signer signs and no other, its type written out. A field left out
 * here is one the live network never sees. Throws for a type it cannot sign; what the fields hold is
 * checked when viem serializes them, in `local-signer.ts`.
 */
export function signableTransaction(transaction: WireTransaction): SignableTransaction {
	const {from, to, data, nonce, gas, value, chainId, gasPrice, accessList} = transaction;
	const common = {from, to, data, nonce, gas, value};
	const type = transaction.type ?? '0x0';
	if (type === '0x0') {
		// Without a chain id the signature is still valid, and replayable on another chain
		//  (pre EIP-155). rocketh always sets one; a caller that leaves it out asked for that.
		return {type, ...common, chainId, gasPrice};
	}
	if (type !== '0x1' && type !== '0x2') {
		throw new Error(`rocketh's local signer cannot sign transaction type ${type} (only 0x0, 0x1 and 0x2)`);
	}
	if (chainId === undefined) {
		throw new Error(`a transaction of type ${type} needs its chainId to be signed`);
	}
	if (type === '0x1') {
		// Written out when empty: a node takes one without a list for a legacy transaction.
		return {type, ...common, chainId, accessList: accessList ?? [], gasPrice};
	}
	const {maxFeePerGas, maxPriorityFeePerGas} = transaction;
	return {type, ...common, chainId, accessList, maxFeePerGas, maxPriorityFeePerGas};
}

/** Gives the transaction a local signer would sign, or throws what signing it would throw. Signs nothing. */
export type UnsignedTransactionOf = (transaction: WireTransaction) => SignableTransaction;

const localSigners = new WeakMap<object, UnsignedTransactionOf>();

/** Marks a signer as rocketh's own local one, with what it does to a transaction before signing it. */
export function rememberLocalSigner<T extends object>(signer: T, unsignedTransactionOf: UnsignedTransactionOf): T {
	localSigners.set(signer, unsignedTransactionOf);
	return signer;
}

/**
 * What `signer` would sign of `transaction`, refused as signing it would be. `undefined` when the signer is
 * not rocketh's own: what a protocol of the user's can sign, only that protocol knows.
 */
export function unsignedTransactionOf(signer: object, transaction: WireTransaction): SignableTransaction | undefined {
	return localSigners.get(signer)?.(transaction);
}
