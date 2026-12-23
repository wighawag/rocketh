// rocketh/config.ts
import {configVariable} from 'rocketh';
import type {UserConfig} from 'rocketh/types';

import * as deployExtension from '@rocketh/deploy';
import * as readExecuteExtension from '@rocketh/read-execute';

export const config = {
	accounts: {
		deployer: 0,
		// the second account of the environment, except on mainnet, where it is a fixed address
		treasury: {default: 1, mainnet: '0x2222222222222222222222222222222222222222'},
	},
	environments: {
		// an index is an account of the node on a dev chain, and here an account of this mnemonic
		sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}}},
	},
	data: {},
} as const satisfies UserConfig;

export const extensions = {
	...deployExtension,
	...readExecuteExtension,
};

export type Extensions = typeof extensions;
export type Accounts = typeof config.accounts;
export type Data = typeof config.data;
