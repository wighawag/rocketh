/**
 * Tests for @rocketh/verifier - marking a proxy on Etherscan.
 *
 * Once `<name>_Proxy` is verified (by this run, or before), Etherscan is asked to mark it as a
 * proxy of the implementation the `<name>` record says it points to (`verifyproxycontract` with
 * `expectedimplementation`), so the explorer shows "Read/Write as Proxy". A proxy already marked
 * with that implementation is left alone, and a record that does not say its implementation is
 * not marked: Etherscan reads the proxy's slot itself, but rocketh only asks when its record says
 * what to expect.
 *
 * Etherscan may also verify the proxy on its own while this run's submission waits in its queue
 * (a similar match of a proxy contract it already knows). The status check, or the submission
 * itself, then answers "Already Verified": that counts as verified, so the proxy is still marked.
 */

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {submitSourcesToEtherscan} from '../src/etherscan.js';
import type {UnknownDeployments} from '@rocketh/core/types';

const PROXY = '0x13b81d3912c9bdbbc0c4e34e52c8142ba92ed8cd';
const IMPLEMENTATION = '0xc7e5727816279E6D4c3Ef78fEe15D3E9Eb4b82E6';

function record(address: string, extra: Record<string, unknown> = {}) {
	return {address, abi: [], metadata: '{}', argsData: '0x', ...extra} as any;
}

function proxiedDeployments(
	aliasExtra: Record<string, unknown> = {implementation: IMPLEMENTATION},
): UnknownDeployments {
	return {
		GreetingsRegistry: record(PROXY, aliasExtra),
		GreetingsRegistry_Implementation: record(IMPLEMENTATION),
		GreetingsRegistry_Proxy: record(PROXY),
	};
}

type Call = {action: string; params: URLSearchParams};

function mockFetch(responder: (call: Call) => unknown): {calls: Call[]; restore: () => void} {
	const calls: Call[] = [];
	const fake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(typeof input === 'string' ? input : input.toString());
		const params = init?.body ? new URLSearchParams(init.body as URLSearchParams) : url.searchParams;
		const call = {action: params.get('action') ?? '', params};
		calls.push(call);
		return new Response(JSON.stringify(responder(call)), {status: 200});
	});
	const original = (global as any).fetch;
	(global as any).fetch = fake;
	return {calls, restore: () => ((global as any).fetch = original)};
}

const ALREADY_VERIFIED = {status: '1', message: 'OK', result: '[]'};
const NOT_VERIFIED = {status: '0', message: 'NOTOK', result: 'Contract source code not verified'};

// a record with what a submission needs (a compilation target and a license)
function submittableRecord(address: string) {
	return record(address, {
		metadata: JSON.stringify({
			language: 'Solidity',
			compiler: {version: '0.8.10+commit.fc410830'},
			settings: {compilationTarget: {'solc_0.8/proxy/EIP173Proxy.sol': 'EIP173Proxy'}},
			sources: {
				'solc_0.8/proxy/EIP173Proxy.sol': {content: '// SPDX-License-Identifier: MIT\npragma solidity 0.8.10;'},
			},
		}),
	});
}

const MARKED = {
	status: '1',
	message: 'OK',
	result: `The proxy's (${PROXY}) implementation contract is found at ${IMPLEMENTATION.toLowerCase()} and is successfully updated.`,
};

