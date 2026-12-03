import type {Abi, AbiFunction} from 'abitype';
import {EIP1193TransactionData, EIP1193TransactionReceipt} from 'eip-1193';
import type {Artifact, Environment, MinimalDeployment, PendingExecution} from '@rocketh/core/types';
import type {
	ContractFunctionArgs,
	ContractFunctionName,
	DecodeFunctionResultReturnType,
	ReadContractParameters,
	TransactionRequestEIP1559,
	TransactionRequestLegacy,
	WriteContractParameters,
} from 'viem';
// export type so viem is not needed for inference
export type {
	ContractFunctionArgs,
	ContractFunctionName,
	DecodeFunctionResultReturnType,
	ReadContractParameters,
	TransactionRequestEIP1559,
	TransactionRequestLegacy,
	WriteContractParameters,
};
import {resolveTransactionFees, type TransactionFeeOptions} from '@rocketh/core';
import {encodeFunctionData, getAbiItem} from 'viem';
import {logs} from 'named-logs';
import {evaluateGuard} from './guard.js';
import {describeSkippedStep} from './guard-message.js';
import type {
	CallGuard,
	CallGuardEvaluation,
	ExecuteGuard,
	GuardEvaluation,
	SlotInterpretation,
	StorageGuard,
	StorageGuardEvaluation,
} from './guard.js';

export type {Abi, Artifact, Environment, MinimalDeployment, PendingExecution};

export {read, readByName} from './read.js';
export type {ReadFunction, ReadFunctionByName, ReadingArgs} from './read.js';

// The error CLASS is deliberately absent from this root surface and lives on the `./errors`
// subpath: `withEnvironment` calls every root export as `value(env)`, so a class here would
// be refused by name the moment a user spread this package into their extensions. Its TYPE
// is re-exported (types erase, so they cost the spread nothing).
export type {GuardEvaluationErrorData} from './errors.js';

export {evaluateGuard} from './guard.js';
export type {
	CallGuard,
	CallGuardEvaluation,
	ExecuteGuard,
	GuardEvaluation,
	GuardEvaluator,
	GuardOutputSelector,
	SlotInterpretation,
	SlotValue,
	StorageGuard,
	StorageGuardEvaluation,
} from './guard.js';

const logger = logs('@rocketh/read-execute');

/**
 * What `tx` accepts: an EIP-1559 request, or a legacy one priced with `gasPrice` (for a chain that
 * rejects EIP-1559). Omitted from each arm separately: `Omit` over a union keeps only the keys the
 * arms share, which would drop every fee field.
 */
type TransactionData = (
	Omit<TransactionRequestEIP1559, 'from' | 'nonce'> | Omit<TransactionRequestLegacy, 'from' | 'nonce'>
) & {
	account: string;
};

/**
 * The guard's generics are independent of the executed contract's (it usually reads ANOTHER
 * contract), and the implementation body does not need them: it hands the guard to the
 * evaluator whole. They are therefore erased inside, and restored for callers by the two
 * call signatures of {@link ExecuteFunction}.
 */
type AnyGuardFunctionName = ContractFunctionName<Abi, 'pure' | 'view'>;
type AnyGuard = ExecuteGuard;
type LooseExecute = (
	deployment: MinimalDeployment<Abi>,
	args: ExecutionArgs<Abi, ContractFunctionName<Abi, 'nonpayable' | 'payable'>> & {guard?: AnyGuard},
) => Promise<EIP1193TransactionReceipt | GuardedExecutionResult<GuardEvaluation>>;

/**
 * `evaluateGuard`'s two call signatures exist so a CALLER gets the evaluation its own kind
 * of guard produces. `execute`'s implementation is the one place that holds a guard of
 * EITHER kind, so it is the one place that has to erase them again.
 */
type LooseEvaluate = (guard: AnyGuard, defaultTarget?: MinimalDeployment<Abi>) => Promise<GuardEvaluation>;

/**
 * A guarded execution: the same arguments as an unguarded one, plus the on-chain condition
 * under which the call is still needed. The guard's ABI (`TGuardAbi`) is independent of the
 * executed contract's, because the effect of a privileged call is usually observable on
 * ANOTHER contract; it defaults to the executed contract's ABI when the guard names no `on`.
 */
export type GuardedExecutionArgs<
	TAbi extends Abi,
	TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
	TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName>,
	TGuard,
> = ExecutionArgs<TAbi, TFunctionName, TArgs> & {
	guard: TGuard;
};

