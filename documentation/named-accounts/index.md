# Named accounts and signers

A deploy script never says `accounts[0]`. It names the accounts it uses (`deployer`, `admin`, `treasury`), and `rocketh/config.ts` says which account each name is. Two settings do it, with names close enough to confuse: **`accounts`** holds the NAMED accounts, the names your scripts use, and **`localAccounts`** holds an environment's own accounts, the ones rocketh has the keys of and signs with. An index in the first (`deployer: 0`) points into the second, or into the node's own accounts where an environment declares none. The same script then deploys from a dev node's first account locally, from the first account of your mnemonic on a live network, and hands a Safe-owned call to the Safe.

## Declaring them

```typescript
// rocketh/config.ts
import {configVariable} from 'rocketh';
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {
		deployer: 0, // the same line on every network
		admin: {
			default: 1,
			mainnet: '0x1111111111111111111111111111111111111111', // a Safe
		},
		treasury: 'admin', // the same account as `admin`, on every network
	},
	environments: {
		// a dev node holds keys: with no `localAccounts`, an index is one of its accounts
		localhost: {chain: 31337},
		// a live network's endpoint holds none: an index is an account of this mnemonic
		sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}}},
		mainnet: {chain: 1, overrides: {localAccounts: {mnemonic: configVariable('MAINNET_MNEMONIC')}}},
	},
	data: {},
} as const satisfies UserConfig;
```

