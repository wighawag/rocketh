import type {EIP1193CoreProvider} from 'eip-1193';
import type {ResolvedExecutionParams} from '@rocketh/core/types';
import {endpointOf} from '../internal/endpoints.js';
import {logger} from '../internal/logging.js';
import {redactEndpoint, redactErrorText} from './unresolvableAccounts.js';

export type UnconfirmedForkErrorData = {
	/** The network the run was to simulate, which is also the environment's name. */
	readonly forkedNetworkName: string;
	/**
	 * The endpoint asked, already passed through `redactEndpoint`. Absent when rocketh did not open
	 * the connection itself, as in `UnresolvableAccountsErrorData`.
	 */
	readonly endpoint?: string;
};

export type UnconfirmedForkMessageOptions = {
	/**
	 * What to check, for an entry point that chooses the node itself (hardhat-deploy: the network
	 * `HARDHAT_FORK` creates). Replaces the default, which names `whenForked.rpcUrl`.
	 */
	readonly fix?: string;
};

/** What happened and why it is refused, then what to check. */
export function formatUnconfirmedForkMessage(
	{forkedNetworkName, endpoint}: UnconfirmedForkErrorData,
	options: UnconfirmedForkMessageOptions = {},
): string {
	const fix =
		options.fix ??
		`Check environments.${forkedNetworkName}.whenForked.rpcUrl, or the provider this run was given: it must be a ` +
			`node that forks '${forkedNetworkName}', for example \`anvil --fork-url <url>\` or a \`hardhat node\` with ` +
			`forking configured.\n` +
			`A fork whose node answers neither method cannot be used as one: declare it as an environment of its own and ` +
			`deploy to it as an ordinary run.`;
	return (
		`Refusing to run as a fork of '${forkedNetworkName}': the node${endpoint ? ` at ${endpoint}` : ''} did not confirm ` +
		`that it is a fork (neither anvil_nodeInfo nor hardhat_metadata reported one), so this run may be talking to the ` +
		`live network. No account was read and nothing was sent.\n` +
		fix
	);
}

/**
 * Raised when a run declared a fork is connected to a node that does not confirm it is one (ADR 0029).
 * `data` is what an entry point rebuilds its own message from (see `formatUnconfirmedForkMessage`).
 */
export class UnconfirmedForkError extends Error {
	readonly data: UnconfirmedForkErrorData;

	constructor(data: UnconfirmedForkErrorData) {
		super(formatUnconfirmedForkMessage(data));
		this.name = 'UnconfirmedForkError';
		this.data = data;
	}
}

/**
 * Whether the node a FORK run talks to confirms that it is a fork.
 *
 * Core cannot tell `HARDHAT_FORK` from `--is-fork` (both arrive as `{fork: <name>}`), and
 * `whenForked.rpcUrl` can point at a live endpoint by mistake, so a fork is not trusted as one
 * until its node says so. Two methods, either suffices:
 *
 * - `anvil_nodeInfo`: anvil answers a `forkConfig` whose `forkUrl` is the url it forks, and `null`
 *   when it forks nothing (measured on anvil 1.7.1).
 * - `hardhat_metadata`: a Hardhat node, and Hardhat's in-process engine (EDR) behind
 *   `HARDHAT_FORK`, answer a `forkedNetwork` object when forking and leave the key out otherwise
 *   (measured on Hardhat 3.12, EDR 0.15); anvil answers it too, with `null` when not forking.
 *
 * An error, a missing method or any other shape is "not confirmed". Neither method is part of any
 * EIP, so the provider is called through a widened `request`, as `evm_mine` and
 * `hardhat_impersonateAccount` are.
 */
async function nodeConfirmsAFork(provider: EIP1193CoreProvider): Promise<boolean> {
	const request = provider.request as unknown as (args: {method: string; params?: unknown[]}) => Promise<unknown>;
	try {
		const nodeInfo = (await request.call(provider, {method: 'anvil_nodeInfo', params: []})) as {
			forkConfig?: {forkUrl?: unknown} | null;
		} | null;
		const forkUrl = nodeInfo?.forkConfig?.forkUrl;
		if (typeof forkUrl === 'string' && forkUrl !== '') {
			return true;
		}
	} catch (err) {
		logger.debug(`anvil_nodeInfo failed, so it does not confirm a fork: ${redactErrorText(String(err))}`);
	}
	try {
		const metadata = (await request.call(provider, {method: 'hardhat_metadata', params: []})) as {
			forkedNetwork?: unknown;
		} | null;
		const forkedNetwork = metadata?.forkedNetwork;
		if (typeof forkedNetwork === 'object' && forkedNetwork !== null) {
			return true;
		}
	} catch (err) {
		logger.debug(`hardhat_metadata failed, so it does not confirm a fork: ${redactErrorText(String(err))}`);
	}
	return false;
}

/**
 * REFUSES a fork run whose node does not confirm it is a fork (ADR 0029). Off a fork it does nothing,
 * the node is not asked.
 *
 * Called by `createEnvironment`, which every path to a script goes through, before it reads an
 * account: a fork run acts as the simulated network's own accounts, and may be told to sign with their
 * keys (ADR 0030), so on a live endpoint it could send real transactions.
 */
export async function refuseUnconfirmedFork({
	environment,
	provider,
}: Pick<ResolvedExecutionParams, 'environment' | 'provider'>): Promise<void> {
	if (!environment.fork || (await nodeConfirmsAFork(provider))) {
		return;
	}
	const endpoint = endpointOf(provider);
	throw new UnconfirmedForkError({
		forkedNetworkName: environment.fork.networkName,
		...(endpoint !== undefined && {endpoint: redactEndpoint(endpoint)}),
	});
}
