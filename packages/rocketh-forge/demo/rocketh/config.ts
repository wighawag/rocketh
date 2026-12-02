import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {
		deployer: {default: 0},
		admin: {default: 1},
		// an account declared by address, that no node holds a key for (a Safe, say): a step it
		//  makes is impersonated in the fixture, as in a fork rehearsal
		multisig: {default: '0x1111111111111111111111111111111111111111'},
	},
	environments: {
		localhost: {chain: 31337},
		// a network with saved records: the end-to-end test starts it as an anvil on chain 1337
		devnet: {chain: 1337},
	},
	chains: {
		1337: {
			rpcUrl: process.env.DEVNET_RPC_URL ?? 'http://127.0.0.1:8546',
			// a local test network: the multisig's step is impersonated there too
			autoImpersonate: true,
			fundImpersonatedAccounts: true,
		},
	},
	data: {},
} as const satisfies UserConfig;

import * as deployExtension from '@rocketh/deploy';
import * as proxyExtension from '@rocketh/proxy';
import * as diamondExtension from '@rocketh/diamond';
import * as readExecuteExtension from '@rocketh/read-execute';

const extensions = {...deployExtension, ...proxyExtension, ...diamondExtension, ...readExecuteExtension};
export {extensions};

type Extensions = typeof extensions;
type Accounts = typeof config.accounts;
type Data = typeof config.data;
export type {Extensions, Accounts, Data};
