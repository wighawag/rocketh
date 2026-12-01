/**
 * What rocketh knows about LOCAL DEV CHAIN IDS: the ids only a node on the operator's own machine
 * reports, and the convention range a dev node may use to start with a FRESH chain id, so that a
 * browser wallet (which caches nonces per chain id and does not notice a reset) sees a new chain
 * after a restart (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
 *
 * Browser-safe on purpose: `rocketh` also runs in the browser through `@rocketh/web`, so nothing
 * here reads `process.env`. Reading `DEV_CHAIN_ID` is `@rocketh/node`'s `localDevChainId()`.
 */

/**
 * The ids an environment DECLARES to say "this is my own dev node": hardhat and anvil (31337) and
 * the older ganache / geth dev default (1337).
 *
 * The convention range below NEVER joins this set. It is looked up by a configured or bucket id
 * (the lenient chain-id check, the default of `deleteDeploymentsIfDifferentGenesisHash`), and a
 * real chain that happened to use an in-range id would then get the dev reset and a warning
 * instead of a refusal.
 */
export const DECLARED_LOCAL_DEV_CHAIN_IDS: ReadonlySet<number> = new Set([31337, 1337]);

/**
 * The start of the instant the range counts from: 2026-01-01T00:00:00Z, in milliseconds.
 */
export const LOCAL_DEV_CHAIN_ID_EPOCH_MS = Date.UTC(2026, 0, 1);

/**
 * The first id of the convention range: `31337` followed by 10 digits of seconds since
 * {@link LOCAL_DEV_CHAIN_ID_EPOCH_MS}. Readable as "31337 + when", monotonic, stateless.
 *
 * A CONVENTION, not a reservation: nothing registers it (it was empty in chainlist's registry on
 * 2026-11-29). The whole range sits under MetaMask's `MAX_SAFE_CHAIN_ID` (4503599627370476,
 * MetaMask/core `controller-utils/src/constants.ts`) and under `Number.MAX_SAFE_INTEGER`.
 */
export const LOCAL_DEV_CHAIN_ID_RANGE_START = 313370000000000;

/** The last id of the convention range (seconds 9999999999 after the epoch, around year 2342). */
export const LOCAL_DEV_CHAIN_ID_RANGE_END = 313379999999999;

/** True when `id` lies in the convention range (and only there: 31337 and 1337 are not in it). */
export function isInLocalDevChainIdRange(id: number): boolean {
	return Number.isSafeInteger(id) && id >= LOCAL_DEV_CHAIN_ID_RANGE_START && id <= LOCAL_DEV_CHAIN_ID_RANGE_END;
}

/**
 * The NODE set: true for an id a local dev node may report, 31337, 1337, or an id inside the
 * convention range.
 *
 * Not the same question as "is this environment a dev environment": that one is asked of the
 * DECLARED id, against {@link DECLARED_LOCAL_DEV_CHAIN_IDS} only.
 */
export function isLocalDevChainId(id: number): boolean {
	return DECLARED_LOCAL_DEV_CHAIN_IDS.has(id) || isInLocalDevChainIdRange(id);
}

/**
 * A fresh id in the convention range for the instant `nowMs` (milliseconds since the Unix epoch,
 * as `Date.now()` returns): `31337` followed by the zero-padded seconds since 2026-01-01 UTC.
 *
 * Pure: the clock is a parameter, so the same instant always gives the same id. Two calls in the
 * same second therefore give the same id, and a clock set back can reuse one; both are accepted
 * (the app side still detects a genesis change). A clock before 2026-01-01 or past the range's
 * end THROWS rather than wrapping, since a wrapped id would silently collide with an older one.
 */
/** The clock reading as an ISO date when JavaScript can represent it, else the raw number. */
function describeClock(nowMs: number): string {
	const date = new Date(nowMs);
	return Number.isNaN(date.getTime()) ? `${nowMs} ms` : date.toISOString();
}

export function freshLocalDevChainId(nowMs: number): number {
	if (!Number.isFinite(nowMs)) {
		throw new Error(`freshLocalDevChainId: the clock reading ${nowMs} is not a number of milliseconds.`);
	}
	const seconds = Math.floor((nowMs - LOCAL_DEV_CHAIN_ID_EPOCH_MS) / 1000);
	if (seconds < 0) {
		throw new Error(
			`freshLocalDevChainId: the clock reads ${describeClock(nowMs)}, before 2026-01-01T00:00:00Z, ` +
				`where the local dev chain id range starts. Check the system clock.`,
		);
	}
	const id = LOCAL_DEV_CHAIN_ID_RANGE_START + seconds;
	if (id > LOCAL_DEV_CHAIN_ID_RANGE_END) {
		throw new Error(
			`freshLocalDevChainId: the clock reads ${describeClock(nowMs)}, past the end of the local dev ` +
				`chain id range (${LOCAL_DEV_CHAIN_ID_RANGE_END}).`,
		);
	}
	return id;
}
