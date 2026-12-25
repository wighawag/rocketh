import type {Abi, AbiEvent} from 'abitype';
import {decodeEventLog, decodeFunctionData, toEventSelector} from 'viem';
import {decodeRevertData, formatArgument, signatureMatchingSelector} from './revert.js';

/** A contract whose calls, events and errors can be named: a deployment record has all it takes. */
export type KnownContract = {name: string; address: `0x${string}`; abi: Abi};

/**
 * Says in words what a transaction did. Each method answers `undefined` for what no known contract
 * declares, and none of them throws.
 */
export type ContractDecoder = {
	/** The name of the contract at `address`. */
	nameOf(address: `0x${string}`): string | undefined;
	/** `Registry.setMessage("hello")` */
	call(to: `0x${string}`, data: `0x${string}`): string | undefined;
	/**
	 * `Registry emitted MessageChanged(user: 0x..., message: "hello")`. The code behind a proxy is not all in
	 * the proxy's own record, so what that one does not declare is looked for in the others.
	 */
	event(log: {address: `0x${string}`; topics: readonly `0x${string}`[]; data: `0x${string}`}): string | undefined;
	/**
	 * `InvalidMessage("")`. A contract further down the call may have thrown it, so the errors of `to`
	 * are looked at first, then those of every contract: when several declare that selector with another
	 * meaning, all the readings are given, joined by "or".
	 */
	revert(data: `0x${string}`, to?: `0x${string}` | null): string | undefined;
};

/** Longer than this, an argument of a call or an event is cut: calldata can hold a whole contract. */
const LONGEST_ARGUMENT = 200;

function formatCut(value: unknown): string {
	const text = formatArgument(value);
	return text.length > LONGEST_ARGUMENT ? `${text.slice(0, LONGEST_ARGUMENT)}... (${text.length} characters)` : text;
}

/**
 * The name to show among those of the records at one address: the name `N` such that every other one
 * is `N_<something>`, since that is how extensions name the records they write next to the one the user
 * deployed (`N_Proxy`, `N_DiamondProxy`, `N_Router`). With no such name, the shortest, then the first
 * alphabetically, so it does not depend on the order the records were read in.
 */
export function baseRecordName(names: readonly string[]): string | undefined {
	const sorted = [...names].sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
	return (
		sorted.find((candidate) => sorted.every((name) => name === candidate || name.startsWith(`${candidate}_`))) ??
		sorted[0]
	);
}

/** The event of `abi` a log is of. Two that differ in what they index have the same topic. */
function decodeLog(abi: Abi, topics: readonly `0x${string}`[], data: `0x${string}`) {
	for (const event of abi) {
		try {
			if (event.type !== 'event' || event.anonymous || toEventSelector(event) !== topics[0]) {
				continue;
			}
			const {args} = decodeEventLog({abi: [event], topics: topics as [`0x${string}`], data});
			return {event, args: args as unknown};
		} catch {
			// a malformed entry, or one that indexes another number of arguments than the log has topics
		}
	}
	return undefined;
}

function formatEvent({name, inputs}: AbiEvent, args: unknown): string {
	const values = (args ?? {}) as Record<string | number, unknown>;
	const isNamed = !Array.isArray(args);
	const parts = inputs.map((input, i) => {
		const value = formatCut(values[isNamed && input.name ? input.name : i]);
		return input.name ? `${input.name}: ${value}` : value;
	});
	return `${name}(${parts.join(', ')})`;
}

/**
 * A decoder of what the given contracts do. Several at one address (a proxy's records) are one contract.
 * One without a name, an address or an ABI is left out: records are read from files that nothing checked.
 */
export function createContractDecoder(contracts: Iterable<KnownContract>): ContractDecoder {
	const all = [...contracts]
		.filter(
			(contract) =>
				typeof contract?.name === 'string' && typeof contract.address === 'string' && Array.isArray(contract.abi),
		)
		.map((contract) => ({...contract, abi: contract.abi.filter(Boolean)}));
	const byAddress = new Map<string, {names: string[]; abi: Abi}>();
	for (const {name, address, abi} of all) {
		const at = byAddress.get(address.toLowerCase());
		byAddress.set(address.toLowerCase(), {
			names: [...(at?.names ?? []), name],
			abi: [...(at?.abi ?? []), ...abi],
		});
	}
	const at = (address: `0x${string}`) => byAddress.get(address.toLowerCase());
	const nameOf = (address: `0x${string}`) => baseRecordName(at(address)?.names ?? []);

	return {
		nameOf,
		call(to, data) {
			const known = at(to);
			if (!known) {
				return undefined;
			}
			try {
				const {functionName, args} = decodeFunctionData({abi: known.abi, data});
				return `${nameOf(to)}.${functionName}(${(args ?? []).map(formatCut).join(', ')})`;
			} catch {
				return undefined;
			}
		},
		event({address, topics, data}) {
			for (const abi of [at(address)?.abi ?? [], ...all.map((contract) => contract.abi)]) {
				const decoded = decodeLog(abi, topics, data);
				if (decoded) {
					return `${nameOf(address) ?? address} emitted ${formatEvent(decoded.event, decoded.args)}`;
				}
			}
			return undefined;
		},
		revert(data, to) {
			const own = to ? at(to)?.abi : undefined;
			if (signatureMatchingSelector(data, own ?? [])) {
				return decodeRevertData(data, own);
			}
			const readings = new Set<string>();
			for (const {abi} of all) {
				if (signatureMatchingSelector(data, abi)) {
					readings.add(decodeRevertData(data, abi));
				}
			}
			return readings.size > 0 ? [...readings].join(' or ') : undefined;
		},
	};
}

/** What `decoderOfDeployments` reads of a deployment record. */
type RecordsByName = Record<string, {address: `0x${string}`; abi: Abi}>;

/**
 * A decoder of what the contracts with a deployment record do, and `own`, the ABI a caller gave for the
 * contract it calls or creates, which may have no record (yet).
 */
export function decoderOfDeployments(deployments: RecordsByName, own?: KnownContract): ContractDecoder {
	const records = Object.entries(deployments).map(([name, {address, abi}]) => ({name, address, abi}));
	return createContractDecoder(own ? [own, ...records] : records);
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/**
 * The reason in the revert data of a call to `to`, whichever contract threw it: that one, whose ABI the
 * caller may give, or another one further down the call that has a record in `deployments`.
 */
export function revertReasonFrom(
	deployments: RecordsByName,
	data: `0x${string}`,
	to: `0x${string}` | null | undefined,
	abi: Abi | undefined,
): string {
	// a creation has no address yet, and its own errors come first all the same
	const address = to ?? ZERO_ADDRESS;
	const own = abi && {name: address, address, abi};
	return decoderOfDeployments(deployments, own).revert(data, address) ?? decodeRevertData(data);
}