/**
 * The call was NOT needed: the chain already satisfies the guard.
 *
 * Deliberately not named after a transaction, because none exists on this path: nothing was
 * built, nothing was broadcast, and the unknown-signer seam was never consulted. The
 * evaluation is the only evidence of why nothing happened.
 */
export type SkippedExecution<TEvaluation = GuardEvaluation> = {
	outcome: 'skipped';
	evaluation: TEvaluation;
};

/** The call was still needed, so it was sent exactly as an unguarded call would have been. */
export type SentExecution<TEvaluation = GuardEvaluation> = {
	outcome: 'sent';
	receipt: EIP1193TransactionReceipt;
	evaluation: TEvaluation;
};

/**
 * What a GUARDED execution returns. An unguarded one still returns a bare receipt.
 *
 * Parametrised by the EVALUATION rather than by the guard's ABI and function name, because
 * the two kinds of guard have nothing in common to parametrise over: a storage guard has no
 * function name at all. The result carries whatever evaluation THAT guard produced.
 */
export type GuardedExecutionResult<TEvaluation = GuardEvaluation> =
	SkippedExecution<TEvaluation> | SentExecution<TEvaluation>;

/**
 * `execute`'s type, conditional on the presence of a `guard`.
 *
 * The two call signatures are what keeps the guard ADDITIVE: without a guard the signature
 * is identical to the one that shipped before guards existed, `Promise<EIP1193TransactionReceipt>`,
 * so the internal call sites in `@rocketh/proxy` and `@rocketh/diamond` and every user
 * script in the wild are untouched and nobody has to start handling an absent receipt. With
 * a guard, the skipped-or-sent result is returned instead, and the receipt is reachable only
 * after discriminating on `outcome`.
 */
export type ExecuteFunction = {
	<
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
		TGuardAbi extends Abi = TAbi,
		TGuardFunctionName extends ContractFunctionName<TGuardAbi, 'pure' | 'view'> = ContractFunctionName<
			TGuardAbi,
			'pure' | 'view'
		>,
		TGuardArgs extends ContractFunctionArgs<TGuardAbi, 'pure' | 'view', TGuardFunctionName> = ContractFunctionArgs<
			TGuardAbi,
			'pure' | 'view',
			TGuardFunctionName
		>,
	>(
		deployment: MinimalDeployment<TAbi>,
		args: GuardedExecutionArgs<TAbi, TFunctionName, TArgs, CallGuard<TGuardAbi, TGuardFunctionName, TGuardArgs>>,
	): Promise<GuardedExecutionResult<CallGuardEvaluation<TGuardAbi, TGuardFunctionName>>>;
	/**
	 * A STORAGE-guarded call. It is a signature of its own rather than a wider `guard` on the
	 * one above, because the two kinds share no generics: this one is keyed off the declared
	 * word interpretation, which is what types the value the verdict judges and the value the
	 * evaluation reports.
	 */
	<
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
		TGuardAbi extends Abi = TAbi,
		TInterpretation extends SlotInterpretation = SlotInterpretation,
	>(
		deployment: MinimalDeployment<TAbi>,
		args: GuardedExecutionArgs<TAbi, TFunctionName, TArgs, StorageGuard<TGuardAbi, TInterpretation>>,
	): Promise<GuardedExecutionResult<StorageGuardEvaluation<TInterpretation>>>;
	<
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
	>(
		deployment: MinimalDeployment<TAbi>,
		// `guard?: undefined` accepts everything the pre-guard signature accepted, while making a
		// POSSIBLY-present guard (`guard: mayBeUndefined`) match NEITHER signature: the result type
		// cannot be decided at compile time in that case, so it is a compile error rather than a
		// receipt type that a skipped call would violate at runtime.
		args: ExecutionArgs<TAbi, TFunctionName, TArgs> & {guard?: undefined},
	): Promise<EIP1193TransactionReceipt>;
};

