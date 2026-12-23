import type {EIP1193CoreProvider, EIP1193TransactionData} from 'eip-1193';
import type {ForkSigning, ResolvedExecutionParams, ResolvedUserConfig} from '@rocketh/core/types';
import {endpointOf} from '../internal/endpoints.js';
import {isDevNodeChainId} from './dev-run.js';
import {redactEndpoint} from './unresolvableAccounts.js';

/**
 * Raised, before any account is read, when `whenForked.signTransactions` cannot be followed: it is not
 * one of its values, or it says to refuse this fork's chain id (ADR 0030). A configuration mistake, which
 * entry points report without a stack trace.
 */
export class ForkSigningRefusedError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ForkSigningRefusedError';
	}
}

/** Why `value` is not a `ForkSigning`. A key is named only when it reads as one, as in `localAccounts`. */
function whatIsWrongWith(value: unknown): string | undefined {
	if (value === false) {
		return undefined;
	}
	if (value === true || value === null) {
		return `it is \`${value}\``;
	}
	if (typeof value !== 'object') {
		return `it is a ${typeof value}`;
	}
	if (Array.isArray(value)) {
		return 'it is a list';
	}
	const unknownKey = Object.keys(value).find((key) => key !== 'onRealChainId');
	if (unknownKey !== undefined) {
		return /^[A-Za-z]{1,32}$/.test(unknownKey)
			? `it has the unknown key \`${unknownKey}\``
			: 'it has an unknown key, whose name is not shown';
	}
	if (!('onRealChainId' in value)) {
		return 'it has no `onRealChainId`';
	}
	return value.onRealChainId === 'refuse' || value.onRealChainId === 'allow'
		? undefined
		: "`onRealChainId` is neither 'refuse' nor 'allow'";
}

/**
 * The `signTransactions` of a fork run, `false` by default. Checked here because the `rocketh` command
 * does not type-check the config, and read from `whenForked` directly, the only place it exists in.
 */
export function resolveForkSigning(config: ResolvedUserConfig, environmentName: string): ForkSigning {
	const value = config.environments?.[environmentName]?.whenForked?.signTransactions;
	if (value === undefined) {
		return false;
	}
	const problem = whatIsWrongWith(value);
	if (problem !== undefined) {
		throw new ForkSigningRefusedError(
			`environments.${environmentName}.whenForked.signTransactions cannot be used: ${problem}. It is false, the ` +
				`default, for rocketh not to sign on a fork, or, for it to sign, {onRealChainId: 'refuse'} or ` +
				`{onRealChainId: 'allow'}, which says what to do when the fork has the chain id of a real network.`,
		);
	}
	return value;
}

/** Whether rocketh signs in this run for the accounts it holds the keys of: always, except on a fork. */
export function signsTransactions({
	fork,
	signTransactions,
}: Pick<ResolvedExecutionParams['environment'], 'fork' | 'signTransactions'>): boolean {
	return !fork || !!signTransactions;
}

/**
 * The chain id a fork run is about to sign for, when it is a real network's and the config allows that.
 * REFUSES the run when the config refuses it. The id is the one every transaction declares.
 */
export function realChainIdSignedOnAFork(
	config: ResolvedUserConfig,
	{environment, chain, provider}: Pick<ResolvedExecutionParams, 'environment' | 'chain' | 'provider'>,
): number | undefined {
	const {fork, signTransactions} = environment;
	if (!fork || !signTransactions || isDevNodeChainId(config, chain.id)) {
		return undefined;
	}
	if (signTransactions.onRealChainId === 'allow') {
		return chain.id;
	}
	const setting = `environments.${fork.networkName}.whenForked.signTransactions`;
	const endpoint = endpointOf(provider);
	throw new ForkSigningRefusedError(
		`Refusing to sign on this fork of '${fork.networkName}': the node${endpoint ? ` at ${redactEndpoint(endpoint)}` : ''} ` +
			`reports chain id ${chain.id}, which is not a local dev one, so whoever runs it could broadcast the signed ` +
			`transactions on the network of that id. ${setting} is {onRealChainId: 'refuse'}. No account was read and ` +
			`nothing was signed or sent.\n` +
			`Either start the fork with a dev chain id (\`anvil --fork-url <url> --chain-id 31337\`; contracts then see ` +
			`that id), or set ${setting} to {onRealChainId: 'allow'}, for a node you run yourself. Without the setting, ` +
			`rocketh does not sign on a fork: the node impersonates the accounts.`,
	);
}

/** The notice of a fork run that signs for a real chain id. For the console, not the logger (ADR 0009). */
export function describeSigningOnAFork(environmentName: string, chainId: number): string {
	return (
		`Environment '${environmentName}': this fork has chain id ${chainId} and rocketh signs on it ` +
		`(whenForked.signTransactions), so its transactions can be broadcast on the live network by whoever runs the ` +
		`fork node.`
	);
}

