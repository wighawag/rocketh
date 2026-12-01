/**
 * Local dev chain ids (ADR 0020): the NODE set a dev node may report, and the convention range a
 * dev node may use to start with a FRESH id, `31337` followed by 10 digits of seconds since
 * 2026-01-01 UTC.
 *
 * Imported from the package root on purpose: these are part of `rocketh`'s public surface, and
 * `@rocketh/node`'s `localDevChainId()` and `rocketh-dev-chain-id` bin build on them.
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import {
	DECLARED_LOCAL_DEV_CHAIN_IDS,
	LOCAL_DEV_CHAIN_ID_RANGE_END,
	LOCAL_DEV_CHAIN_ID_RANGE_START,
	freshLocalDevChainId,
	isInLocalDevChainIdRange,
	isLocalDevChainId,
} from '../src/index.js';

/** MetaMask's bound on a chain id (MetaMask/core `controller-utils/src/constants.ts`). */
const METAMASK_MAX_SAFE_CHAIN_ID = 4503599627370476;

describe('isLocalDevChainId: the ids a local dev node may report', () => {
	it.each([31337, 1337, 313370000000000, 313370000000001, 313379999999999])('accepts %d', (id) => {
		expect(isLocalDevChainId(id)).toBe(true);
	});

	it.each([1, 11155111, 313369999999999, 313380000000000, 0, -31337, 31337.5, Number.NaN])('refuses %d', (id) => {
		expect(isLocalDevChainId(id)).toBe(false);
	});

	it('keeps the range out of the DECLARED set, which stays {31337, 1337}', () => {
		expect([...DECLARED_LOCAL_DEV_CHAIN_IDS].sort()).toEqual([1337, 31337]);
		expect(isInLocalDevChainIdRange(31337)).toBe(false);
		expect(isInLocalDevChainIdRange(1337)).toBe(false);
	});

	it("keeps the whole range under MetaMask's MAX_SAFE_CHAIN_ID and JavaScript's safe integers", () => {
		expect(LOCAL_DEV_CHAIN_ID_RANGE_START).toBe(313370000000000);
		expect(LOCAL_DEV_CHAIN_ID_RANGE_END).toBe(313379999999999);
		expect(LOCAL_DEV_CHAIN_ID_RANGE_END).toBeLessThan(METAMASK_MAX_SAFE_CHAIN_ID);
		expect(Number.isSafeInteger(LOCAL_DEV_CHAIN_ID_RANGE_END)).toBe(true);
	});
});

describe('freshLocalDevChainId: 31337 followed by the seconds since 2026-01-01 UTC', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('is the range start at the epoch itself', () => {
		expect(freshLocalDevChainId(Date.UTC(2026, 0, 1))).toBe(313370000000000);
	});

	it('counts whole seconds, zero-padded into 10 digits', () => {
		const nowMs = Date.UTC(2026, 0, 1) + 1_234_567 * 1000 + 999;
		expect(freshLocalDevChainId(nowMs)).toBe(313370001234567);
		expect(String(freshLocalDevChainId(nowMs))).toBe('31337' + '0001234567');
	});

	it('is deterministic for a given clock and in the range', () => {
		const nowMs = Date.UTC(2026, 11, 1, 10, 0, 0);
		const id = freshLocalDevChainId(nowMs);
		expect(freshLocalDevChainId(nowMs)).toBe(id);
		expect(isLocalDevChainId(id)).toBe(true);
	});

	it('reads no environment variable', () => {
		vi.stubEnv('DEV_CHAIN_ID', '1337');
		expect(freshLocalDevChainId(Date.UTC(2026, 0, 1))).toBe(313370000000000);
	});

	it('throws for a clock before 2026-01-01 rather than wrapping', () => {
		expect(() => freshLocalDevChainId(Date.UTC(2025, 11, 31, 23, 59, 59))).toThrow(/before 2026-01-01/);
	});

	it("throws for a clock past the range's end rather than wrapping", () => {
		const lastSecond = Date.UTC(2026, 0, 1) + 9_999_999_999 * 1000;
		expect(freshLocalDevChainId(lastSecond)).toBe(LOCAL_DEV_CHAIN_ID_RANGE_END);
		expect(() => freshLocalDevChainId(lastSecond + 1000)).toThrow(/past the end/);
	});
});