`configVariable('DEPLOYER_MNEMONIC')` names the secret, which stays out of the file: [below](#named-accounts-on-a-real-network) is how to store it.

A script reads them as `env.namedAccounts` (addresses) and passes a name or an address as `account`:

```typescript
export default deployScript(
	async ({deploy, namedAccounts}) => {
		const {deployer, admin} = namedAccounts;
		await deploy('Registry', {account: deployer, artifact: artifacts.Registry, args: [admin]});
	},
	{tags: ['Registry']},
);
```

`env.unnamedAccounts` lists the node's accounts that no name points at, which is what tests use for throwaway users.

## What a definition can be

Each name holds one definition for every network, or a map of definitions per network. In the map, the run takes the entry under the environment's name, else the one under its chain id, else `default`. A name with no matching entry and no `default` stops the run (see below), so a misspelt network name fails loudly.

| Definition                | Is                                                                                                                                                    | Signed by                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `0`, `1`, ...             | the environment's [local account](#named-accounts-on-a-real-network) at that index when it declares `localAccounts`, else the node's (`eth_accounts`) | rocketh for a local account, else the node                                                |
| `'0x' + 40 hex`           | that address                                                                                                                                          | the node if it holds the key, impersonation on a fork, else [nobody](../unknown-signers/) |
| `'0x' + 64 hex`           | the address of that private key                                                                                                                       | rocketh, locally                                                                          |
| `'<protocol>:<data>'`     | whatever the protocol in `signerProtocols` returns; `privateKey:0x...` is built in                                                                    | that protocol                                                                             |
| `'<name>'`                | the same account as another name (`treasury: 'admin'`)                                                                                                | as that name                                                                              |
| `null` (in a network map) | no account on that network: the name is absent from `env.namedAccounts`, and typed as possibly `undefined`                                            |                                                                                           |

An address that rocketh cannot sign for is not an error: it is how a Safe, a multisig or a timelock appears in a config, and a transaction from it goes through the [unknown-signer flow](../unknown-signers/) (pause and ask for the hash by default), or is impersonated on a [fork](../fork-runs/#impersonation-is-on-by-default).

A name that is `null` on some network exists elsewhere and not there:

```typescript
accounts: {
	deployer: {default: 0},
	// signs on every network except mainnet, where there is no such account
	faucetOperator: {default: 1, mainnet: null},
},
```

```typescript
const {faucetOperator} = env.namedAccounts;
if (faucetOperator) {
	// ...
}
```

## Named accounts on a real network

A dev node holds keys, so `deployer: 0` works there with nothing else. A public RPC endpoint holds none, so an environment on a live network declares its own accounts, in `localAccounts`: a mnemonic, as in the config above, or a list of private keys (`localAccounts: [configVariable('DEPLOYER_KEY')]`). An index is then one of them, and rocketh signs with it. The line in `accounts` does not change, and nothing has to be registered.

The secret is a **configuration variable**: a name in the config, and a value stored elsewhere. Store it once, encrypted, in a keystore of your user account that all your projects share:

::: code-group

```bash [rocketh]
npx rocketh keystore set DEPLOYER_MNEMONIC
```

```bash [hardhat-deploy]
npx hardhat keystore set DEPLOYER_MNEMONIC
```

:::

Both write the same file, and each reads what the other stored (Hardhat's command comes with the `hardhat-keystore` plugin). A run that needs the secret asks for the keystore's password, once; a run on an environment that does not use it never does. An environment variable of the same name is used first, which is how CI gives it, since no keystore is read there. [Where each command looks](../reference/configuration/#configuration-variables), and every form `localAccounts` takes, are in the configuration reference.

- **Check the addresses before you fund them**: a run prints them [before it asks you to confirm](#check-the-addresses-before-you-fund-them).
- **Each environment may have its own**, and several can share one: see [The accounts of an environment](../environments/#local-accounts).
- **A [rehearsal on a fork](../fork-runs/#the-accounts-a-rehearsal-sends-from) sends from them too**, but [does not sign](../fork-runs/#what-a-rehearsal-signs), unless it says otherwise.

### Check the addresses before you fund them

Before it asks anything, a run prints the named accounts that are local accounts, with their addresses. So start the deployment, read them, and answer no:

```
$ npx rocketh -e sepolia
Environment: sepolia
 	 Chain: Sepolia
 	 Tags: testnet
Local accounts of 'sepolia', which rocketh signs with:
  deployer: 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
```

`npx hardhat deploy --network sepolia` prints the same. If the address is not the one you expect, the secret is not the one you meant: fund nothing, and store it again. With `--skip-prompts` the addresses are printed too, before the first script. A [rehearsal on a fork](../fork-runs/#the-accounts-a-rehearsal-sends-from) prints them, and a local dev chain does not.

rocketh refuses an English mnemonic with a word that is not in the BIP-39 list, and says at which position, or one whose checksum is wrong. Look at the address all the same: of the wrong 12-word phrases made of valid words, 1 in 16 passes the checksum, and a wrong [passphrase](../reference/configuration/#local-accounts) is never an error.

### When an account cannot be resolved

The run stops before any script runs. It reports every account that cannot be resolved, where it asked, and the fix. For an environment that declares nothing, on an endpoint that holds no keys:

```
cannot resolve 2 named accounts ("deployer", "admin") for environment "sepolia" (chain 11155111, endpoint https://sepolia.infura.io/<redacted>):
  - "deployer" is configured as index 0, but the node lists no accounts.
  - "admin" is configured as index 1, but the node lists no accounts.
An account given by index is one of the node's own accounts, and this node holds none: nodes without keys (most public RPC endpoints) answer 'eth_accounts' with an empty list.
To fix it, declare in your rocketh config (rocketh/config.ts) the accounts rocketh signs with in "sepolia", and an index is one of them. In `environments.sepolia`:
    overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
`configVariable` is exported by `rocketh`. Set the variable where this run looks it up (for the `rocketh` command, an environment variable of that name or, except on CI, Hardhat's keystore, which `rocketh keystore set <name>` fills).
Or, in `accounts`, give each of these accounts an address or a signer protocol for "sepolia", or point "sepolia" at a node that holds the keys.
```

and for one whose variable is set nowhere:

```
cannot resolve the named account "deployer" for environment "sepolia" (chain 11155111, endpoint https://sepolia.infura.io/<redacted>):
  - "deployer" is configured as index 0, one of the local accounts declared in `environments.sepolia.overrides.localAccounts`, but its `mnemonic` is the configuration variable "DEPLOYER_MNEMONIC", which was not found.
An account given by index in "sepolia" is one of the local accounts it declares. To fix it, set the configuration variable where this run looks it up (for the `rocketh` command, an environment variable of that name or, except on CI, Hardhat's keystore, which `rocketh keystore set <name>` fills). To use the node's own accounts instead, set `localAccounts: null` in `environments.sepolia.overrides` (or in its `whenForked`, for fork runs only).
```

The endpoint is shown with its path, query string and credentials replaced by `<redacted>`, since RPC providers put API keys there, and a key from your config is never printed. The `rocketh` CLI prints this message and exits with code 1, without a stack trace.

The same error, listing each account with its own reason, covers the other ways a named account can fail to resolve:

- an index beyond the accounts the environment declares, or beyond those the node lists, or `eth_accounts` failing on the node;
- a `localAccounts` secret that is empty, cannot be read (a wrong keystore password, say) or cannot be used;
- a configuration variable (`deployer: configVariable('DEPLOYER_KEY')`), which only `localAccounts` takes;
- a per-network map with no entry for the environment and no `default`;
- a reference to an account name that does not exist, or a cycle of them;
- a `<protocol>:...` string whose protocol is not in `signerProtocols`, or whose protocol throws while resolving its account (a key pasted without its `0x`, say), reported with the protocol's own message and never the value;
- a `<protocol>:...` string whose value is empty and that its protocol refuses: `privateKey:undefined`, `privateKey:null` or `privateKey:`, which is what `` `privateKey:${process.env.RELAYER_PRIVATE_KEY}` `` becomes when the variable is not set. A protocol of your own that accepts an empty value, such as `ledger:` for a default path, still resolves.

Programmatically it is an `UnresolvableAccountsError` (exported by `rocketh`), whose `data` carries the environment, chain id, endpoint and each failing account.

### Under hardhat-deploy {#when-the-network-has-no-accounts}

`localAccounts` works the same under `hardhat deploy`, and wins over the accounts of the hardhat network. An environment that declares none falls back to them: `deployer: 0` is then the first of that network's `accounts` in `hardhat.config.ts`, or of the `MNEMONIC_<network>` that hardhat-deploy's [network helpers](/hardhat-deploy/networks/) read, so a project configured that way keeps working unchanged.

A network with no `accounts` either (hardhat resolves it to `'remote'`) asks the node instead, and a public RPC endpoint holds no keys. The deploy then stops before any script runs, with a plugin error rather than a crash:

```
Error in community plugin hardhat-deploy: cannot resolve 2 named accounts ("deployer", "admin") for environment "sepolia" (chain 11155111, endpoint https://11155111.rpc.thirdweb.com):
  - "deployer" is configured as index 0, but the node lists no accounts.
  - "admin" is configured as index 1, but the node lists no accounts.
The hardhat network "sepolia" configures no accounts (its `accounts` is 'remote'), so hardhat asks the node for its own, and this node holds none.
To fix it, declare in rocketh/config.ts the accounts rocketh signs with in "sepolia", and an index is one of them. In `environments.sepolia`:
    overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
`configVariable` is exported by `rocketh`. Set the variable where Hardhat looks it up: an environment variable of that name or, with the hardhat-keystore plugin, `npx hardhat keystore set <name>` (a keystore is not read on CI).
Or configure accounts for "sepolia" in your hardhat config, for example `accounts: {mnemonic: configVariable('MNEMONIC_sepolia')}` or `accounts: [configVariable('DEPLOYER_PRIVATE_KEY')]`. If "sepolia" is added by hardhat-deploy's `addNetworksFromEnv` or `addNetworksFromKnownList`, set the environment variable MNEMONIC_sepolia to the mnemonic (or MNEMONIC, which every network without its own falls back to); the value SECRET reads it from the configuration variable SECRET_MNEMONIC_sepolia instead.
Or, in the `accounts` of rocketh/config.ts, give the account an address or a signer protocol for "sepolia".
```

When the network does configure accounts but fewer than the index asks for, the message says how many it has and points at `accounts.count` (for a mnemonic) or the list of keys instead.

## One account with a signer of its own

An account that is not one of the environment's is given in `accounts`, for the network where it differs. An address is the usual case (a Safe, above). The two others are for special cases:

- **One key that belongs to one account**, a relayer's say: `privateKey:` followed by the key, or the key alone. Read it from the environment rather than writing it in the file. It cannot be a configuration variable, so it is read for every environment as soon as the config loads.
- **A key rocketh must not hold**, in a hardware wallet or a KMS: a signer protocol of your own.

```typescript
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {
		deployer: 0,
		relayer: {default: 1, sepolia: `privateKey:${process.env.RELAYER_PRIVATE_KEY}`},
	},
	data: {},
} as const satisfies UserConfig;
```

### Signer protocols

A string `<protocol>:<data>` is resolved by the function registered under that protocol in `signerProtocols`. Only `privateKey` is built in; a `privateKey` function you register yourself is used instead of it. A protocol of your own is a function that receives the whole string and returns a signer:

```typescript
import type {SignerProtocolFunction} from 'rocketh/types';

export const ledger: SignerProtocolFunction = async (protocolString) => {
	const derivationPath = protocolString.slice('ledger:'.length);
	const signer = await connectToLedger(derivationPath); // an EIP-1193 provider that answers eth_accounts and eth_signTransaction
	return {type: 'signerOnly', signer};
};
```

```typescript
export const config = {
	accounts: {admin: {default: 1, mainnet: "ledger:m/44'/60'/0'/0/0"}},
	signerProtocols: {ledger},
	data: {},
} as const satisfies UserConfig;
```

The returned signer is one of three kinds, and the difference decides how rocketh broadcasts:

| `type`       | Means                                                            | Broadcast                                            |
| ------------ | ---------------------------------------------------------------- | ---------------------------------------------------- |
| `signerOnly` | rocketh holds the signing material and signs locally             | `eth_signTransaction`, then `eth_sendRawTransaction` |
| `wallet`     | an external wallet signs on the user's behalf (a browser wallet) | `eth_sendTransaction`                                |
| `remote`     | the node signs                                                   | `eth_sendTransaction`                                |

A protocol that signs (a hardware wallet, an HSM) returns `signerOnly`, which is also what a local account and `privateKey` are. On a fork run, rocketh does not ask it to sign by default: the fork node [sends as the account](../fork-runs/#what-a-rehearsal-signs).
