# Configuration

Every key of `rocketh/config.ts`. The file exports `config` (and, by convention, the `extensions` your scripts use); `@rocketh/node` reads `rocketh.ts` or `rocketh/config.ts` from the current directory (or a `.js` one), and refuses to start when it finds both a TypeScript and a JavaScript configuration. The types are `UserConfig`, `ChainUserConfig` and `DeploymentEnvironmentConfig` in [`packages/rocketh-core/src/types.ts`](https://github.com/wighawag/rocketh/blob/main/packages/rocketh-core/src/types.ts), which this page mirrors.

```typescript
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {deployer: {default: 0}},
	environments: {sepolia: {chain: 11155111}},
	chains: {11155111: {confirmationsRequired: 2}},
	data: {},
} as const satisfies UserConfig;
```

`as const satisfies UserConfig` keeps the literal types, which is what types `env.namedAccounts` and `env.data` in your scripts. Under hardhat-deploy, the Hardhat side (networks, compilers, typed artifacts) is in `hardhat.config.ts`, see [Get started with hardhat-deploy](/hardhat-deploy/getting-started/).

## Top level (`UserConfig`)

| Key                                 | Type                                                      | Default                        | Meaning                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts`                          | `{[name]: definition}`                                    | none                           | The named accounts. A definition is an index, an address, a private key, `'<protocol>:<data>'`, another name, or a per-network map of those (`null` for absent). See [Named accounts](../../named-accounts/).                                                                                                                                                                                |
| `signerProtocols`                   | `{[protocol]: SignerProtocolFunction}`                    | none                           | The functions that resolve `'<protocol>:<data>'` accounts. `privateKey` is built in; registering your own replaces it.                                                                                                                                                                                                                                                                       |
| `environments`                      | `{[name]: environment}`                                   | none                           | The environments, below.                                                                                                                                                                                                                                                                                                                                                                     |
| `chains`                            | `{[chainId]: chain}`                                      | viem's registry                | Per-chain settings, below. Under `@rocketh/node`, a chain viem knows starts from its public information, and yours is layered on top.                                                                                                                                                                                                                                                        |
| `data`                              | `{[key]: {[environment or chainId or 'default']: value}}` | none                           | Values your scripts read as `env.data.<key>`, resolved per environment. See [Per-environment data](../../environments/#per-environment-data-data).                                                                                                                                                                                                                                           |
| `scripts`                           | `string` or `string[]`                                    | `'deploy'`                     | The folder(s) of deploy scripts.                                                                                                                                                                                                                                                                                                                                                             |
| `deployments`                       | `string`                                                  | `'deployments'`                | The folder of deployment records.                                                                                                                                                                                                                                                                                                                                                            |
| `onUnknownSigner`                   | `'throw'`, `'ask'` or `'auto'`                            | `'auto'`                       | The policy for a transaction from an account rocketh cannot sign for, on every chain; a chain's own value and the run's override it. See [Unknown signers](../../unknown-signers/).                                                                                                                                                                                                          |
| `export`                            | `{path, bytecode?, devChainName?, format?}[]`             | none                           | Files covering every environment, written at the end of every successful deploy run that saved its deployments, and by `rocketh-export`. Command-line `--export` / `--export-all` add to them; `format(deployments, {environment})` writes your own schema from the export data. See [Exports declared in the config](../../exporting-and-verifying/#exports-declared-in-the-config-export). |
| `defaultPollingInterval`            | `number` (seconds)                                        | `1`                            | How often to poll for a transaction, on chains that set no `pollingInterval`.                                                                                                                                                                                                                                                                                                                |
| `defaultChainProperties`            | JSON                                                      | `{}`                           | The `properties` of chains that set none.                                                                                                                                                                                                                                                                                                                                                    |
| `retry`                             | `{maxRetries?, delay?}`                                   | `{maxRetries: 3, delay: 1000}` | How many times `read` retries a call to a recorded contract that returned no data (a node that has not caught up with the deployment yet), and the wait between tries in milliseconds.                                                                                                                                                                                                       |
| `includeDefaultRPCUrlsInChainInfos` | `boolean`                                                 | `false`                        | Copy viem's public RPC endpoint into the serialized chain info (and so into exports). Deploying falls back to it either way.                                                                                                                                                                                                                                                                 |

## Environments (`environments.<name>`)

| Key          | Type                      | Meaning                                                                                                                                                                                         |
| ------------ | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chain`      | `number`                  | The chain id. Checked against the node off a fork; on a fork, the id of the network being simulated. See [Rehearse on a fork](../../fork-runs/#what-a-fork-run-inherits-and-the-one-condition). |
| `scripts`    | `string` or `string[]`    | Deploy script folder(s) for this environment, replacing the top-level `scripts`.                                                                                                                |
| `overrides`  | chain settings, no `info` | What differs from `chains[<chain>]` for this environment; applied on top of it.                                                                                                                 |
| `whenForked` | chain settings, no `info` | What differs when the run is a fork of this environment; applied on top of `overrides`, on a fork only. See [`whenForked`](../../fork-runs/#saying-what-differs-whenforked).                    |

An environment is never invented from a chain name: a name the config does not declare has no chain id, and the run stops unless the node can be asked (a provider, or a fork).

## Chains (`chains.<id>`, and `overrides` / `whenForked`) {#chains}

| Key                                       | Type                                                             | Default                                | Meaning                                                                                                                                                                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rpcUrl`                                  | `string`                                                         | the chain info's first URL             | The endpoint. Never dialled by a fork run when it comes from `overrides`.                                                                                                                                                                  |
| `info`                                    | `ChainInfo`                                                      | viem's, or a placeholder               | The chain's public information (name, currency, explorers, `testnet`). Needed for a chain viem does not know. Not allowed in `overrides`.                                                                                                  |
| `localAccounts`                           | `{mnemonic, count?, path?, initialIndex?}`, `string[]` or `null` | none                                   | The accounts rocketh signs with itself, so that an index in `accounts` works on a node that holds no keys. See [Local accounts](#local-accounts).                                                                                          |
| `tags`                                    | `string[]`                                                       | `['testnet']` for a testnet, else none | `env.tags`. Declaring them replaces the default. See [Tags](../../environments/#tags).                                                                                                                                                     |
| `properties`                              | JSON                                                             | `defaultChainProperties`               | Free-form chain data, exported with the chain. Merged key by key across `chains`, `overrides` and `whenForked`.                                                                                                                            |
| `confirmationsRequired`                   | `number`                                                         | none                                   | Confirmations to wait for after each transaction.                                                                                                                                                                                          |
| `pollingInterval`                         | `number` (seconds)                                               | `defaultPollingInterval`               | How often to poll for a transaction.                                                                                                                                                                                                       |
| `transactionType`                         | `'eip1559'` or `'legacy'`                                        | `'eip1559'`                            | What to send when a call sets no fee option. See [Chains without EIP-1559](../../environments/#chains-without-eip-1559).                                                                                                                   |
| `deterministicDeployment`                 | create2 info, or `{create2?, create3?}`                          | the well-known factories               | The factories of deterministic deployments. See [The factories](../../deterministic-addresses/#the-factories).                                                                                                                             |
| `autoMine`                                | `boolean`                                                        | `false`                                | Send `evm_mine` after each transaction, for a node that does not mine on its own.                                                                                                                                                          |
| `autoImpersonate`                         | `boolean`                                                        | on for a fork, off otherwise           | Impersonate named accounts the node would otherwise have to sign for. See [Impersonation](../../fork-runs/#impersonation-is-on-by-default).                                                                                                |
| `fundImpersonatedAccounts`                | `boolean`                                                        | `false`                                | Lend an impersonated account the gas of each of its transactions.                                                                                                                                                                          |
| `onUnknownSigner`                         | `'throw'`, `'ask'` or `'auto'`                                   | the top-level value                    | The unknown-signer policy on this chain.                                                                                                                                                                                                   |
| `confirm`                                 | `boolean` or `{run?, reset?}`                                    | no on a dev chain, else yes            | Whether to ask before the run and before `--reset`. A fork run reads it from `whenForked` only; `--skip-prompts` asks for no confirmation, whatever this says. See [Asking before a run](../../environments/#asking-before-a-run-confirm). |
| `deleteDeploymentsIfDifferentGenesisHash` | `boolean`                                                        | `true` for 31337 and 1337              | Move the environment's records to `.previous/` when the chain's genesis changed (a restarted dev node), or on a dev run's chain id change, instead of refusing to read them.                                                               |

### Local accounts (`localAccounts`) {#local-accounts}

With `localAccounts` declared, a named account given by index (`deployer: 0`) is the local account at that index, signed by rocketh; without it, it is the node's own account (`eth_accounts`). Nothing has to be registered in `signerProtocols`, and every other form of named account keeps its meaning.

```typescript
export const config = {
	environments: {
		sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: process.env.MNEMONIC_SEPOLIA}}},
		mainnet: {chain: 1, overrides: {localAccounts: [process.env.DEPLOYER_KEY]}},
	},
	accounts: {deployer: 0},
	data: {},
} as const satisfies UserConfig;
```

- **A mnemonic**: account `i` is derived at `<path>/<initialIndex + i>`. `count` defaults to 10, `path` to `m/44'/60'/0'/0` and `initialIndex` to 0, so index 0 is the address anvil and Hardhat give for the same phrase. As in Hardhat, only the number of words is checked, not the words or their BIP-39 checksum: a misspelt word gives other addresses instead of an error, so check the addresses before a live run.
- **A list of private keys**, each `0x` followed by 64 hex digits: account `i` is key `i`.
- **`null`**: none, whatever a broader layer declares. An explicit `undefined` is the same as leaving the key out.