export type ExecuteFunctionByName = {
	<
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
		TGuardAbi extends Abi = TAbi,
		TGuardFunctionName extends ContractFunctionName<TGuardAbi, 'pure' | 'view'> = ContractFunctionName<
			TGuardAbi,
			'pure' | 'view'
		>,
		TGuardArgs extends ContractFunctionArgs<TGuardAbi, 'pure' | 'view', TGuardFunctionName> = ContractFunctionArgs<
			TGuardAbi,
			'pure' | 'view',
			TGuardFunctionName
		>,
	>(
		name: string,
		args: GuardedExecutionArgs<TAbi, TFunctionName, TArgs, CallGuard<TGuardAbi, TGuardFunctionName, TGuardArgs>>,
	): Promise<GuardedExecutionResult<CallGuardEvaluation<TGuardAbi, TGuardFunctionName>>>;
	<
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
		TGuardAbi extends Abi = TAbi,
		TInterpretation extends SlotInterpretation = SlotInterpretation,
	>(
		name: string,
		args: GuardedExecutionArgs<TAbi, TFunctionName, TArgs, StorageGuard<TGuardAbi, TInterpretation>>,
	): Promise<GuardedExecutionResult<StorageGuardEvaluation<TInterpretation>>>;
	<
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
	>(
		name: string,
		args: ExecutionArgs<TAbi, TFunctionName, TArgs> & {guard?: undefined},
	): Promise<EIP1193TransactionReceipt>;
};

export type TxFunction = (tx: TransactionData, options?: {message?: string}) => Promise<EIP1193TransactionReceipt>;

export type ExecutionArgs<
	TAbi extends Abi,
	TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
	TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
		TAbi,
		'nonpayable' | 'payable',
		TFunctionName
	>,
> = Omit<WriteContractParameters<TAbi, TFunctionName, TArgs>, 'address' | 'abi' | 'account' | 'chain'> & {
	account: string;
	message?: string;
};

const NOT_SENT_AS_BLOB =
	'rocketh sends a contract call as an EIP-1559 (type 2) or a legacy (type 0) transaction, neither of which can carry blobs. Send the blob transaction outside rocketh';

/**
 * The options whose TYPE `execute` accepts (it is viem's `WriteContractParameters`) but which it
 * cannot put on the transaction it sends, each with the reason and what to do instead. An option
 * the type accepts is either honoured or refused, never silently dropped (the same rule
 * `@rocketh/deploy` applies to its construction options).
 *
 * Every other option of that type is used: `functionName` and `args` are encoded, `dataSuffix` is
 * appended to that calldata, `value`, `gas`, `nonce`, `maxFeePerGas`, `maxPriorityFeePerGas`,
 * `gasPrice` and `accessList` go on the transaction, and `type` is honoured for `'eip1559'` and
 * `'legacy'` (any other is refused, and so is a fee field contradicting the type: see
 * `resolveTransactionFees` in `@rocketh/core`).
 */
const REFUSED_EXECUTE_OPTIONS: {[field: string]: string} = {
	authorizationList:
		'rocketh sends a contract call as an EIP-1559 (type 2) or a legacy (type 0) transaction, not an EIP-7702 one. Send the delegation as its own transaction',
	blobs: NOT_SENT_AS_BLOB,
	blobVersionedHashes: NOT_SENT_AS_BLOB,
	kzg: NOT_SENT_AS_BLOB,
	sidecars: NOT_SENT_AS_BLOB,
	maxFeePerBlobGas: NOT_SENT_AS_BLOB,
};

/** Throws for an option the execute type accepts but the transaction rocketh sends cannot carry. */
function refuseUnsupportedExecuteOptions(functionName: string, args: {[field: string]: unknown}): void {
	for (const [field, reason] of Object.entries(REFUSED_EXECUTE_OPTIONS)) {
		if (args[field] !== undefined) {
			throw new Error(`execute "${functionName}": "${field}" is not supported: ${reason}.`);
		}
	}
}

/**
 * The ABI entry of the function `calldata` calls, as a one-entry ABI ready to paste into a Safe's
 * Transaction Builder (see `UnknownSignerContractCall.abi`).
 *
 * The entry is picked by the SELECTOR of the calldata that was actually encoded, through viem's
 * own `getAbiItem` (which accepts a selector in place of a name). For an overloaded function that
 * is exactly the overload `encodeFunctionData` chose from the args, without re-running the
 * argument matching a second time and risking a different answer.
 *
 * Presentation-only, so it never throws: an entry it cannot find leaves the field absent.
 */
function calledFunctionAbi(abi: Abi, calldata: `0x${string}`): readonly [AbiFunction] | undefined {
	try {
		const item = getAbiItem({abi, name: calldata.slice(0, 10) as `0x${string}`});
		return item && item.type === 'function' ? [item as AbiFunction] : undefined;
	} catch {
		return undefined;
	}
}

/** `{abi}` when there is one, and NO key at all otherwise (absent, not `undefined`-valued). */
function withAbi(abi: readonly [AbiFunction] | undefined): {abi?: readonly [AbiFunction]} {
	return abi ? {abi} : {};
}