function sourceCode(proxy: '0' | '1', implementation: string) {
	return {status: '1', message: 'OK', result: [{Proxy: proxy, Implementation: implementation}]};
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

async function verify(
	deployments: UnknownDeployments,
	deploymentNames: string[],
	options: {proxyMarking?: boolean} = {},
) {
	const promise = submitSourcesToEtherscan(
		{deployments, networkName: 'sepolia', chainId: '11155111', deploymentNames},
		{type: 'etherscan', apiKey: 'k', ...options},
	);
	await vi.runAllTimersAsync();
	await promise;
}

// the lines `verify` logs, with the fetch calls it made
async function verifyAndLog(
	deployments: UnknownDeployments,
	deploymentNames: string[],
	options: {proxyMarking?: boolean} = {},
): Promise<string[]> {
	const logged = vi.spyOn(console, 'log').mockImplementation(() => {});
	try {
		await verify(deployments, deploymentNames, options);
		return logged.mock.calls.map((args) => args.join(' '));
	} finally {
		logged.mockRestore();
	}
}

describe('@rocketh/verifier - etherscan proxy marking', () => {
	it('marks a verified proxy as a proxy of the implementation its record names', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			if (action === 'getsourcecode') return sourceCode('0', '');
			if (action === 'verifyproxycontract') return {status: '1', message: 'OK', result: 'proxy-guid'};
			if (action === 'checkproxyverification') {
				return {
					status: '1',
					message: 'OK',
					result: `The proxy's (${PROXY}) implementation contract is found at ${IMPLEMENTATION.toLowerCase()} and is successfully updated.`,
				};
			}
			return {};
		});

		await verify(proxiedDeployments(), ['GreetingsRegistry_Implementation', 'GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual([
			'getabi',
			'getabi',
			'getsourcecode',
			'verifyproxycontract',
			'checkproxyverification',
		]);
		const marking = calls.find((c) => c.action === 'verifyproxycontract')!;
		expect(marking.params.get('address')).toBe(PROXY);
		expect(marking.params.get('expectedimplementation')).toBe(IMPLEMENTATION);
		expect(calls.find((c) => c.action === 'checkproxyverification')!.params.get('guid')).toBe('proxy-guid');
	});

	it('leaves a proxy already marked with that implementation alone', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			if (action === 'getsourcecode') return sourceCode('1', IMPLEMENTATION.toLowerCase());
			return {};
		});

		await verify(proxiedDeployments(), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi', 'getsourcecode']);
	});

	it('does not mark a proxy that failed to verify', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return {status: '0', message: 'NOTOK', result: 'Contract source code not verified'};
			return {};
		});

		// the record's metadata has no compilationTarget: the submission is refused before any POST
		await verify(proxiedDeployments(), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi']);
	});

	it('does not mark a proxy whose `<name>` record does not say its implementation', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			return {};
		});

		await verify(proxiedDeployments({}), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi']);
	});

	it('does not treat a `_Proxy` record as a proxy when `<name>` is at another address', async () => {
		const deployments = proxiedDeployments();
		(deployments.GreetingsRegistry as any).address = '0x' + 'e'.repeat(40);
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			return {};
		});

		await verify(deployments, ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi']);
	});

	it('reports a refused marking without failing the run', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			if (action === 'getsourcecode') return sourceCode('0', '');
			if (action === 'verifyproxycontract') return {status: '1', message: 'OK', result: 'proxy-guid'};
			if (action === 'checkproxyverification') {
				return {
					status: '0',
					message: 'NOTOK',
					result: 'A corresponding implementation contract was unfortunately not detected for the proxy address.',
				};
			}
			return {};
		});

		await verify(proxiedDeployments(), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.filter((c) => c.action === 'checkproxyverification').length).toBe(1);
	});

	it('marks a proxy Etherscan verified on its own while the submission was queued ("Already Verified")', async () => {
		const deployments = {...proxiedDeployments(), GreetingsRegistry_Proxy: submittableRecord(PROXY)};
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return NOT_VERIFIED;
			if (action === 'verifysourcecode') return {status: '1', message: 'OK', result: 'source-guid'};
			if (action === 'checkverifystatus') return {status: '0', message: 'NOTOK', result: 'Already Verified'};
			if (action === 'getsourcecode') return sourceCode('0', '');
			if (action === 'verifyproxycontract') return {status: '1', message: 'OK', result: 'proxy-guid'};
			if (action === 'checkproxyverification') return MARKED;
			return {};
		});
		const logged = vi.spyOn(console, 'log').mockImplementation(() => {});

		await verify(deployments, ['GreetingsRegistry_Proxy']);
		restore();
		const lines = logged.mock.calls.map((args) => args.join(' '));
		logged.mockRestore();

		expect(calls.map((c) => c.action)).toEqual([
			'getabi',
			'verifysourcecode',
			'checkverifystatus',
			'getsourcecode',
			'verifyproxycontract',
			'checkproxyverification',
		]);
		expect(lines.some((line) => line.includes(`already verified: GreetingsRegistry_Proxy (${PROXY})`))).toBe(true);
		expect(lines.some((line) => line.includes('Failed to verify'))).toBe(false);
	});

	it('marks a proxy whose submission is answered "Contract source code already verified"', async () => {
		const deployments = {...proxiedDeployments(), GreetingsRegistry_Proxy: submittableRecord(PROXY)};
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return NOT_VERIFIED;
			if (action === 'verifysourcecode') {
				return {status: '0', message: 'NOTOK', result: 'Contract source code already verified'};
			}
			if (action === 'getsourcecode') return sourceCode('0', '');
			if (action === 'verifyproxycontract') return {status: '1', message: 'OK', result: 'proxy-guid'};
			if (action === 'checkproxyverification') return MARKED;
			return {};
		});
		const logged = vi.spyOn(console, 'log').mockImplementation(() => {});

		await verify(deployments, ['GreetingsRegistry_Proxy']);
		restore();
		const lines = logged.mock.calls.map((args) => args.join(' '));
		logged.mockRestore();

		expect(calls.map((c) => c.action)).toEqual([
			'getabi',
			'verifysourcecode',
			'getsourcecode',
			'verifyproxycontract',
			'checkproxyverification',
		]);
		expect(lines.some((line) => line.includes(`already verified: GreetingsRegistry_Proxy (${PROXY})`))).toBe(true);
		expect(lines.some((line) => line.includes('failed to submit'))).toBe(false);
	});

	it('leaves alone a proxy Etherscan shows with another implementation (upgraded outside rocketh), with a note', async () => {
		const UPGRADED = '0x' + 'f'.repeat(40);
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			if (action === 'getsourcecode') return sourceCode('1', UPGRADED);
			return {};
		});

		const lines = await verifyAndLog(proxiedDeployments(), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi', 'getsourcecode']);
		const note = lines.find((line) => line.includes(`already marked as a proxy of ${UPGRADED}`));
		expect(note).toBeDefined();
		expect(note).toContain(`the record GreetingsRegistry says ${IMPLEMENTATION}`);
		expect(note).toContain('upgraded');
		expect(lines.some((line) => /fail|did not mark/i.test(line))).toBe(false);
	});

	it('skips marking, in one line, on an explorer whose getsourcecode answer has no Proxy field', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			// an Etherscan-compatible explorer reached through --endpoint, without Etherscan's proxy fields
			if (action === 'getsourcecode') return {status: '1', message: 'OK', result: [{SourceCode: '...'}]};
			return {};
		});

		const lines = await verifyAndLog(proxiedDeployments(), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi', 'getsourcecode']);
		const skipLines = lines.filter((line) => line.includes('not marking GreetingsRegistry_Proxy'));
		expect(skipLines).toHaveLength(1);
		expect(skipLines[0]).toContain('--no-proxy-marking');
		expect(lines.some((line) => /fail|did not mark/i.test(line))).toBe(false);
	});

	it('skips marking when getsourcecode answers no contract list at all', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			if (action === 'getsourcecode') return {status: '0', message: 'NOTOK', result: 'Unknown action'};
			return {};
		});

		const lines = await verifyAndLog(proxiedDeployments(), ['GreetingsRegistry_Proxy']);
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi', 'getsourcecode']);
		expect(lines.filter((line) => line.includes('not marking GreetingsRegistry_Proxy'))).toHaveLength(1);
	});

	it('does not mark, nor ask about, any proxy with `proxyMarking: false` (--no-proxy-marking)', async () => {
		const {calls, restore} = mockFetch(({action}) => {
			if (action === 'getabi') return ALREADY_VERIFIED;
			return {};
		});

		await verify(proxiedDeployments(), ['GreetingsRegistry_Implementation', 'GreetingsRegistry_Proxy'], {
			proxyMarking: false,
		});
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi', 'getabi']);
	});
});
