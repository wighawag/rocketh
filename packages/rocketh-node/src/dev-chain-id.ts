import {
	LOCAL_DEV_CHAIN_ID_RANGE_END,
	LOCAL_DEV_CHAIN_ID_RANGE_START,
	freshLocalDevChainId,
	isLocalDevChainId,
} from 'rocketh';

/** The environment variable {@link localDevChainId} reads. */
export const DEV_CHAIN_ID_ENV_VAR = 'DEV_CHAIN_ID';

export type LocalDevChainIdOptions = {
	/**
	 * Accept ANY positive integer from `DEV_CHAIN_ID`, not only a local dev id.
	 *
	 * Off by default, and only settable in code (or with the bin's `--allow-any-id`), never through
	 * the variable alone: `DEV_CHAIN_ID=1` or `11155111` would give a dev node a real network's id,
	 * its records would land in that network's bucket, and a wallet would sign dev transactions for
	 * a real chain.
	 */
	allowAnyId?: boolean;
};

/** Thrown when `DEV_CHAIN_ID` holds a value {@link localDevChainId} refuses. */
export class LocalDevChainIdError extends Error {
	readonly value: string;
	constructor(value: string, message: string) {
		super(message);
		this.name = 'LocalDevChainIdError';
		this.value = value;
	}
}

const ACCEPTED_VALUES =
	`unset or empty (31337), 31337, 1337, an integer from ${LOCAL_DEV_CHAIN_ID_RANGE_START} to ` +
	`${LOCAL_DEV_CHAIN_ID_RANGE_END}, or "fresh" (a new id in that range from the clock)`;

/**
 * The chain id a local dev node should start with, read from `DEV_CHAIN_ID`
 * (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
 *
 * - unset or empty: 31337, today's default, so nothing changes unless a user opts in
 * - `31337`, `1337`, or an integer inside the convention range: that id
 * - `fresh`: a new id in the convention range from the clock (`freshLocalDevChainId(Date.now())`)
 *
 * Anything else is REFUSED with a message naming the accepted values, unless
 * `{allowAnyId: true}` forces it.
 *
 * `fresh` is evaluated on EVERY call, so it gives another id each time the config that calls it
 * is loaded (once per second at most). Only the process that STARTS the node may rely on the
 * value; another process loading the same config should read the node's id over HTTP, which
 * rocketh does for a dev run.
 */
export function localDevChainId(options?: LocalDevChainIdOptions): number {
	const raw = process.env[DEV_CHAIN_ID_ENV_VAR];
	const value = raw?.trim() ?? '';

	if (value === '') {
		return 31337;
	}
	if (value === 'fresh') {
		return freshLocalDevChainId(Date.now());
	}

	const id = /^[0-9]+$/.test(value) ? Number(value) : Number.NaN;
	if (!Number.isSafeInteger(id) || id <= 0) {
		throw new LocalDevChainIdError(
			value,
			`${DEV_CHAIN_ID_ENV_VAR}=${JSON.stringify(value)} is not a chain id. Accepted: ${ACCEPTED_VALUES}.`,
		);
	}
	if (options?.allowAnyId || isLocalDevChainId(id)) {
		return id;
	}
	throw new LocalDevChainIdError(
		value,
		`${DEV_CHAIN_ID_ENV_VAR}=${value} is not a local dev chain id: a dev node with a real network's id would ` +
			`have its records land in that network's configuration and a wallet would sign dev transactions for a ` +
			`real chain. Accepted: ${ACCEPTED_VALUES}. To force another id, call localDevChainId({allowAnyId: true}) ` +
			`in code, or pass --allow-any-id to rocketh-dev-chain-id.`,
	);
}