export function execute(env: Environment): ExecuteFunction {
	const executeImplementation = async <
		TAbi extends Abi,
		TFunctionName extends ContractFunctionName<TAbi, 'nonpayable' | 'payable'>,
		TArgs extends ContractFunctionArgs<TAbi, 'nonpayable' | 'payable', TFunctionName> = ContractFunctionArgs<
			TAbi,
			'nonpayable' | 'payable',
			TFunctionName
		>,
	>(
		deployment: MinimalDeployment<TAbi>,
		args: ExecutionArgs<TAbi, TFunctionName, TArgs> & {guard?: AnyGuard},
	): Promise<EIP1193TransactionReceipt | GuardedExecutionResult<GuardEvaluation>> => {
		const {account, guard, ...viemArgs} = args;
		// Refused at the call, BEFORE the guard, so the answer does not depend on chain state.
		refuseUnsupportedExecuteOptions(String(viemArgs.functionName), viemArgs as unknown as {[field: string]: unknown});
		// Decided before the guard too: an unsupported `type` or a contradictory fee option is refused
		//  whatever the chain says.
		const fees = resolveTransactionFees(
			`execute "${String(viemArgs.functionName)}"`,
			viemArgs as unknown as TransactionFeeOptions,
			env.network.transactionType,
			// the run-level fee defaults (`--gas-price` and co.), used only when this call states none
			env.network,
		);

		// The guard is evaluated BEFORE anything is built. A satisfied guard therefore costs one
		// read and reaches neither the broadcast choke point nor the unknown-signer seam behind
		// it: "is this needed" and "can we sign it" stay orthogonal (ADR 0013, ADR 0006).
		//
		// It never catches, and MUST never catch. The asymmetry is the point: an error while
		// evaluating is NOT evidence that the call is needed, so a `catch` here that fell through
		// to executing would hand the operator a privileged transaction they may already have
		// executed out of band, and rocketh cannot see that they did (ADR 0012). Fail-loud costs a
		// re-run and a fixed script; fail-open costs a duplicated mint, transfer or nonce-bearing
		// governance action. Every such failure arrives here as a `GuardEvaluationError` naming
		// the guard and carrying the underlying failure (`./errors.ts`), and it propagates: the
		// lines below, which build and broadcast the transaction, are never reached.
		const evaluation = guard
			? await (evaluateGuard(env) as LooseEvaluate)(guard, deployment as unknown as MinimalDeployment<Abi>)
			: undefined;
		if (evaluation?.satisfied) {
			// A skip is the ONE outcome with no other trace: no transaction, no receipt, no
			// deferral block. So it says so, through the environment's user-message channel (the
			// same one `catchUnknownSigner` prints through) rather than to `console` directly,
			// per ADR 0009. The path that SENDS stays silent: it already leaves a transaction
			// behind, and a script with dozens of guarded steps cannot afford two lines each.
			env.showMessage(describeSkippedStep(String(viemArgs.functionName), evaluation));
			return {outcome: 'skipped', evaluation};
		}

		const address = env.resolveAccount(account);

		const artifactToUse = deployment as unknown as Artifact<TAbi>;
		const abi = artifactToUse.abi;
		const encoded = encodeFunctionData<TAbi, TFunctionName>({
			abi,
			functionName: viemArgs.functionName,
			args: viemArgs.args,
		} as any);
		// viem's `writeContract` appends `dataSuffix` to the calldata (e.g. an attribution tag the
		//  contract ignores); do the same rather than dropping it.
		const calldata = viemArgs.dataSuffix
			? (`${encoded}${viemArgs.dataSuffix.replace(/^0x/, '')}` as `0x${string}`)
			: encoded;

		const txParam = {
			to: deployment.address,
			...fees,
			from: address,
			chainId: `0x${env.network.chain.id.toString(16)}` as `0x${string}`,
			data: calldata,
			// Every numeric field is guarded on `!== undefined`, NOT on truthiness. `&&` returns its
			//  LEFT operand when falsy, so `gas: 0n` used to pass through as the bigint `0n`, putting a
			//  bigint on the wire where the type says `0x${string}`. The `?:` spelling did not leak a
			//  type but silently DROPPED an explicit zero, which matters most for `nonce`: nonce 0 is
			//  the first transaction of any fresh account, not a missing value.
			gas: viemArgs.gas !== undefined ? (`0x${viemArgs.gas.toString(16)}` as `0x${string}`) : undefined,
			// Only on an EIP-1559 transaction: `resolveTransactionFees` refuses one on a legacy transaction.
			...(fees.type === '0x2' && {accessList: viemArgs.accessList as any}), // TODO type
			nonce: viemArgs.nonce !== undefined ? (`0x${viemArgs.nonce.toString(16)}` as `0x${string}`) : undefined,
			// Cast for the legacy arm, which `eip-1193` models without `chainId` (see `@rocketh/deploy`).
		} as EIP1193TransactionData;
		// `!== undefined` for the same reason as the fields above, and to match `@rocketh/deploy`,
		//  which already spells this one that way. An omitted `value` and `'0x0'` mean the same thing
		//  to a node, so this changes no outcome; it keeps ONE rule for "zero is a value" rather than
		//  leaving the reader to discover that one field of the five is guarded differently.
		if (viemArgs.value !== undefined) {
			txParam.value = `0x${viemArgs.value.toString(16)}` as `0x${string}`;
		}

		const receipt = await env.broadcastExecution(
			{
				type: 'object',
				data: txParam,
			},
			{
				message: args.message,
				// Declare that this transaction IS a contract call, so that an unsignable `from`
				// (typically a Safe owning the contract) surfaces an `UnknownSignerError` naming
				// the function to run out-of-band instead of only the address. The calldata alone
				// cannot say it: only this call site knows the function name and the decoded args.
				// The deployment NAME is not passed: the environment resolves it at the throw site.
				// The ABI entry IS passed, because only this call site knows it reliably: the
				// environment's reverse lookup by address can fail (a proxy's address carries several
				// records) and `execute` accepts a deployment that was never saved at all.
				contract: {
					method: viemArgs.functionName,
					args: (viemArgs.args ?? []) as readonly unknown[],
					...withAbi(calledFunctionAbi(abi as Abi, encoded)),
				},
				// The full ABI decodes a custom error should the transaction be mined but revert, even
				// for a contract the environment has no record of.
				abi: abi as Abi,
			},
		);
		return evaluation ? {outcome: 'sent', receipt, evaluation} : receipt;
	};

	return executeImplementation as unknown as ExecuteFunction;
}

