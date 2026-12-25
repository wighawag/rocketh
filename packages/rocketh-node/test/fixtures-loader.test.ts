/**
 * `createFixtureLoader`, on real chains: the in-process one, and anvil when it is installed.
 */
import {afterEach, describe, expect, it} from 'vitest';
import {createFixtureLoader, type FixtureProvider} from '../src/fixtures.js';
import {createInProcessChain} from '../src/in-process-chain.js';
import {anvilInstalled, startAnvil} from './support/anvil.js';

const ACCOUNT = '0x1111111111111111111111111111111111111111';

const stops: (() => unknown)[] = [];
afterEach(async () => {
	for (const stop of stops.splice(0)) await stop();
});

const chains: [string, () => Promise<FixtureProvider>][] = [
	[
		'the in-process chain',
		async () => {
			const chain = await createInProcessChain();
			stops.push(() => chain.close());
			return chain.provider;
		},
	],
	...(anvilInstalled
		? [
				[
					'anvil',
					async () => {
						const anvil = await startAnvil();
						stops.push(() => anvil.stop());
						return anvil.provider;
					},
				] as [string, () => Promise<FixtureProvider>],
			]
		: []),
];

/** The balance of one account stands for the state of the chain. */
function balanceOn(provider: FixtureProvider) {
	return {
		get: async () => Number(await provider.request({method: 'eth_getBalance', params: [ACCOUNT, 'latest']})),
		set: (value: number) =>
			provider.request({method: 'hardhat_setBalance', params: [ACCOUNT, `0x${value.toString(16)}`]}),
	};
}

describe.each(chains)('loadFixture on %s', (_name, start) => {
	it('runs a fixture once, and gives every test the state and the result it left', async () => {
		const provider = await start();
		const balance = balanceOn(provider);
		const loadFixture = createFixtureLoader(provider);
		let runs = 0;
		async function rich() {
			runs++;
			await balance.set(5);
			return {account: ACCOUNT};
		}

		const first = await loadFixture(rich);
		for (const spent of [1, 2, 3]) {
			expect(await balance.get()).toBe(5);
			await balance.set(spent);
			expect(await loadFixture(rich)).toBe(first);
		}

		expect(await balance.get()).toBe(5);
		expect(runs).toBe(1);
	});

	it('keeps several fixtures, and runs again one whose state an older one took away', async () => {
		const provider = await start();
		const balance = balanceOn(provider);
		const loadFixture = createFixtureLoader(provider);
		const runs: string[] = [];
		async function base() {
			runs.push('base');
			await balance.set(1);
		}
		async function more() {
			runs.push('more');
			await loadedValue(10);
		}
		const loadedValue = async (extra: number) => balance.set((await balance.get()) + extra);

		await loadFixture(base);
		await loadFixture(more);
		expect(await balance.get()).toBe(11);
		await balance.set(99);
		await loadFixture(more);
		expect(await balance.get()).toBe(11);
		await loadFixture(base);
		expect(await balance.get()).toBe(1);
		await loadFixture(more);
		expect(await balance.get()).toBe(11);
		expect(runs).toEqual(['base', 'more', 'more']);
	});

	it('lets a fixture build on another one', {timeout: 5000}, async () => {
		const provider = await start();
		const balance = balanceOn(provider);
		const loadFixture = createFixtureLoader(provider);
		const runs: string[] = [];
		async function base() {
			runs.push('base');
			await balance.set(1);
			return 'base';
		}
		async function more() {
			runs.push('more');
			const from = await loadFixture(base);
			await balance.set((await balance.get()) + 10);
			return `more on ${from}`;
		}

		expect(await loadFixture(more)).toBe('more on base');
		await balance.set(99);
		expect(await loadFixture(more)).toBe('more on base');
		expect(await balance.get()).toBe(11);
		await loadFixture(base);
		expect(await balance.get()).toBe(1);
		expect(runs).toEqual(['more', 'base']);
	});

	it('says that the snapshot is gone, and recovers', async () => {
		const provider = await start();
		const balance = balanceOn(provider);
		const loadFixture = createFixtureLoader(provider);
		const outer = await provider.request({method: 'evm_snapshot', params: []});
		async function rich() {
			await balance.set(5);
		}
		await loadFixture(rich);
		await provider.request({method: 'evm_revert', params: [outer]});

		await expect(loadFixture(rich)).rejects.toThrow('"rich": the node no longer has its snapshot');
		await loadFixture(rich);
		expect(await balance.get()).toBe(5);
	});
});

describe('loadFixture', () => {
	/** A node made of its snapshots, whose `request` needs its `this` as `JSONRPCHTTPProvider` does. */
	class Node {
		calls: string[] = [];
		async request({method}: {method: string}) {
			this.calls.push(method);
			return method === 'evm_revert' ? true : '0x1';
		}
	}

	it('runs one at a time, however it is called', async () => {
		const node = new Node();
		const loadFixture = createFixtureLoader(node);
		async function slow() {
			await new Promise((resolve) => setTimeout(resolve, 10));
			node.calls.push('ran');
		}
		await Promise.all([loadFixture(slow), loadFixture(slow)]);
		expect(node.calls).toEqual(['ran', 'evm_snapshot', 'evm_revert', 'evm_snapshot']);
	});

	it('runs one at a time those a fixture loads together, and waits for one it forgot', async () => {
		const node = new Node();
		const loadFixture = createFixtureLoader(node);
		const step = async (name: string) => {
			node.calls.push(`${name} starts`);
			await new Promise((resolve) => setTimeout(resolve, 5));
			node.calls.push(`${name} ends`);
		};
		const a = async () => step('a');
		const b = async () => step('b');
		const forgotten = async () => step('forgotten');
		let afterwards: Promise<unknown> | undefined;
		async function all() {
			await Promise.all([loadFixture(a), loadFixture(b), loadFixture(a)]);
			void loadFixture(forgotten);
			afterwards = new Promise((resolve) => setTimeout(resolve, 30)).then(() => loadFixture(b));
		}

		await loadFixture(all);
		await afterwards;

		expect(node.calls).toEqual([
			...['a starts', 'a ends', 'evm_snapshot', 'b starts', 'b ends', 'evm_snapshot'],
			// a again, from its snapshot, which drops b
			...['evm_revert', 'evm_snapshot', 'forgotten starts', 'forgotten ends', 'evm_snapshot'],
			'evm_snapshot', // all
			...['b starts', 'b ends', 'evm_snapshot'],
		]);
	});

	it('does not keep a fixture that failed', async () => {
		const loadFixture = createFixtureLoader(new Node());
		let runs = 0;
		async function flaky() {
			if (++runs === 1) throw new Error('not yet');
			return runs;
		}
		await expect(loadFixture(flaky)).rejects.toThrow('not yet');
		expect(await loadFixture(flaky)).toBe(2);
	});

	it('refuses a function that is another one each time', async () => {
		await expect(createFixtureLoader(new Node())(async () => 1)).rejects.toThrow('needs a named function');
	});

	it('says which method the node lacks, and hides no other failure', async () => {
		async function fixture() {}
		const failing = (error: unknown) => ({
			request: async () => {
				throw error;
			},
		});
		await expect(createFixtureLoader(failing({code: -32601, message: 'no'}))(fixture)).rejects.toThrow(
			'this one has no evm_snapshot',
		);
		const other = new Error('connection lost');
		await expect(createFixtureLoader(failing(other))(fixture)).rejects.toBe(other);
	});
});
