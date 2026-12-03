/**
 * Tests for @rocketh/verifier - etherscan pacing and retries.
 *
 * Etherscan's free tier answers "Max calls per sec rate limit reached (3/sec)" past 3 calls a
 * second, and "Unable to locate ContractCode" for a contract it has not indexed yet (about a
 * minute after the deployment, longer for one made by a factory). Both are transient: requests
 * are spaced by 350 ms by default, and retried with a growing delay, a bounded number of times.
 */

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {submitSourcesToEtherscan} from '../src/etherscan.js';
import type {UnknownDeployments} from '@rocketh/core/types';

function makeMetadata() {
	return JSON.stringify({
		language: 'Solidity',
		compiler: {version: '0.8.24+commit.e11b9ed9'},
		settings: {compilationTarget: {'contracts/Token.sol': 'Token'}},
		sources: {'contracts/Token.sol': {content: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0;'}},
	});
}

function makeDeployment(address: string) {
	return {address: address as `0x${string}`, abi: [], metadata: makeMetadata(), argsData: '0x'} as any;
}

const RATE_LIMITED = {status: '0', message: 'NOTOK', result: 'Max calls per sec rate limit reached (3/sec)'};
const NOT_INDEXED = {status: '0', message: 'NOTOK', result: 'Unable to locate ContractCode at 0xaaaa'};
const NOT_VERIFIED = {status: '0', message: 'NOTOK', result: 'Contract source code not verified'};

type Call = {url: string; at: number; action: string};

function mockFetch(responder: (action: string, call: number) => unknown): {calls: Call[]; restore: () => void} {
	const calls: Call[] = [];
	const fake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input.toString();
		const action =
			new URL(url).searchParams.get('action') ??
			new URLSearchParams(init?.body as URLSearchParams | undefined).get('action') ??
			'';
		calls.push({url, at: Date.now(), action});
		return new Response(JSON.stringify(responder(action, calls.filter((c) => c.action === action).length)), {
			status: 200,
		});
	});
	const original = (global as any).fetch;
	(global as any).fetch = fake;
	return {calls, restore: () => ((global as any).fetch = original)};
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe('@rocketh/verifier - etherscan pacing', () => {
	it('spaces requests by 350 ms by default', async () => {
		const deployments: UnknownDeployments = {
			A: makeDeployment('0x' + 'a'.repeat(40)),
			B: makeDeployment('0x' + 'b'.repeat(40)),
			C: makeDeployment('0x' + 'c'.repeat(40)),
		};
		// every contract already verified: one getabi each
		const {calls, restore} = mockFetch(() => ({status: '1', message: 'OK', result: '[]'}));

		const promise = submitSourcesToEtherscan(
			{deployments, networkName: 'sepolia', chainId: '11155111'},
			{
				type: 'etherscan',
				apiKey: 'k',
			},
		);
		await vi.runAllTimersAsync();
		await promise;
		restore();

		expect(calls.map((c) => c.action)).toEqual(['getabi', 'getabi', 'getabi']);
		expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(350);
		expect(calls[2].at - calls[1].at).toBeGreaterThanOrEqual(350);
	});

	it('takes minInterval instead of the default, and 0 does not wait', async () => {
		const deployments: UnknownDeployments = {
			A: makeDeployment('0x' + 'a'.repeat(40)),
			B: makeDeployment('0x' + 'b'.repeat(40)),
		};
		const {calls, restore} = mockFetch(() => ({status: '1', message: 'OK', result: '[]'}));

		await submitSourcesToEtherscan(
			{deployments, networkName: 'sepolia', chainId: '11155111', minInterval: 0},
			{type: 'etherscan', apiKey: 'k'},
		);
		restore();

		expect(calls.length).toBe(2);
		expect(calls[1].at - calls[0].at).toBe(0);
	});
});

describe('@rocketh/verifier - etherscan retries', () => {
	it('retries a rate-limited request, then goes on', async () => {
		const deployments: UnknownDeployments = {Token: makeDeployment('0x' + 'a'.repeat(40))};
		const {calls, restore} = mockFetch((action, n) => {
			if (action === 'getabi') {
				return n === 1 ? RATE_LIMITED : NOT_VERIFIED;
			}
			if (action === 'verifysourcecode') {
				return n === 1 ? RATE_LIMITED : {status: '1', message: 'OK', result: 'guid'};
			}
			if (action === 'checkverifystatus') {
				return {status: '1', message: 'OK', result: 'Pass - Verified'};
			}
			return {};
		});

		const promise = submitSourcesToEtherscan(
			{deployments, networkName: 'sepolia', chainId: '11155111'},
			{
				type: 'etherscan',
				apiKey: 'k',
			},
		);
		await vi.runAllTimersAsync();
		await promise;
		restore();

		expect(calls.map((c) => c.action)).toEqual([
			'getabi',
			'getabi',
			'verifysourcecode',
			'verifysourcecode',
			'checkverifystatus',
		]);
		expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(1000);
	});

	it('gives up on a rate limit after a bounded number of retries', async () => {
		const deployments: UnknownDeployments = {Token: makeDeployment('0x' + 'a'.repeat(40))};
		const {calls, restore} = mockFetch((action) => (action === 'getabi' ? NOT_VERIFIED : RATE_LIMITED));

		const promise = submitSourcesToEtherscan(
			{deployments, networkName: 'sepolia', chainId: '11155111'},
			{
				type: 'etherscan',
				apiKey: 'k',
			},
		);
		await vi.runAllTimersAsync();
		await promise;
		restore();

		// the first attempt and 3 retries
		expect(calls.filter((c) => c.action === 'verifysourcecode').length).toBe(4);
		expect(calls.filter((c) => c.action === 'checkverifystatus').length).toBe(0);
	});

	it('waits for a contract Etherscan has not indexed yet, then submits it', async () => {
		const deployments: UnknownDeployments = {Token: makeDeployment('0x' + 'a'.repeat(40))};
		const {calls, restore} = mockFetch((action, n) => {
			if (action === 'getabi') {
				return NOT_VERIFIED;
			}
			if (action === 'verifysourcecode') {
				return n <= 2 ? NOT_INDEXED : {status: '1', message: 'OK', result: 'guid'};
			}
			return {status: '1', message: 'OK', result: 'Pass - Verified'};
		});

		const promise = submitSourcesToEtherscan(
			{deployments, networkName: 'sepolia', chainId: '11155111'},
			{
				type: 'etherscan',
				apiKey: 'k',
			},
		);
		await vi.runAllTimersAsync();
		await promise;
		restore();

		const submissions = calls.filter((c) => c.action === 'verifysourcecode');
		expect(submissions.length).toBe(3);
		expect(submissions[1].at - submissions[0].at).toBeGreaterThanOrEqual(10_000);
		expect(calls.filter((c) => c.action === 'checkverifystatus').length).toBe(1);
	});

	it('stops waiting for indexing after a bounded number of retries', async () => {
		const deployments: UnknownDeployments = {Token: makeDeployment('0x' + 'a'.repeat(40))};
		const {calls, restore} = mockFetch((action) => (action === 'getabi' ? NOT_VERIFIED : NOT_INDEXED));

		const promise = submitSourcesToEtherscan(
			{deployments, networkName: 'sepolia', chainId: '11155111'},
			{
				type: 'etherscan',
				apiKey: 'k',
			},
		);
		await vi.runAllTimersAsync();
		await promise;
		restore();

		// the first attempt and 5 retries
		expect(calls.filter((c) => c.action === 'verifysourcecode').length).toBe(6);
	});
});
