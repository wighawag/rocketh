# Environments and chains

An **environment** is where a run deploys: a name (`sepolia`, `localhost`, `staging`) with its own deployment records, its own named accounts and its own data. A **chain** is the network underneath it, keyed by chain id. Several environments can share one chain, which is how a project keeps a staging and a production deployment on the same network, so the two are configured separately, in `environments` and `chains` of `rocketh/config.ts`.

## Environments

An environment is explicit: you name it and say which chain it is. Declare it under `environments` in `rocketh/config.ts`:

```typescript
export const config = {
	environments: {
		sepolia: {chain: 11155111},
		// a second environment on the SAME chain, with its own deployments folder
		sepolia2: {chain: 11155111},
	},
	data: {},
} as const satisfies UserConfig;
```

Then `rocketh -e sepolia` (or `hardhat deploy --network sepolia`) deploys to it and records the deployments under `deployments/sepolia`. Environments are never invented for you from a list of known chain names: an auto-generated environment would carry a public RPC endpoint nobody chose, and those go stale and get serialized into frontend builds. See [ADR 0010](https://github.com/wighawag/rocketh/blob/main/docs/adr/0010-environments-stay-explicit.md).

Under hardhat-deploy the environment is the hardhat network you deploy to (`--network sepolia` is the environment `sepolia`), and its endpoint comes from `hardhat.config.ts`. Declaring the environment in `rocketh/config.ts` too is what gives it [accounts of its own](#local-accounts) and what ties it to a chain id, which matters on a [fork](../fork-runs/#what-a-fork-run-inherits-and-the-one-condition).

## Chains

Chain-level settings live separately, under `chains`, keyed by chain id, because several environments can share one chain:

```typescript
export const config = {
	environments: {sepolia: {chain: 11155111}},
	chains: {
		11155111: {
			rpcUrl: 'https://my-own-node.example/rpc',
			confirmationsRequired: 2,
		},
	},
	data: {},
} as const satisfies UserConfig;
```

An endpoint whose URL carries an API key is a secret, like a private key. Name it with [`configVariable`](../reference/configuration/#configuration-variables) instead of writing it in the file, `rpcUrl: configVariable('SEPOLIA_RPC_URL')`, and store it with `npx rocketh keystore set SEPOLIA_RPC_URL` or in an environment variable of that name. It is read only by a run that connects there, and appears in no export, deployment record or message. `rpcUrl: process.env.SEPOLIA_RPC_URL` works too, but in `chains` an unset variable is then the same as no `rpcUrl`: the run uses the chain's public endpoint.

When you run through `@rocketh/node` (the `rocketh` CLI, or `loadAndExecuteDeploymentsFromFiles`), chain METADATA for a publicly known chain is filled in for you from viem's chain registry: name, native currency, block explorers, multicall3, and so on. Anything you put in `chains[id]` is layered on top field by field, so overriding one value does not mean restating the whole chain.

One deliberate exception: viem's public default RPC (for example `https://<id>.rpc.thirdweb.com`) is NOT copied into the serialized `info.rpcUrls`. Such an endpoint is rate-limited and can stop answering, and `info` is what `@rocketh/export` writes into frontend builds and "add network" data, so a dead public URL would end up shipped in an app. Deploying still falls back to it, so zero-config runs keep working. Set `includeDefaultRPCUrlsInChainInfos: true` at the top level if you actually want it serialized.

What a chain entry holds, besides the endpoint: the accounts rocketh signs with (`localAccounts`, see [below](#local-accounts)), `tags` (see below), the number of confirmations to wait for (`confirmationsRequired`), the polling interval in seconds (`pollingInterval`), the deterministic-deployment factories (`deterministicDeployment`, see [Deterministic addresses](../deterministic-addresses/#the-factories)), the unknown-signer policy (`onUnknownSigner`), impersonation (`autoImpersonate`, `fundImpersonatedAccounts`), `autoMine` for a dev node that needs telling to mine, whether to ask before a run (`confirm`, see [below](#asking-before-a-run-confirm)), and free-form `properties`. Every key is listed in [Configuration](../reference/configuration/#chains).

## Tags

`env.tags` is the set of tags of the run's chain, read by scripts to decide what to do (`if (env.tags['mainnet']) ...`). They come from `chains[<id>].tags`. With none declared, a chain whose chain information marks it as a testnet gets `testnet`, and any other chain gets no tag at all: there is no built-in `live` or `local` tag, so declare the ones your scripts read. Declaring `tags` replaces the default, so list `testnet` again if a script relies on it.

```typescript
export const config = {
	chains: {
		1: {tags: ['mainnet', 'live']},
		11155111: {tags: ['testnet', 'live']},
		31337: {tags: ['local']},
	},
	data: {},
} as const satisfies UserConfig;
```

## Overriding the chain for one environment: `overrides`

Anything a chain entry says (except `info`) can be said again for one environment, in `environments.<name>.overrides`, and it wins for that environment only. A local node that needs mining, a staging deployment with its own endpoint, a production environment tagged differently:

```typescript
export const config = {
	environments: {
		localhost: {chain: 31337, overrides: {autoMine: true}},
		staging: {chain: 11155111, overrides: {rpcUrl: 'https://staging-node.example/rpc', confirmationsRequired: 1}},
	},
	data: {},
} as const satisfies UserConfig;
```

The order is `chains[<id>]`, then `overrides`, most specific last, and `properties` are merged key by key rather than replaced. A fork run adds a third layer, `whenForked`, described in [Rehearse on a fork](../fork-runs/#saying-what-differs-whenforked).

## The accounts of an environment: `localAccounts` {#local-accounts}

`localAccounts` is a chain setting like the others: the accounts rocketh signs with, which an index in `accounts` (`deployer: 0`) then means. Declare it on the chain for every environment there, and again in one environment that has keys of its own:

```typescript
import {configVariable} from 'rocketh';
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {deployer: 0},
	environments: {
		staging: {chain: 8453},
		production: {chain: 8453, overrides: {localAccounts: {mnemonic: configVariable('PRODUCTION_MNEMONIC')}}},
	},
	chains: {
		8453: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
	},
	data: {},
} as const satisfies UserConfig;
```

A run on `staging` looks up `DEPLOYER_MNEMONIC` and never `PRODUCTION_MNEMONIC`, and the other way round: a layer that is overridden is not read. The value replaces the broader one whole, and `localAccounts: null` in `overrides` declares none for that environment, so an index is the node's account again. A dev node needs none: leave it out of `localhost`.

How to store the secret is in [Named accounts on a real network](../named-accounts/#named-accounts-on-a-real-network), every form it takes in [Local accounts](../reference/configuration/#local-accounts), and what a fork does with it in [The accounts a rehearsal sends from](../fork-runs/#the-accounts-a-rehearsal-sends-from).

## Several environments on one chain

Because the deployment records, named accounts and data key on the environment NAME, two environments on one chain are two independent deployments. Give them the chain's tags, or tags of their own, through `overrides.tags`:

```typescript
export const config = {
	environments: {
		alpha1: {chain: 8453, overrides: {tags: ['mainnet']}},
		base: {chain: 8453, overrides: {tags: ['mainnet']}},
	},
	data: {},
} as const satisfies UserConfig;
```

`rocketh -e alpha1` and `rocketh -e base` then deploy to Base with separate `deployments/alpha1` and `deployments/base` folders, and a script reads `env.name` where the two must differ and `env.tags['mainnet']` where they must not.

## Per-environment data (`data`)

`data` holds the values your deploy scripts read and that differ per environment: an address of a contract deployed by someone else, a duration, a policy. Its shape is `{[key]: {[environment]: value}}`, and a script reads the resolved value as `env.data.<key>`:

```typescript
export const config = {
	data: {
		Game: {
			default: {commitPhaseDuration: 82800, revealPhaseDuration: 3600},
			localhost: {commitPhaseDuration: 60, revealPhaseDuration: 30},
		},
		usdc: {
			mainnet: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
			sepolia: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
		},
	},
} as const satisfies UserConfig;
```

```typescript
export default deployScript(
	async ({deploy, data, namedAccounts}) => {
		const {commitPhaseDuration, revealPhaseDuration} = data.Game;
		// ...
	},
	{tags: ['Game']},
);
```

Each key is resolved on its own, with the first of: an entry under the environment's name, an entry under its chain id, the `default` entry. A key with none of them resolves to `undefined`, without an error, which is the difference from a named account. Prefer the environment name over the chain id: a chain id entry also matches every other environment on that chain, and on a fork it follows the id the node reports, which is 31337 on a hardhat fork (see [Which chain id?](../fork-runs/#which-chain-id-two-questions-two-answers)).

Because the shape is per key, a program that builds a config for an extra environment (an in-browser deployment, say) adds its entry to each key it changes rather than replacing `data`: `{...data, Game: {...data.Game, myEnvironment: value}}`.

## Chain properties (`properties`)

`properties` is free-form JSON about the chain that rocketh does not interpret: the average block time, how many blocks your app treats as final, the gas price a client should expect. It is copied into `env.network.chain.properties` during a run and into the `chain` of every [export](../exporting-and-verifying/#chain-properties-in-the-export), which is how a frontend reads it.

```typescript
export const config = {
	chains: {
		8453: {properties: {averageBlockTimeMs: 2000, finality: 12}},
	},
	defaultChainProperties: {averageBlockTimeMs: 12000, finality: 12},
	data: {},
} as const satisfies UserConfig;
```

A chain with no `properties` takes `defaultChainProperties`. `overrides.properties` (and `whenForked.properties` on a fork) are merged on top of them, key by key.

## `memory`, the environment that needs no node

A run named `memory`, or naming no environment, runs on a chain inside its own process when it is given no provider and no endpoint: see [Run and test without a node](../in-process-chain/).

## Local development chains

The chain ids 31337 (hardhat and anvil) and 1337 are treated as your own machine:

- the run does not ask for confirmation, before the run or before `--reset` (see [Asking before a run: `confirm`](#asking-before-a-run-confirm));
- their deployment records are moved aside when the chain's genesis changed, which is what a restarted dev node looks like (`deleteDeploymentsIfDifferentGenesisHash`, on by default for these ids and for a dev run against an id in the range below, configurable on any chain);
- an environment that declares one of them and finds a node reporting the other one, or an id in the local dev range below, is a **dev run**: it continues with the node's id, silently, and keeps reading the dev configuration (`chains[31337]` when the node's id is in the range, else the declared id's entry: tags, `autoMine`, properties, the chain's name and currency), whatever chains the runtime happens to describe;
- an environment that declares one of them but finds a node reporting any other id (an `anvil --fork-url` serving as `localhost`) gets a warning and continues with the node's id and that id's configuration, where any other environment is refused.

An id in the range that you describe yourself in `chains` is treated as a real network, never as a dev run. `chain: 31337` on `localhost` (as every template declares) is all the opt-in there is.

**The `rocketh` CLI asks the dev node.** A run given no provider (the `rocketh` CLI) of an environment that declares 31337 or 1337 asks its node which chain it is, at the endpoint it then connects to: the environment's `overrides.rpcUrl`, else the declared chain's `rpcUrl` (with `@rocketh/node`, the url viem knows for 31337 and 1337 when you set none), else the url in that chain's `info`. So a dev node started with a fresh id is signed for with its own id, and the run talks to that node whatever the answer (a node answering 1 is never followed by a connection to chain 1's public endpoint). When the node is not running, the run stops with a message naming the endpoint it tried. An environment declaring any other chain id is not asked which chain to use: its endpoint is found from the declared id. The node it finds there is then checked, and the run stops [when it is on another chain](../reference/errors/#the-node-is-not-the-chain-the-environment-declares), before anything is sent or saved.

**What happens to the records of a dev chain that was reset.** When the genesis changed (same chain id), or when a dev run finds records made on another dev chain id (a dev node restarted with a fresh id), the previous records are moved to `deployments/<environment>/.previous/`, a notice says so, and the run starts with none. `.previous` is replaced on every reset, so only the last set is kept: to undo a reset you did not expect, move its content back. It lives inside the environment's folder, so a `.gitignore` entry for `deployments/localhost` covers it, and neither the run nor `rocketh-export` reads it. A chain id change moves records only when the run is a dev run AND the records were made on 31337, 1337 or an undescribed id in the range; any other mismatch stops the run, so the records of a long-lived chain that `localhost` once pointed at are never touched. `deleteDeploymentsIfDifferentGenesisHash: false` on the chain turns both moves off (the run then stops instead). A deployment store without the optional `archive` method deletes the records instead of moving them, and says so.

`autoMine: true`, on the chain or in the environment's `overrides` as in the `localhost` example above, makes rocketh send `evm_mine` after each transaction it broadcasts, for a node that mines on an interval and would otherwise keep the run waiting. A node that mines every transaction by itself does not need it, and a node that has no `evm_mine` at all (an execution-only EVM in a browser) fails the run with it, so leave it off there.

### A dev chain id that changes on each start

A browser wallet keeps nonces per chain id and does not notice that a dev chain was restarted, so after a restart it can sign with stale nonces. One remedy is to start the dev node with a new chain id, which the wallet sees as a new chain. rocketh reserves a convention range for that, `31337` followed by 10 digits of seconds since 2026-01-01 UTC (313370000000000 to 313379999999999). It is a convention, not a registered range.

One environment variable picks the dev node's id, `DEV_CHAIN_ID`:

- unset or empty: 31337, so nothing changes unless you opt in;
- `31337`, `1337`, or an integer inside the range: that id;
- `fresh`: a new id inside the range, from the clock.

Anything else is refused with a message naming these values, since `DEV_CHAIN_ID=1` would give a dev node a real network's id and a wallet would sign dev transactions for that network. To force another id, do it in code: `localDevChainId({allowAnyId: true})`.

With hardhat, give the network `hardhat node` runs its id from the helper. That is the built-in `node` network unless you pass `--network`; `default` is the one in-process tests use:

```ts
import {localDevChainId} from 'hardhat-deploy/helpers';

// in hardhat.config.ts
networks: {
	node: {type: 'edr-simulated', chainId: localDevChainId()},
},
```

(`@rocketh/node` exports the same `localDevChainId()`.) With a node that does not load a JavaScript config, print the id with the `rocketh-dev-chain-id` bin that `@rocketh/node` installs: `anvil --chain-id $(rocketh-dev-chain-id)`. It reads only its own environment (no `.env` file) and exits with an error, printing nothing, on a refused value; `--allow-any-id` forces any id.

`fresh` is evaluated every time the config that calls `localDevChainId()` is loaded, so it gives another id in each process. Rely on the value only in the process that starts the node; a run that talks to the node over HTTP reads the node's own id. hardhat-deploy's `localhost` network (from `addNetworksFromKnownList`) does not pin a chain id, so it accepts a node started this way.

rocketh itself exports the range and functions that read no environment and also work in the browser, among them `isLocalDevChainId(id)` (31337, 1337 or an id in the range), `freshLocalDevChainId(nowMs)` and `isDevRun(config, declaredChainId, nodeChainId)`.

## Asking before a run: `confirm`

Before a run, rocketh prints the environment, its chain and its tags, then the gas prices, and asks whether to proceed (the `run` question); with `--reset` it first asks whether to delete the environment's deployment records (the `reset` question). Whether it asks is a chain setting, `confirm`:

- `false`: never asks;
- `true`: asks both;
- `{run?: boolean, reset?: boolean}`: sets each question, a key left out keeping its default.

By default a local dev chain asks neither question and every other chain asks both. A dev chain is the id the node reports: 31337, 1337, or an id of the [local dev range](#a-dev-chain-id-that-changes-on-each-start) that `chains` does not describe (one it describes is a real network of yours, so it asks). On a dev run whose node reports an id of the range, `confirm` is read from `chains[31337]`, like the rest of the dev configuration.

```typescript
export const config = {
	chains: {
		// a long-running dev node whose state you care about: ask before deleting its records
		31337: {confirm: {reset: true}},
		// a testnet you redeploy to all day: never ask
		11155111: {confirm: false},
	},
	environments: {
		localhost: {chain: 31337},
		sepolia: {chain: 11155111},
		// one environment can say otherwise for itself
		production: {chain: 1, overrides: {confirm: true}},
	},
	data: {},
} as const satisfies UserConfig;
```

`confirm` is read from `chains[<id>]`, then the environment's `overrides`, which replaces it. A fork run does not read it: it asks nothing by default, and `whenForked.confirm` sets its questions (see [A fork run does not ask for confirmation](../fork-runs/#a-fork-run-does-not-ask-for-confirmation)). An in-memory `hardhat deploy` run asks nothing, as before.

`--skip-prompts` (or `askBeforeProceeding: false` in a programmatic run) asks for no confirmation, whatever `confirm` says, and it is also what forces `--on-unknown-signer throw`. One question remains, because it is not a confirmation: the password of [Hardhat's keystore](../reference/configuration/#hardhat-keystore), when the run needs a secret from it. `confirm` never changes the [unknown-signer policy](../unknown-signers/): a chain that does not ask still pauses for an account rocketh cannot sign for when a terminal is attached. Before this setting, a local dev node asked both questions; `confirm: true` on `chains[31337]` brings them back.

## Declaring a chain rocketh does not know

For a chain outside viem's registry (a private network, an in-house devnet, a brand-new rollup) there is no metadata to fill in, so describe it yourself with an `info` block:

```typescript
export const config = {
	environments: {
		privatenet: {chain: 424242},
	},
	chains: {
		424242: {
			rpcUrl: 'http://localhost:9999',
			info: {
				id: 424242,
				name: 'My Private Chain',
				nativeCurrency: {name: 'Custom', symbol: 'CUS', decimals: 18},
				rpcUrls: {default: {http: ['http://localhost:9999']}},
				testnet: true,
			},
		},
	},
	data: {},
} as const satisfies UserConfig;
```

`info` is optional. Leave it out and rocketh warns

```
chain with id 424242 has no public info: falling back to placeholder metadata (name 'unknown', symbol 'UNKNOWN')
```

and then carries on with that placeholder, so a deploy still works. It is only worth fixing when the metadata is actually consumed: `@rocketh/export` writes it into frontend exports, and `info.testnet` gives the chain a `testnet` tag your deploy scripts can branch on. For a throwaway local chain, the placeholder is usually fine.

## Chains without EIP-1559

By default every transaction rocketh builds is an EIP-1559 (type 2) transaction. Some chains reject those. Declare such a chain with `transactionType: 'legacy'` and rocketh sends legacy (type 0) transactions there instead, so the same deploy scripts run unchanged:

```typescript
export const config = {
	environments: {oldchain: {chain: 424242}},
	chains: {
		424242: {
			rpcUrl: 'https://my-node.example/rpc',
			transactionType: 'legacy',
		},
	},
	data: {},
} as const satisfies UserConfig;
```

`transactionType` accepts `'eip1559'` (the default, used when the key is absent) and `'legacy'`. Like the other chain settings it can also be set per environment in `overrides`, and on a fork it follows the network being forked.

It applies to every transaction `deploy`, `execute` and `tx` build, including the ones rocketh sends by itself to bootstrap deterministic deployment (funding the create2 factory deployer, deploying the create3 factory). The canonical create2 factory's own deployment is a pre-signed legacy transaction, so it needs nothing. The gas price is left to whoever signs: the node for an account it holds, and `eth_gasPrice` for an account rocketh signs for itself (a local account or a `privateKey:`).

It is only a default. A run can override it for every call that sets no fee option (see [Fees for a whole run](#fees-for-a-whole-run)), and a single call can decide for itself on any chain:

- `gasPrice` (or `type: 'legacy'`) sends that call as a legacy transaction carrying it.
- `maxFeePerGas` / `maxPriorityFeePerGas` (or `type: 'eip1559'`) send it as EIP-1559, even on a chain declared legacy.

```typescript
await deploy('Registry', {account: deployer, artifact: artifacts.Registry, args: [], gasPrice: 2_000_000_000n});
await execute(registry, {account: deployer, functionName: 'setValue', args: [42n], gasPrice: 2_000_000_000n});
```

Contradictory options are refused rather than resolved one way or the other: `gasPrice` together with `maxFeePerGas` or `maxPriorityFeePerGas`, `gasPrice` with `type: 'eip1559'`, an EIP-1559 fee with `type: 'legacy'`, and an `accessList` on a legacy transaction (it cannot carry one). Any `type` other than `'eip1559'` and `'legacy'` is refused too.

## Fees for a whole run

A deploy command can set the fees of every transaction its run builds, without editing a script. There are three run-level values, all optional, all integers in wei:

| Value                  | `rocketh` CLI                                          | `hardhat deploy`             | Sends             |
| ---------------------- | ------------------------------------------------------ | ---------------------------- | ----------------- |
| `gasPrice`             | `--gas-price` (or v1's `--gasprice`)                   | `--gas-price`                | legacy (type 0)   |
| `maxFeePerGas`         | `--max-fee-per-gas` (or v1's `--maxfee`)               | `--max-fee-per-gas`          | EIP-1559 (type 2) |
| `maxPriorityFeePerGas` | `--max-priority-fee-per-gas` (or v1's `--priorityfee`) | `--max-priority-fee-per-gas` | EIP-1559 (type 2) |

::: code-group

```bash [hardhat-deploy]
npx hardhat deploy --network mainnet --max-fee-per-gas 30000000000 --max-priority-fee-per-gas 1000000000
```

```bash [rocketh CLI]
npx rocketh -e mainnet --max-fee-per-gas 30000000000 --max-priority-fee-per-gas 1000000000
```

:::

Programmatically, they are the `gasPrice`, `maxFeePerGas` and `maxPriorityFeePerGas` keys of the execution parameters, as `bigint`s:

```typescript
await loadAndExecuteDeploymentsFromFiles({environment: 'mainnet', gasPrice: 2_000_000_000n});
```

The precedence, highest first:

1. **The call's own fee options.** A call that states ANY of `type`, `gasPrice`, `maxFeePerGas` or `maxPriorityFeePerGas` decides its whole fee set, and none of the run-level values apply to it. There is no per-field merge: a call passing only `maxPriorityFeePerGas` does not pick up a run-level `maxFeePerGas`.
2. **The run-level values**, applied exactly as if the call had passed them. A run-level `gasPrice` sends a legacy transaction on any chain. A run-level `maxFeePerGas` or `maxPriorityFeePerGas` sends EIP-1559 even on a chain declared `transactionType: 'legacy'`, like the per-call fields. Either EIP-1559 value may be given alone; whoever signs fills the other.
3. **The chain's `transactionType`** (above).

They reach every transaction `deploy`, `execute` and `tx` build, so proxies, diamonds and routers inherit them, as do the transactions rocketh sends by itself to bootstrap deterministic deployment. Once set, the run's values are readable as `env.network.gasPrice`, `env.network.maxFeePerGas` and `env.network.maxPriorityFeePerGas` (absent when not set; they are the run's settings, not the chain's current price).

Refused before the run starts, with a message naming both values: a run-level `gasPrice` together with `maxFeePerGas` or `maxPriorityFeePerGas` (hardhat-deploy v1 silently preferred the gas price). A value that is not a non-negative integer is refused too: on the command line only decimal digits are accepted, so `2gwei`, `1e9` or `0x10` are errors rather than guesses. With none of the three set, a run sends exactly what it sent before.

Note that a call carrying an `accessList` but no fee option takes the run-level values, so under a run-level `gasPrice` it is refused (a legacy transaction cannot carry an access list); give that call `type: 'eip1559'` to keep it out of the run-level values.