/**
 * How many senders are using the impersonation of an account, per node connection, and the request that
 * ends the last one. Shared by the environments of one connection, which a Hardhat script loads several of.
 */
const impersonations = new WeakMap<EIP1193CoreProvider, Map<string, {senders: number; ending?: Promise<unknown>}>>();

/**
 * Runs `send` while `node` impersonates `address`, and has it stop with the last of the concurrent
 * senders, so that no other client of the node can send as the account for longer. A node that cannot
 * impersonate rejects, before `send` is called; one that cannot stop is left as it is.
 */
async function whileImpersonating<T>(
	node: EIP1193CoreProvider,
	address: `0x${string}`,
	send: () => Promise<T>,
): Promise<T> {
	// Neither method is part of any EIP, hence the widened `request`, as for the other dev-node methods.
	const request = (method: string) =>
		(node.request as unknown as (args: {method: string; params: unknown[]}) => Promise<unknown>).call(node, {
			method,
			params: [address],
		});
	let ofNode = impersonations.get(node);
	if (!ofNode) {
		impersonations.set(node, (ofNode = new Map()));
	}
	let impersonation = ofNode.get(address);
	if (!impersonation) {
		ofNode.set(address, (impersonation = {senders: 0}));
	}
	// Counted before anything is awaited, so that a sender that is finishing does not end it.
	impersonation.senders++;
	try {
		await impersonation.ending;
		await request('hardhat_impersonateAccount');
		return await send();
	} finally {
		impersonation.senders--;
		if (impersonation.senders === 0) {
			impersonation.ending = request('hardhat_stopImpersonatingAccount').catch(() => {});
			await impersonation.ending;
		}
	}
}

/**
 * Sends, WITHOUT signing it, a transaction of an account rocketh holds the key of, which a fork run does
 * by default. `transaction` is already filled as if it were to be signed, so the fork prices and orders
 * it as the live network would. A node that cannot impersonate stops the run: signing instead is what the
 * user was told does not happen. So does a provider that would sign it on the way to the node, which
 * `providerSigns` describes.
 */
export async function sendWithoutSigning(
	node: EIP1193CoreProvider,
	transaction: EIP1193TransactionData,
	{
		forkedNetworkName,
		providerSigns,
		describeFailure,
	}: {
		forkedNetworkName: string;
		providerSigns: string | undefined;
		describeFailure: (error: unknown) => string;
	},
): Promise<`0x${string}`> {
	const from = transaction.from.toLowerCase() as `0x${string}`;
	if (providerSigns !== undefined) {
		throw new Error(
			`Could not send a transaction from ${from} on this fork of '${forkedNetworkName}': rocketh does not sign on ` +
				`a fork, and ${providerSigns}. Nothing was signed or sent.`,
		);
	}
	let impersonated = false;
	try {
		return await whileImpersonating(node, from, () => {
			impersonated = true;
			return node.request({method: 'eth_sendTransaction', params: [transaction]});
		});
	} catch (error) {
		if (impersonated) {
			throw error;
		}
		throw new Error(
			`Could not send a transaction from ${from} on this fork of '${forkedNetworkName}': rocketh does not sign on ` +
				`a fork, and the node refused to impersonate the account (hardhat_impersonateAccount: ` +
				`${describeFailure(error)}). Nothing was signed or sent.\n` +
				`Use a fork node that can, such as anvil or Hardhat, or have rocketh sign with ` +
				`environments.${forkedNetworkName}.whenForked.signTransactions: {onRealChainId: 'refuse'}, or 'allow'.`,
		);
	}
}

/**
 * `node` for the scripts of a fork run that does not sign: it refuses to send from an account rocketh
 * holds the key of. On the live network no node holds that key, so such a script fails there, and the
 * rehearsal must not pass because the fork node can send as anyone. That holds when the fork node lists the
 * account too: the list cannot tell a dev account from an impersonation, and the live node has neither.
 */
export function refusingSendsFromLocalAccounts(
	node: EIP1193CoreProvider,
	forkedNetworkName: string,
	isLocalAccount: (address: `0x${string}`) => boolean,
): EIP1193CoreProvider {
	const request = async (args: {method: string; params?: readonly unknown[]}) => {
		if (args.method === 'eth_sendTransaction') {
			const from = (args.params?.[0] as {from?: unknown} | undefined)?.from;
			if (typeof from === 'string' && isLocalAccount(from.toLowerCase() as `0x${string}`)) {
				throw new Error(
					`Refusing to send a transaction from ${from.toLowerCase()} through the node on this fork of ` +
						`'${forkedNetworkName}': it would fail on the live network, whose node does not hold the key of this ` +
						`account. rocketh does: send it with \`deploy\`, \`execute\` or \`tx\`, which sign it there.`,
				);
			}
		}
		return node.request(args as never);
	};
	return {request} as unknown as EIP1193CoreProvider;
}
