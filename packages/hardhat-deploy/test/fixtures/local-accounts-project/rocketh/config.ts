import {configVariable} from 'hardhat/config';
import type {UserConfig} from 'rocketh/types';

/**
 * The project the tests of `localAccounts` under Hardhat run in. The Hardhat networks of the same names
 * are declared by the test, with OTHER accounts, so an address says which side an index came from.
 */
export const config = {
	environments: {
		sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}}},
		holesky: {chain: 17000},
		hoodi: {
			chain: 560048,
			overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
			whenForked: {localAccounts: null},
		},
		'hoodi-signed': {
			chain: 560048,
			overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
			whenForked: {signTransactions: {onRealChainId: 'refuse'}},
		},
	},
	accounts: {deployer: 0},
	defaultPollingInterval: 0.01,
	data: {},
} as const satisfies UserConfig;
