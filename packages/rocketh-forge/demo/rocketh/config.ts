import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {
		deployer: {default: 0},
		admin: {default: 1},
	},
	environments: {
		localhost: {chain: 31337},
		// a network with saved records: the end-to-end test starts it as an anvil on chain 1337
		devnet: {chain: 1337},
	},
	chains: {
		1337: {rpcUrl: process.env.DEVNET_RPC_URL ?? 'http://127.0.0.1:8546'},
	},
	data: {},
} as const satisfies UserConfig;

import * as deployExtension from '@rocketh/deploy';
import * as proxyExtension from '@rocketh/proxy';
import * as diamondExtension from '@rocketh/diamond';

const extensions = {...deployExtension, ...proxyExtension, ...diamondExtension};
export {extensions};

type Extensions = typeof extensions;
type Accounts = typeof config.accounts;
type Data = typeof config.data;
export type {Extensions, Accounts, Data};
