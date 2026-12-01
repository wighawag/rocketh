/**
 * A dev node whose chain id is not 31337, with hardhat-deploy (ADR 0020).
 *
 * Two things a `hardhat.config.ts` needs. `localDevChainId()` from `hardhat-deploy/helpers` picks
 * the in-process network's id from `DEV_CHAIN_ID` (`chainId: localDevChainId()`), the same helper
 * `@rocketh/node` exports. And the known-list `localhost` no longer pins `chainId: 31337`: Hardhat 3
 * adds a `ChainIdValidatorHandler` to every http network whose `chainId` is configured (verified
 * in hardhat 3.12.0, `network-manager/request-handlers/handlers-array.js`), so a pinned 31337
 * refused a node started with a fresh id.
 *
 * `DEV_CHAIN_ID` is read in-process, so the tests stub this process's variable and restore it.
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import {addNetworksFromKnownList, localDevChainId} from '../src/helpers.js';

afterEach(() => {
	vi.unstubAllEnvs();
});

describe('localDevChainId from hardhat-deploy/helpers', () => {
	it('is the @rocketh/node helper: 31337 by default, DEV_CHAIN_ID otherwise, a real id refused', () => {
		vi.stubEnv('DEV_CHAIN_ID', undefined);
		expect(localDevChainId()).toBe(31337);
		vi.stubEnv('DEV_CHAIN_ID', '313370000000001');
		expect(localDevChainId()).toBe(313370000000001);
		vi.stubEnv('DEV_CHAIN_ID', '1');
		expect(() => localDevChainId()).toThrow(/not a local dev chain id/);
	});
});

describe("addNetworksFromKnownList's localhost", () => {
	it('has no chainId, so Hardhat does not refuse a dev node reporting a fresh id', () => {
		const networks = addNetworksFromKnownList();
		expect(networks.localhost).toBeDefined();
		expect(networks.localhost).not.toHaveProperty('chainId');
	});

	it('keeps the chainId of every other known chain', () => {
		const networks = addNetworksFromKnownList();
		expect(networks.sepolia).toMatchObject({chainId: 11155111});
		expect(networks.mainnet ?? networks.ethereum).toMatchObject({chainId: 1});
	});
});
