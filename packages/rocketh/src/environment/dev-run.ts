import type {ResolvedUserConfig} from '../types.js';
import {DECLARED_LOCAL_DEV_CHAIN_IDS, isInLocalDevChainIdRange, isLocalDevChainId} from './dev-chain-id.js';

/**
 * Whether a run is a DEV RUN: the environment declares a local dev id AND the node reports one
 * (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
 *
 * - `declaredChainId` must be in {@link DECLARED_LOCAL_DEV_CHAIN_IDS} (31337 or 1337). An
 *   environment that declares nothing, a real network's id, or an id inside the convention range
 *   is never a dev run.
 * - `nodeChainId` must be in the NODE set ({@link isLocalDevChainId}: 31337, 1337 or the range),
 *   so a `localhost` pointed at anything else (an `anvil --fork-url` reporting 1, a private
 *   devnet, an L2 nobody described) is not a dev run.
 * - EXCEPT an in-range node id that has its own `chains` entry: viem describes no chain in the
 *   range, so such an entry can only be the user's, and it makes that id a real network.
 *
 * Requiring both halves is what keeps a `localhost` pointed at a long-lived chain from ever being
 * treated as dev. There is no environment flag: `chain: 31337` on `localhost` is the opt-in.
 *
 * Only meaningful off a fork: a fork run simulates one chain and talks to another (ADR 0014) and
 * never consults this.
 *
 * For `@rocketh/export`, which has no node to ask, the RECORDED id stands in for `nodeChainId`.
 */
export function isDevRun(
	config: Pick<ResolvedUserConfig, 'chains'>,
	declaredChainId: number | undefined,
	nodeChainId: number,
): boolean {
	if (declaredChainId === undefined || !DECLARED_LOCAL_DEV_CHAIN_IDS.has(declaredChainId)) {
		return false;
	}
	return isDevNodeChainId(config, nodeChainId);
}

/**
 * Whether `chainId` is one a DEV node may report, given this config: 31337, 1337, or an id in the
 * convention range that the config does not describe in `chains` (an in-range id with a `chains`
 * entry is the user's real network). The node half of {@link isDevRun}.
 *
 * Also asked of a RECORDED chain id before records are moved aside on a chain id change: records
 * are only ever moved when they too were made on a dev chain, so a `localhost` that was pointed at
 * a long-lived chain and then back at a dev node never loses the long-lived chain's records.
 */
export function isDevNodeChainId(config: Pick<ResolvedUserConfig, 'chains'>, chainId: number): boolean {
	if (!isLocalDevChainId(chainId)) {
		return false;
	}
	return !(isInLocalDevChainIdRange(chainId) && config.chains?.[chainId] !== undefined);
}

/**
 * The `chains` bucket a DEV RUN reads its configuration from (tags, `autoMine`, properties, info,
 * the reset default), whatever the runtime: `chains[31337]` when the node's id is in the
 * convention range (whatever the declared dev id), else the DECLARED id's bucket. The node's own id
 * still goes into `info.id` and every transaction; only the configuration comes from here.
 *
 * Keying the bucket by the node's id instead would make the result depend on whether the runtime
 * prefills `chains` (`@rocketh/node` does, from viem; `@rocketh/web`, a programmatic
 * `resolveConfig` and the test harness do not). Call it only for a run {@link isDevRun} accepted.
 */
export function devRunConfigurationChainId(declaredChainId: number, nodeChainId: number): number {
	return isInLocalDevChainIdRange(nodeChainId) ? 31337 : declaredChainId;
}
