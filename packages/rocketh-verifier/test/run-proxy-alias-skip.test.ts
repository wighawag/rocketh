/**
 * Tests for @rocketh/verifier - `run` says which proxy alias records it leaves out.
 *
 * `deployViaProxy` saves `<name>` at the proxy's address with the implementation's ABI and
 * sources. `run` does not submit it, and logs one line per such record naming the two records
 * that are verified instead (`<name>_Proxy`, `<name>_Implementation`).
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import type {UnknownDeployments} from '@rocketh/core/types';

const PROXY = '0x13b81d3912c9bdbbc0c4e34e52c8142ba92ed8cd';
const IMPLEMENTATION = '0xc7e5727816279E6D4c3Ef78fEe15D3E9Eb4b82E6';

function record(address: string, extra: Record<string, unknown> = {}) {
	return {address, abi: [], metadata: '{}', argsData: '0x', ...extra} as any;
}

const deployments: UnknownDeployments = {
	GreetingsRegistry: record(PROXY, {implementation: IMPLEMENTATION}),
	GreetingsRegistry_Implementation: record(IMPLEMENTATION),
	GreetingsRegistry_Proxy: record(PROXY),
};

vi.mock('@rocketh/node', () => ({
	loadDeploymentsFromFiles: async () => ({deployments, migrations: {}, chainId: '11155111'}),
}));

const {run} = await import('../src/index.js');

afterEach(() => {
	vi.restoreAllMocks();
});

describe('@rocketh/verifier - run', () => {
	it('logs the proxy alias it leaves out and submits only the other records', async () => {
		const fetched: string[] = [];
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = new URL(typeof input === 'string' ? input : input.toString());
			fetched.push(`${url.searchParams.get('action')} ${url.searchParams.get('address')}`);
			return new Response(JSON.stringify({status: '1', message: 'OK', result: '[]'}), {status: 200});
		});
		const logged = vi.spyOn(console, 'log').mockImplementation(() => {});

		await run({deployments: 'deployments'} as any, 'sepolia', {
			verifier: {type: 'etherscan', apiKey: 'k', proxyMarking: false},
			minInterval: 0,
		});
		const lines = logged.mock.calls.map((args) => args.join(' '));

		const skipLines = lines.filter((line) => line.startsWith('skipping '));
		expect(skipLines).toEqual([
			`skipping GreetingsRegistry (${PROXY}): it is a proxy's address recorded with its implementation's ABI and sources, which an explorer cannot match. The proxy and the implementation are verified from their own records (GreetingsRegistry_Proxy, GreetingsRegistry_Implementation).`,
		]);
		expect(fetched).toEqual([`getabi ${IMPLEMENTATION}`, `getabi ${PROXY}`]);
	});
});
