import {describe, it, expect, expectTypeOf} from 'vitest';
import {configVariable as hardhatConfigVariable} from 'hardhat/config';
import {createTestEnvironment} from '@rocketh/test-utils';
import {configVariable} from 'rocketh';
import type {ConfigurationVariable, UserConfig} from 'rocketh/types';

/** The public test mnemonic and its first two accounts. */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const KEY_1 = '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

/**
 * Hardhat's own `configVariable`, in the `localAccounts` of a `rocketh/config.ts`. rocketh knows it by
 * its shape and does not depend on Hardhat, so this is what says the shape is still Hardhat's.
 */
describe("Hardhat's configVariable in `localAccounts`", () => {
	it('is the object rocketh makes, format included', () => {
		expectTypeOf(hardhatConfigVariable('A')).toExtend<ConfigurationVariable>();
		expect(configVariable('A')).toEqual(hardhatConfigVariable('A'));
		expect(configVariable('A', '0x{variable}')).toEqual(hardhatConfigVariable('A', '0x{variable}'));
	});

	it('type-checks as a mnemonic and as a key, and resolves', async () => {
		const config = {
			environments: {
				sepolia: {
					chain: 11155111,
					overrides: {localAccounts: {mnemonic: hardhatConfigVariable('DEPLOYER_MNEMONIC')}},
				},
				mainnet: {chain: 1, overrides: {localAccounts: [hardhatConfigVariable('DEPLOYER_KEY', '0x{variable}')]}},
			},
			accounts: {deployer: 0},
		} as const satisfies UserConfig;
		const values: Record<string, string> = {DEPLOYER_MNEMONIC: TEST_MNEMONIC, DEPLOYER_KEY: KEY_1};
		const executionParams = {resolveConfigurationVariable: async (name: string) => values[name]};

		const sepolia = await createTestEnvironment({
			config,
			environmentName: 'sepolia',
			chainId: 11155111,
			executionParams,
		});
		expect(sepolia.env.namedAccounts.deployer).toBe(LOCAL_0);
		const mainnet = await createTestEnvironment({config, environmentName: 'mainnet', chainId: 1, executionParams});
		expect(mainnet.env.namedAccounts.deployer).toBe(LOCAL_1);
	});
});