A mnemonic or a key is a string, or a [configuration variable](#configuration-variables).

The most specific layer that sets it replaces the others whole: `whenForked` on a fork, then `overrides`, then `chains[<id>]`. A fork inherits the accounts of the network it simulates, and so signs with its real keys; `whenForked: {localAccounts: null}` makes an index the fork node's account again.

When an account needs them, an unset or empty mnemonic or key (any key of the list), a mnemonic with a wrong number of words, a malformed key, and an index beyond the declared accounts stop the run before any script, naming the environment and the setting and never the value. rocketh does not fund these accounts, and prints a notice when the node holds other accounts of its own.

Under Hardhat, `localAccounts` wins over the `accounts` of the hardhat network, which are what an index means when none are declared. With `HARDHAT_FORK` they are those of the forked environment, and `whenForked: {localAccounts: null}` goes back to the fork network's `accounts`.

#### Configuration variables (`configVariable`) {#configuration-variables}

`configVariable('<name>')` names a secret instead of giving it. `process.env.X` is read when the config file loads, for every environment; a configuration variable is looked up only by a run on that environment that has an account given by index, once per run.

```typescript
import {configVariable} from 'rocketh';
import type {UserConfig} from 'rocketh/types';

export const config = {
	environments: {
		sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}}},
		mainnet: {chain: 1, overrides: {localAccounts: [configVariable('DEPLOYER_KEY', '0x{variable}')]}},
	},
	accounts: {deployer: 0},
	data: {},
} as const satisfies UserConfig;
```

- **Where it is looked up** is the runtime's choice. With `@rocketh/node` (the `rocketh` command, `rocketh-forge solidity`, `loadEnvironmentFromFiles`) it is the environment variable of that name, `.env` and `.env.local` included for the commands, else [Hardhat's keystore](#hardhat-keystore). A browser has neither: pass `resolveConfigurationVariable` in the [run parameters](#run-parameters) to look it up yourself.
- **The name** is at most 64 letters, digits, `_`, `.` or `-`, and starts with a letter or `_`. Any other is refused without being looked up or printed, since it may be the secret itself.
- **The second argument**, optional, is a format in which each `{variable}` is replaced by the value: `'0x{variable}'` above is for a key stored without its `0x`.
- **In a Hardhat project**, `configVariable` from `hardhat/config` returns the same object and works here too. `hardhat deploy` and `loadEnvironmentFromHardhat` look it up as Hardhat does: the environment variable of that name, else the project's plugins. With `hardhat-keystore`, `npx hardhat keystore set DEPLOYER_MNEMONIC` is all it takes, and one run asks for the password at most once. The `rocketh` command, and a test that calls `loadAndExecuteDeploymentsFromFiles` itself, find the same secret in the same keystore, but ask no other plugin.
- **A variable that is not found** stops the run before any script, naming the variable, the environment and the setting.

Only `localAccounts` takes configuration variables.

#### Hardhat's keystore, without Hardhat {#hardhat-keystore}

A secret stored with `npx hardhat keystore set DEPLOYER_MNEMONIC` is found by the `rocketh` command too, in any project of the same user: the keystore belongs to the user, not to the project, and using it needs neither Hardhat nor its plugin. Without Hardhat, [`npx rocketh keystore set DEPLOYER_MNEMONIC`](../cli/#rocketh-keystore) stores one in the same file and the same format, so each tool reads what the other stored.

The order is Hardhat's: the environment variable, then the development keystore (`keystore set --dev`), which asks nothing, then the production keystore, which asks for its password. The password is asked for only when a needed variable is in that keystore, once per run, and nothing is shown as you type. `--skip-prompts` does not skip it: it is not a confirmation.

- **On CI no keystore is read**, as in Hardhat: set the environment variable.
- **Without a terminal** the password cannot be asked for, and the run stops and says so.
- **A wrong password, or a file that was changed or damaged,** stops the run before any script. So does a keystore whose version is not `hardhat-v3-keystore-1`, the only one rocketh knows. `rocketh keystore` changes nothing in such a file.

## Run parameters

What a command line sets for one run, the programmatic entry points (`loadAndExecuteDeploymentsFromFiles`, `loadEnvironmentFromFiles`, `@rocketh/web`'s loaders) take as `ExecutionParams`:

| Key                                                       | Meaning                                                                                                                                                                                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `environment`                                             | The environment's name, or `{fork: '<name>', chainId?}` for a fork run. Without it, the in-memory environment `memory`.                                                                                                                                |
| `provider`                                                | An EIP-1193 provider to use instead of the chain's `rpcUrl` (a Hardhat connection, a browser wallet, an in-tab EVM).                                                                                                                                   |
| `tags`                                                    | `string[]`: only the scripts carrying one of these, with their dependencies.                                                                                                                                                                           |
| `saveDeployments`                                         | Write the records. Defaults to `true`, except on a fork (where `true` is an error) and in memory with a provider.                                                                                                                                      |
| `reset`                                                   | Delete the environment's records first.                                                                                                                                                                                                                |
| `askBeforeProceeding`                                     | Ask for confirmation before the run.                                                                                                                                                                                                                   |
| `reportGasUse`                                            | Print the gas used.                                                                                                                                                                                                                                    |
| `onUnknownSigner`                                         | The unknown-signer policy for the run, over the config's.                                                                                                                                                                                              |
| `autoImpersonate`, `fundImpersonatedAccounts`, `autoMine` | The chain settings of the same name, for the run.                                                                                                                                                                                                      |
| `gasPrice`, `maxFeePerGas`, `maxPriorityFeePerGas`        | Run-level fees in wei (`bigint`). See [Fees for a whole run](../../environments/#fees-for-a-whole-run).                                                                                                                                                |
| `defaultPollingInterval`                                  | The polling interval, in seconds, over the config's.                                                                                                                                                                                                   |
| `resolveConfigurationVariable`                            | `(name) => Promise<string \| undefined>`: how to look up a [configuration variable](#configuration-variables). `@rocketh/node` reads the environment variable of that name, else [Hardhat's keystore](#hardhat-keystore); hardhat-deploy asks Hardhat. |
| `config`                                                  | `{scripts?, deployments?}`, over the config's folders.                                                                                                                                                                                                 |
| `extra`                                                   | Anything, exposed to scripts as `env.extra` (hardhat-deploy puts its connection there).                                                                                                                                                                |

`@rocketh/node` adds `writeTransactions` (a file path), the programmatic form of `--write-transactions`.