export function executeByName(env: Environment): ExecuteFunctionByName {
	const executeByNameImplementation = async (
		name: string,
		args: ExecutionArgs<Abi, ContractFunctionName<Abi, 'nonpayable' | 'payable'>> & {guard?: AnyGuard},
	): Promise<EIP1193TransactionReceipt | GuardedExecutionResult<GuardEvaluation>> => {
		const deployment = env.getOrNull<Abi>(name);
		if (!deployment) {
			throw new Error(`no deployment named ${name}`);
		}

		return (execute(env) as unknown as LooseExecute)(deployment, args);
	};

	return executeByNameImplementation as unknown as ExecuteFunctionByName;
}

export function tx(env: Environment): TxFunction {
	return async (txData: TransactionData, options?: {message?: string}) => {
		const {account, ...viemArgs} = txData;
		const fees = resolveTransactionFees(
			'tx',
			viemArgs as TransactionFeeOptions,
			env.network.transactionType,
			env.network,
		);
		const address = env.resolveAccount(account);

		const txParam = {
			...fees,
			to: txData.to || undefined,
			from: address,
			chainId: `0x${env.network.chain.id.toString(16)}` as `0x${string}`,
			data: txData.data,
			// `!== undefined`, not truthiness: see the note on the same fields in `execute` above.
			gas: viemArgs.gas !== undefined ? (`0x${viemArgs.gas.toString(16)}` as `0x${string}`) : undefined,
			// nonce: viemArgs.nonce ? (`0x${viemArgs.nonce.toString(16)}` as `0x${string}`) : undefined,
			...(fees.type === '0x2' && {accessList: ('accessList' in viemArgs ? viemArgs.accessList : undefined) as any}), // TODO check
			// Cast for the legacy arm, which `eip-1193` models without `chainId` (see `@rocketh/deploy`).
		} as EIP1193TransactionData;
		// `!== undefined`: see the note on the same line in `execute` above.
		if (viemArgs.value !== undefined) {
			txParam.value = `0x${viemArgs.value.toString(16)}` as `0x${string}`;
		}

		const receipt = await env.broadcastExecution(
			{
				type: 'object',
				data: txParam,
			},
			options,
		);
		return receipt;
	};
}
