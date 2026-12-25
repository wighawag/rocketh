/**
 * Hardhat's `loadFixture` for any node: what a test's setup deploys is deployed once, and each test
 * starts from the state it left.
 */

import {AsyncLocalStorage} from 'node:async_hooks';

/** A provider of a node that has `evm_snapshot` and `evm_revert`. Any method table is accepted. */
export type FixtureProvider = {request(args: any): Promise<any>};

/** Runs a fixture once, and gives its state and its result back on every later call. */
export type FixtureLoader = <T>(fixture: () => Promise<T>) => Promise<T>;

/**
 * What loads wait for each other in: the loader itself, or one running fixture for those it loads, which
 * cannot wait for it to end. A snapshot is of the whole chain, so they go one at a time.
 */
type Queue = {last: Promise<unknown>; closed?: boolean; parent?: Queue};

type Loaded = {fixture: () => Promise<unknown>; snapshot: unknown; result: unknown};

const METHOD_NOT_FOUND = -32601;

/**
 * A `loadFixture` for the chain of `provider`: rocketh's in-process chain, webevm-node, anvil or
 * Hardhat. Make one per chain, and share it between the tests that use the chain.
 *
 * The first call with a fixture runs it on the chain as it stands and takes a snapshot. A later call
 * with the SAME function goes back to that snapshot and returns the same result. Going back drops the
 * fixtures loaded after it, since their state is gone from the chain: they run again when asked.
 */
export function createFixtureLoader(provider: FixtureProvider): FixtureLoader {
	/** In the order they were loaded, so everything after one was built on top of it. */
	let loaded: Loaded[] = [];
	const root: Queue = {last: Promise.resolve()};
	const running = new AsyncLocalStorage<Queue>();

	async function takeSnapshot(): Promise<unknown> {
		try {
			return await provider.request({method: 'evm_snapshot', params: []});
		} catch (cause) {
			if ((cause as {code?: unknown} | undefined)?.code !== METHOD_NOT_FOUND) {
				throw cause;
			}
			throw new Error(
				`loadFixture needs a node that can go back to an earlier state, and this one has no evm_snapshot. ` +
					`Use rocketh's in-process chain, webevm-node, anvil or Hardhat.`,
				{cause},
			);
		}
	}

	async function load(fixture: () => Promise<unknown>): Promise<unknown> {
		const index = loaded.findIndex((entry) => entry.fixture === fixture);
		if (index === -1) {
			const queue: Queue = {last: Promise.resolve(), parent: running.getStore() ?? root};
			let result: unknown;
			try {
				result = await running.run(queue, fixture);
			} finally {
				// what it loads without waiting ends before the snapshot; what comes later is not its own
				for (let last; last !== queue.last;) {
					last = queue.last;
					await last;
				}
				queue.closed = true;
			}
			loaded.push({fixture, snapshot: await takeSnapshot(), result});
			return result;
		}
		const entry = loaded[index];
		// whatever comes of it, the state of the later ones is not on the chain any more
		loaded = loaded.slice(0, index);
		if ((await provider.request({method: 'evm_revert', params: [entry.snapshot]})) !== true) {
			throw new Error(
				`loadFixture could not go back to the state of the fixture "${fixture.name}": the node no longer has its ` +
					`snapshot. A test probably called evm_revert with an older snapshot, or restarted the chain.`,
			);
		}
		// a snapshot can be used once
		loaded.push({...entry, snapshot: await takeSnapshot()});
		return entry.result;
	}

	return <T>(fixture: () => Promise<T>): Promise<T> => {
		if (fixture.name === '') {
			return Promise.reject(
				new Error(
					`loadFixture needs a named function: one written in the call is another function each time, so it would ` +
						`always run again. Declare it once and pass its name.`,
				),
			);
		}
		let queue = running.getStore() ?? root;
		while (queue.closed && queue.parent) {
			queue = queue.parent;
		}
		const run = queue.last.then(() => load(fixture));
		queue.last = run.catch(() => {});
		return run as Promise<T>;
	};
}
