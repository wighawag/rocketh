# Rehearsing a deployment on a fork

A **fork run** is a run against a node that forked a real network: anvil started with `--fork-url`, or a `hardhat node` with forking configured. It is how you rehearse a mainnet deployment (above all a Safe-owned upgrade) against the state that actually exists, before doing it for real.

One sentence explains every behaviour on this page: **a fork run IS the forked network for the purposes of deployment RECORDS, and is NOT that network for the purposes of chain IDENTITY.** It reads `deployments/mainnet` and takes mainnet's settings, while the transactions it builds declare whatever chain id the node in front of it reports. The reasoning is in [ADR 0014](https://github.com/wighawag/rocketh/blob/main/docs/adr/0014-a-fork-run-simulates-one-chain-and-talks-to-another.md); everything below is what you need to get a rehearsal working.

## rocketh attaches to a fork, it does not create one

You start the node. rocketh is then TOLD that the node it is pointed at is simulating a given network.

```bash
# anvil, which is what most of this page assumes
anvil --fork-url https://my-mainnet-endpoint.example/rpc

# or, at a pinned block
anvil --fork-url https://my-mainnet-endpoint.example/rpc --fork-block-number 18500000
```

anvil listens on `http://127.0.0.1:8545`, which is also where `hardhat node` listens, and it is the endpoint a fork run dials when nothing says otherwise. Nothing has to be configured for the common case; a fork on another port is one line, in [`whenForked`](#saying-what-differs-whenforked) below.

## Telling rocketh the run is a fork

A run is a fork **because of how it was invoked**. There are three ways to invoke one.

### From the command line: `--is-fork`

The flag takes no argument. `-e` already names the environment, and a fork run's environment name IS the forked network's name, so the two together say everything:

```bash
# in one terminal
anvil --fork-url https://my-mainnet-endpoint.example/rpc

# in another
rocketh -e mainnet --is-fork
```

That is the whole of it, with **no configuration file change at all**. The run reads `deployments/mainnet`, takes whatever you have configured for mainnet under `chains[1]`, impersonates so your Safe-owned steps execute, dials `http://127.0.0.1:8545` and writes nothing back. (If you have no `chains[1]` entry, there is nothing to inherit and the run uses the built-in defaults with no tags. That is still the point of the change: it is your mainnet configuration or nothing, never your local dev node's.)

How it works with nothing declared: you handed rocketh no `provider`, so it asks the node itself which chain it is, dialling the endpoint it is about to run against. anvil forking mainnet answers `1`, so `chains[1]` (mainnet's settings) is found on its own. A `hardhat node` answers `31337` and needs one line of configuration, in [the condition](#what-a-fork-run-inherits-and-the-one-condition) below.

**The flag is an assertion about the node you are pointing at, not an instruction to create a fork.** rocketh attaches to a fork somebody else started; it does not start one. That is why the name is `--is-fork` and why plain `--fork` does not exist: that word reads as an imperative, and it is reserved for the day an in-process engine can honour it (it would need somewhere to fork FROM and a block to fork AT). Without the flag, `rocketh -e mainnet` is a real mainnet run, which is exactly what it should be.

A fork on another port, or any other difference, is one line in [`whenForked`](#saying-what-differs-whenforked), and the flag composes with it:

```bash
rocketh -e mainnet --is-fork   # dials whenForked.rpcUrl when you named one
```

If the node is not up, the run stops and says which endpoint it tried, rather than guessing an id and signing for a chain nobody is running.

### Through hardhat-deploy: `HARDHAT_FORK`

Set `HARDHAT_FORK` to the network you are forking, and hardhat creates the fork in process: no node to start.

```bash
HARDHAT_FORK=mainnet npx hardhat deploy

# at a pinned block
HARDHAT_FORK=mainnet HARDHAT_FORK_NUMBER=18500000 npx hardhat deploy
```

The value is both the hardhat network to fork FROM and the rocketh environment whose deployment records are read, so `HARDHAT_FORK=mainnet` reads `deployments/mainnet`. The plugin creates the forking network, passes its provider to rocketh and builds the fork input for you. It needs the network's endpoint, which the network helpers read from `ETH_NODE_URI_mainnet` (`addForkConfiguration` in `hardhat.config.ts`, see [Forking with `HARDHAT_FORK`](/hardhat-deploy/networks/#forking-with-hardhat_fork)).

::: warning A hardhat fork reports chain 31337
The node hardhat creates keeps its own chain id while it simulates mainnet. Without `environments.mainnet.chain` in `rocketh/config.ts`, rocketh looks the settings up under 31337, your local dev chain, and the rehearsal runs with your dev node's tags and settings instead of mainnet's. Declare the chain of every network you rehearse, as in [the condition](#what-a-fork-run-inherits-and-the-one-condition) below:

```typescript
environments: {
	mainnet: {chain: 1},
},
```

:::

The same applies to a `hardhat node` started with forking and reached with `--is-fork`. anvil does not need it: it reports the forked chain's id.

### Driving `@rocketh/node` yourself

For anvil (or any node you started), call the executor with a fork INPUT instead of an environment name:

```typescript
import {loadAndExecuteDeploymentsFromFiles} from '@rocketh/node';

await loadAndExecuteDeploymentsFromFiles({
	// `fork` names the environment being SIMULATED, which is also the deployments folder read
	environment: {fork: 'mainnet'},
});
```

`{fork: 'mainnet'}` is the whole of the fork input. It also accepts a `chainId`, which states the SIMULATED network's id when the caller happens to know it (`{fork: 'mainnet', chainId: 1}`). No shipped caller supplies it today, so on the hardhat path you state it yourself with the one declaration described in [the condition](#what-a-fork-run-inherits-and-the-one-condition) below.

Nothing has to be declared for the connection. You handed rocketh no `provider`, so it asks the node itself which chain it is talking to, dialling the endpoint it is about to run against: `whenForked.rpcUrl` if you named one, else the conventional local endpoint. Off a fork that is possible only for an environment declaring a local dev id, 31337 or 1337 (see [Environments and chains](../environments/#local-development-chains)): otherwise the endpoint is looked up under the chain id, so asking the node first would mean already knowing the answer.

The node's answer WINS over an `environments[<network>].chain` you declared, because it is the only id a transaction can be signed for. Declaring `chain: 1` therefore stays a statement about the network being SIMULATED (it is what a hardhat fork needs, see below), and never becomes the id your transactions carry.

If the node is not up, the run stops and says which endpoint it tried, rather than guessing an id and signing for a chain nobody is running.

## The node has to confirm it is a fork

`--is-fork`, `HARDHAT_FORK` and `{fork: 'mainnet'}` are claims about the node, and `whenForked.rpcUrl` can point at a live endpoint by mistake. A fork run [acts as the accounts of the network it simulates](#the-accounts-a-rehearsal-sends-from), and [can be told to sign with their keys](#what-a-rehearsal-signs), so there it could send real transactions. So before it reads any account, rocketh asks the node whether it is a fork:

- anvil answers `anvil_nodeInfo` with a `forkConfig` whose `forkUrl` is the url it forks;
- a `hardhat node`, and the engine `HARDHAT_FORK` starts in process, answer `hardhat_metadata` with a `forkedNetwork` (anvil answers it too).

Either one is enough, whatever chain id the node reports. When the node confirms neither (an error, a method it does not have, or a node that is not forking), the run is refused, before it asks for a keystore's password and before any transaction:

```text
Refusing to run as a fork of 'mainnet': the node at https://mainnet.example/<redacted> did not confirm that it is a fork (neither anvil_nodeInfo nor hardhat_metadata reported one), so this run may be talking to the live network. No account was read and nothing was sent.
```

Nothing turns this off: not `--skip-prompts`, not `whenForked.confirm`, and there is no question to answer. Check the endpoint in [`whenForked.rpcUrl`](#saying-what-differs-whenforked) or, under Hardhat, that the script or test opened its connection on the network `fork`.

**A hosted fork whose node answers neither method cannot be used with `--is-fork`.** Declare it as [an environment of its own](#keeping-the-deployments-of-a-long-lived-fork) and deploy to it as an ordinary run. It then starts from its own records rather than mainnet's, asks for confirmation as any network does, and impersonates only with `autoImpersonate: true` in its `overrides`.

## What a fork run inherits, and the one condition

A fork of mainnet is configured **like mainnet**. The [accounts rocketh sends from](#the-accounts-a-rehearsal-sends-from), the deterministic-deployment settings, the unknown-signer policy, the confirmation count, auto-mining, auto-impersonation and the environment **tags** all come from the network being simulated, so a rehearsal predicts the real run. They no longer come from `chains[31337]`, which is where you describe your own local dev node: its `local` tag becoming the tag set of a mainnet rehearsal is exactly the trap this avoids, because deploy scripts branch on tags.

The condition: rocketh has to know the SIMULATED network's chain id, since that is the key it looks the settings up under. It takes the first of

1. the `chainId` supplied with the fork input,
2. `environments[<network>].chain`,
3. the id the node reported.

**On anvil, step 3 is enough and nothing needs declaring.** anvil forking mainnet reports chain id 1 because it is forking mainnet, so `chains[1]` is found on its own.

**On a hardhat node it is not.** That engine reports `31337` while simulating mainnet, so with nothing declared the lookup lands on `chains[31337]`, your dev node's bucket, and you rehearse with the wrong settings and the wrong tags. The remedy is one line, and it is the same line as above:

```typescript
export const config = {
	environments: {
		mainnet: {chain: 1}, // what a fork of `mainnet` is a fork OF
	},
	chains: {
		1: {
			tags: ['mainnet', 'production'],
			confirmationsRequired: 5,
			onUnknownSigner: 'ask',
		},
	},
	data: {},
} as const satisfies UserConfig;
```

Declaring `chain` does not make the fork run object to the node disagreeing with it: the chain-identity check is skipped on a fork precisely because that disagreement is legitimate there. Off a fork the same disagreement is refused and the run stops, because the run would otherwise sign every transaction for whatever chain the node claims to be. The exception is an environment that declares a local development chain (31337 or 1337): that node is on your own machine, so the run warns and continues with the node's id. That is what lets `anvil --fork-url` serve as `localhost`, since anvil keeps the forked network's id. To use a fork with the forked network's deployment records, run it as a fork.

Two things inherit regardless of any of this, because they key on the environment NAME rather than on a chain id: the deployment records, and any `accounts` or `data` entry written under a `mainnet` key. See [Which chain id?](#which-chain-id-two-questions-two-answers) for the entries that key on a number instead.

## Saying what differs: `whenForked`

A fork states only what is true of the FORK, in a `whenForked` sub-key on the forked network's own environment entry:

```typescript
export const config = {
	environments: {
		mainnet: {
			chain: 1,
			overrides: {confirmationsRequired: 2},
			whenForked: {
				rpcUrl: 'http://127.0.0.1:8546', // a fork on a second port
				confirmationsRequired: 9,
			},
		},
	},
	chains: {
		1: {tags: ['mainnet', 'production'], confirmationsRequired: 5},
	},
	data: {},
} as const satisfies UserConfig;
```

It is the same override bag as `overrides` (an endpoint, tags, impersonation, deterministic-deployment settings, and so on), layered on top of it, plus [`signTransactions`](#what-a-rehearsal-signs), which exists nowhere else. The order is `chains[<forked id>]`, then `environments[<network>].overrides`, then `whenForked`, **most specific last**, and the fork layer applies only when the run is a fork. That order describes what a fork INHERITS: the tags, policy and deployment semantics. The connection side of a chain entry (`pollingInterval`, `properties`) still comes from the local bucket the run is actually connected to, since it describes the node you are talking to rather than the network you are simulating. In the example above a fork run gets `confirmationsRequired: 9` and the `mainnet` tags, while a plain `-e mainnet` run gets `2` and never sees the fork's endpoint.

An entry that carries nothing but the fork layer is valid, so saying where a fork listens does not mean declaring a chain you are not using:

```typescript
environments: {
	mainnet: {whenForked: {rpcUrl: 'http://127.0.0.1:8546'}},
}
```

Two things worth knowing about that endpoint. It is only consulted when you did not hand rocketh a `provider` (a provider always wins), which is why the hardhat path never touches it. And you do not have to defend against your own `overrides`: a fork run never dials `overrides.rpcUrl`, because on the environment of a real network that is the REAL network's endpoint, and a rehearsal pointed at production is the one outcome none of this may produce. Only `whenForked.rpcUrl` and the conventional local endpoint are ever dialled by a fork.

**Declaring `whenForked` does not fork anything.** It says what differs ONCE a run is a fork, and the conditional name is chosen to say so. A plain `-e mainnet` run of an environment carrying the key behaves exactly as though the key were not there.

## A fork run does not ask for confirmation

A rehearsal sends nothing to a live chain and [saves nothing](#a-fork-does-not-save-and-you-do-not-have-to-remember-that), so by default a fork run asks neither the question before the run (the environment, the chain, the gas prices) nor the one before `--reset` (which a fork refuses anyway, see [Deployment records](#deployment-records)). You do not need `--skip-prompts` to rehearse, and so you keep the confirmation on your live deploys, and a Safe step on the fork still pauses for you when a terminal is attached rather than throwing.

**`whenForked.confirm` sets the questions**, with the same shape as the chain setting [`confirm`](../environments/#asking-before-a-run-confirm): `true` asks both, an object sets each question, a key it leaves out keeping the fork default (not asking). A long-lived fork whose state you care about is the usual reason:

```typescript
environments: {
	mainnet: {chain: 1, whenForked: {confirm: true}},
}
```

It is the only `confirm` a fork run reads, and it is read from `whenForked` itself. `chains[1].confirm` and `environments.mainnet.overrides.confirm` describe the live network and do not apply to its fork, although every other key of those layers does. `--skip-prompts` still asks for no confirmation, and still forces `--on-unknown-signer throw`. The password of a keystore is not a confirmation: a rehearsal whose [accounts come from a secret kept there](#the-accounts-a-rehearsal-sends-from) asks for it.

## The accounts a rehearsal sends from

A fork inherits the `localAccounts` of the network it simulates, so `deployer: 0` is the address it is in the real run. The rehearsal then deploys from the real deployer, at the addresses the real run would use, and there is nothing to fund, since the account has on the fork the balance it has on the live network. With `HARDHAT_FORK` it is the same.

It also means that:

- **The run needs the secret**, which the address is derived from, although it [signs nothing with it](#what-a-rehearsal-signs). When it is in [Hardhat's keystore](../reference/configuration/#hardhat-keystore), the rehearsal asks for its password, once, although it asks for no confirmation. `--skip-prompts` does not skip that question. `hardhat test` [never opens that keystore](../reference/configuration/#hardhat-keystore), so a test on a fork is stopped instead, unless the secret is in an environment variable or the fork opts out, as below.
- **The run prints a notice**, because the fork node has dev accounts of its own, which it does not use:

```
Environment 'mainnet': an account given by index is one of the local accounts declared in environments.mainnet.overrides.localAccounts, not one of the node's own accounts, which differ (index 0 is 0x58A57ed9d8d624cBD12e2C467D34787555bB1b25, not 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266).
```

To rehearse without the production secret, on CI or in a test say, opt out on the fork only:

```typescript
import {configVariable} from 'rocketh';
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {
		deployer: 0,
		safeOwner: {default: 1, mainnet: '0x1111111111111111111111111111111111111111'},
	},
	environments: {
		mainnet: {
			chain: 1,
			overrides: {localAccounts: {mnemonic: configVariable('MAINNET_MNEMONIC')}},
			whenForked: {localAccounts: null},
		},
	},
	data: {},
} as const satisfies UserConfig;
```

An index is then the fork node's own account, which the node funded and signs for (with `HARDHAT_FORK`, an account of the fork network). It is another address than the real deployer's: new contracts land elsewhere, and a step that only the real deployer may make fails. `safeOwner`, declared by address, is impersonated either way.

## What a rehearsal signs

Nothing, by default. A transaction signed for a chain id is valid on every chain with that id, and anvil reports the one of the network it forks. So whoever runs the fork node could take the signed transactions of a rehearsal and broadcast them on the live network. rocketh therefore has the fork node send as the accounts it holds the keys of (`localAccounts`, a private key, a signer protocol of yours), by impersonating them, and never signs with them. The transaction is the one it would have signed, with the same nonce, gas and fees, and one it could not sign is refused as in the live run. What a signer protocol of yours cannot sign is known to that protocol alone, so there the fork node may accept what the live run refuses.

`whenForked.signTransactions` changes that, and `whenForked.localAccounts` does without the real accounts altogether:

| In `environments.<network>.whenForked`                                      | `deployer: 0` is          | Its transactions are                         | It needs the secret | What can be broadcast on the live network                                                                  |
| --------------------------------------------------------------------------- | ------------------------- | -------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------- |
| nothing, or `signTransactions: false`                                       | the real deployer         | sent by the fork node, which impersonates it | yes                 | nothing rocketh sends                                                                                      |
| `signTransactions: {onRealChainId: 'refuse'}` or `{onRealChainId: 'allow'}` | the real deployer         | signed by rocketh with the real key          | yes                 | with `'refuse'`, nothing: the chain id is a dev one. With `'allow'`, every transaction, on a real chain id |
| `localAccounts: null`                                                       | the fork node's account 0 | sent by the fork node, with its own key      | no                  | nothing of yours: the fork node's keys are its own                                                         |

Sign on a fork when the signing itself is what you rehearse, a hardware wallet say. `onRealChainId` then says what to do when the fork has the chain id of a real network, and has no default:

- **`'refuse'`** stops the run before it reads any secret, unless the node reports a dev chain id (31337, 1337, or one of the [local dev range](../environments/#a-dev-chain-id-that-changes-on-each-start)). A Hardhat fork reports 31337. For anvil, start the fork with `anvil --fork-url <url> --chain-id 31337`. Contracts then see that id, which matters to one that reads it (an EIP-712 domain, a bridge), and the rehearsal needs [`environments.<network>.chain`](#what-a-fork-run-inherits-and-the-one-condition), as on a Hardhat fork.
- **`'allow'`** signs whatever the id, and prints a notice when it is a real one. Use it only with a node you run yourself.

```typescript
environments: {
	mainnet: {chain: 1, whenForked: {signTransactions: {onRealChainId: 'refuse'}}},
}
```

Four things to know about the default:

- **A signature a script makes itself is a real one.** `env.namedSigners.deployer.signer` still holds the key, so a script that signs a permit gets a valid signature, as it would live. When the fork reports the live network's chain id, that signature is valid there too, and so is a transaction the script signs itself. Rehearse such a script against a node you run yourself.
- **A script cannot send from these accounts through the provider**, with [`@rocketh/viem`](https://www.npmjs.com/package/@rocketh/viem)'s `getWritableContract(name, {account})` or `env.network.provider`. On the live network that asks the node to sign, and the node holds no key, so it fails there. The rehearsal refuses it and says so, also when the fork node lists the account. Use `deploy`, `execute` or `tx`.
- **It needs a node that can impersonate**, as anvil and Hardhat do. When the node refuses to, the run stops: it never signs instead. It does not depend on `autoImpersonate`, below, which is about accounts rocketh holds no key for.
- **With hardhat-deploy, a `fork` network of type `http` needs `accounts: 'remote'`.** `HARDHAT_FORK` with `addForkConfiguration` forks in process and needs nothing. But if you write `networks.fork` yourself for a fork node that is already running, and give it `accounts`, Hardhat signs with them whatever is sent through that network. rocketh then refuses to send from an account it holds the key of. Hardhat goes on signing for the accounts only it has the key of, and what it signs can be broadcast on the live network when the fork has its chain id.

rocketh does this because it was told that the run is a fork. A fork you [deploy to as an environment of its own](#keeping-the-deployments-of-a-long-lived-fork), or one that serves as your `localhost`, is an ordinary run, which signs. The reasons are in [ADR 0030](https://github.com/wighawag/rocketh/blob/main/docs/adr/0030-a-fork-run-does-not-sign.md).

## Impersonation is on by default

`autoImpersonate` defaults to **on** for a fork run, and stays off everywhere else. That default is the reason a rehearsal is worth running: impersonation is what makes a node sign for an account you hold no key for, so the Safe-owned or timelock-owned steps EXECUTE and you see the whole upgrade run to the end instead of stopping at the first privileged call.

Only NAMED accounts are impersonation candidates, so the Safe has to appear in `accounts`:

```typescript
export const config = {
	accounts: {
		deployer: {default: 0},
		safeOwner: {default: '0x1111111111111111111111111111111111111111'},
	},
	data: {},
} as const satisfies UserConfig;
```

An explicit `false` still wins, at either level, and that is how you exercise the OTHER path deliberately: with impersonation off, the Safe-owned call is `unsignable` again and the run takes the [unknown-signer](../unknown-signers/) route (pause and ask, or defer). That is worth rehearsing too, since it is what the real run will do.

```typescript
// for one run
await loadAndExecuteDeploymentsFromFiles({
	environment: {fork: 'mainnet'},
	autoImpersonate: false,
});
```

```typescript
// or for every fork of this network
environments: {
	mainnet: {chain: 1, whenForked: {autoImpersonate: false}},
}
```

A Safe stays `impersonated` on a node you reuse. anvil lists an address it has impersonated as one of its own accounts, and keeps listing it, so after a first rehearsal the Safe would look node-held. So when auto-impersonation is on, an account you declared by ADDRESS (`safeOwner: {default: '0x…'}` above) is impersonated and classified `impersonated` whatever the node lists (if the node refuses to impersonate it, it stays `node` when the node lists it and `unsignable` otherwise), and its transactions are captured as such however many runs the node has seen. An account declared by index (`deployer: {default: 0}`) is never impersonated: it is `local` when the network declares `localAccounts`, since rocketh holds its key ([although it does not sign on a fork](#what-a-rehearsal-signs)), and otherwise the node's own, which stays `node`. The decision comes from how you declared the account, not from whether it has code, since an EOA can carry code too (EIP-7702). One consequence: a node's dev account written out by its address is labelled `impersonated` during such a run. It still signs, but it is treated as impersonated in every respect, including `fundImpersonatedAccounts` below, which then pays its gas. Declaring it by index keeps it `node`. Signability is per address, so an address declared both ways (by index under one name, by address under another) is `impersonated` under both names, or `local` under both when the index is a local account.

### Paying the impersonated account's gas: `fundImpersonatedAccounts`

Impersonating the Safe makes the Safe the account that SENDS its calls, and so the one that pays their gas. For real it never is: whoever submits the Safe transaction pays. A Safe usually holds no ETH, so the rehearsal stops at the first Safe call with "insufficient funds".

Turn on `fundImpersonatedAccounts` and rocketh lends an impersonated account the ETH for each of its transactions, then takes it back:

```typescript
export const config = {
	accounts: {
		deployer: {default: 0},
		safeOwner: {default: '0x1111111111111111111111111111111111111111'},
	},
	environments: {
		mainnet: {chain: 1, whenForked: {fundImpersonatedAccounts: true}},
	},
	data: {},
} as const satisfies UserConfig;
```

Just before an impersonated account sends a transaction, rocketh fills in that transaction's gas limit and fees itself, and raises the account's balance by exactly the most it can cost in gas: the gas limit times the max fee per gas (`hardhat_setBalance`, which anvil and hardhat both accept). Once the transaction is mined, it sets the balance to what it would have been had the account paid no gas: the loan and the gas come back out. Only gas is lent: ETH the transaction sends has to come from the account's own balance, so a Safe that cannot afford it fails on the fork as it would for real. A transaction the node refuses gets its loan back straight away. The only moment the account holds more than it has is during its own transaction, and then only by that transaction's gas budget, which matters only to a contract that reads its own balance.

It is off by default, applies only to accounts rocketh impersonated (a key rocketh or the node holds pays as it would for real), and can be set per chain, in `overrides`, in `whenForked` (as above, for fork runs only) or for one run with the `fundImpersonatedAccounts` execution parameter. A run that stops between a transaction and its receipt leaves that loan in place, which on a fork costs nothing. Two transactions from the same impersonated account broadcast at the same moment (a `Promise.all` of two calls) can leave it short; one after the other, as a deploy script runs, they settle exactly.

Impersonation is a node CAPABILITY and `onUnknownSigner` is a POLICY: they stay orthogonal, and the fork-aware default gives the policy no new value. Details in [Handling unknown signers](../unknown-signers/#on-a-fork-or-in-the-browser-impersonation-instead).

## Taking the rehearsal to your Safe

The rehearsal executed those Safe-owned steps by impersonating the Safe, which means the run knows exactly which transactions your multisig now has to send, in what order, and from which address. It keeps that list: `env.capturedTransactions` on the environment the run returns, and `rocketh -e mainnet --is-fork --write-transactions ./batch.json` writes it to a file for whatever tool proposes to your Safe.

The entries you propose are the `impersonated` ones, which is precisely the set that could not have signed for itself. rocketh does not group them for you: it promises the ORDER and tells you who sent each one, and you decide where a batch splits. [Captured transactions](../captured-transactions/) covers reading the split points, and the one case worth knowing about here: with impersonation turned OFF (above), a deferred step never happens, so it produces no entry and the list is what the run DID rather than what it still owes.

## Which chain id? Two questions, two answers

This is where the tools visibly disagree, and it is not a contradiction. A fork run is answering two different questions.

| the question              | the answer                | where you read it                                          | what it decides                                           |
| ------------------------- | ------------------------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| **what am I simulating?** | the network being forked  | `env.network.fork.networkName` (and `.chainId` when known) | configuration lookup, deployment records, semantics, tags |
| **what am I talking to?** | whatever the node reports | `env.network.chain.id`                                     | the `chainId` field of every transaction rocketh builds   |

The second one cannot follow the first. A signed transaction commits to its chain id as part of the signature, and a node rejects an id that is not its own, signed or not, so the only correct value is the one the node in front of you reports.

What the node reports depends on the tool, and both are normal:

| node                   | reports while forking mainnet | so a transaction declares |
| ---------------------- | ----------------------------- | ------------------------- |
| anvil `--fork-url ...` | `1`                           | `1`                       |
| `hardhat node` forking | `31337`                       | `31337`                   |

Neither is a misconfiguration and rocketh warns about neither. anvil is simply indistinguishable from mainnet along every axis rocketh can interrogate (it even serves the real genesis hash), while hardhat's engine keeps its own id.

The practical consequence, and the one thing to check in your config: an `accounts` or `data` entry keyed by a chain NUMBER follows the node, so `{1: '0x...'}` resolves on an anvil fork and falls through to `default` on a hardhat one. Key those entries by the environment name (`{mainnet: '0x...'}`) and they resolve on both.

In a deploy script:

```typescript
if (env.network.fork) {
	console.log(`fork of ${env.network.fork.networkName}, talking to chain ${env.network.chain.id}`);
}
```

`env.network.fork` is absent (falsy) when the run is not a fork, so `if (env.network.fork)` reads naturally. Its `chainId` is present only when it was ESTABLISHED, meaning supplied with the fork input or declared as `environments[<network>].chain`. It is never filled in from the node, because under hardhat that number is the local engine's and calling it "the network being simulated" would be a lie.

## Deployment records

A fork run reads the forked network's folder, `deployments/mainnet`, which is the entire point of forking: your scripts see the real proxies, the real admin, the real addresses, and an idempotent script skips what is already deployed exactly as it would on the real run.

Those records were written on another chain, so the checks that normally protect a folder from being read against the wrong node (the recorded chain id and genesis hash) are skipped on a fork. The same goes for the rule that moves a dev chain's deployments aside when its genesis or its chain id changed: a fork never triggers it.

### A fork does not SAVE, and you do not have to remember that

Reading those records is the point of forking; writing them back is not. **A fork run does not save by default**, on every path: through the hardhat plugin, through `@rocketh/node`, or by calling core yourself. Nothing has to be passed to get that, so a rehearsal cannot write into `deployments/mainnet` because a caller forgot an argument. The rule lives in rocketh itself, which is why the example above passes no `saveDeployments`.

What a fork run saves is therefore in memory only: your scripts see what they just deployed, `env.get('MyContract')` answers, and nothing reaches the folder.

Asking a fork run to save is an **error**, raised before any script runs: `saveDeployments: true` with a fork input, `rocketh -e mainnet --is-fork --save-deployments`, or `npx hardhat deploy --save-deployments true` with `HARDHAT_FORK`. The run stops with:

```text
Refusing to save on a fork run: saving was asked for, and this run is a fork of 'mainnet', so it would write its rehearsal into the deployment records of 'mainnet', the network being simulated.
```

Saving there would put addresses that exist only on the fork node into `deployments/mainnet`, where the next real run, an export and your frontend would trust them. An explicit `saveDeployments: false` is still accepted; it is what a fork run does anyway.

### Keeping the deployments of a long-lived fork

A fork you keep running, and whose deployments you want to keep, is not a rehearsal of mainnet: it is another environment. Declare it as one, with the forked chain's id and the fork node's endpoint, and deploy to it as an ordinary run, without `--is-fork`:

```typescript
export const config = {
	accounts: {deployer: {default: 0}},
	environments: {
		'mainnet-fork': {chain: 1, overrides: {rpcUrl: 'http://127.0.0.1:8545'}},
	},
	data: {},
} as const satisfies UserConfig;
```

```bash
npx rocketh -e mainnet-fork
```

Its records live in `deployments/mainnet-fork`, honestly named, and it starts from its own records rather than mainnet's. It is an ordinary run, so rocketh [signs with the `localAccounts` you give it](#what-a-rehearsal-signs), and what it signs for mainnet's chain id is valid on mainnet: give it none, or keys of its own. The node must report the declared chain id, which anvil does for a fork of mainnet (it reports 1); a node that reports another id is refused, as for any environment (see [The node is not the chain the environment declares](../reference/errors/#the-node-is-not-the-chain-the-environment-declares)). With hardhat-deploy, the same thing is a network of its own in `hardhat.config.ts`, deployed to without `HARDHAT_FORK`.

rocketh deliberately offers no "save a fork somewhere else" destination: a folder named after the network but holding a fork's records invites being read as the network's, and a declared environment gives the same result explicitly.

## Checking the result against live contracts

A rehearsal runs your scripts against the real state, so a script can also check what it deployed against the contracts that are already there, and do it only on a fork:

```typescript
import {erc20Abi} from 'viem';
import {deployScript, artifacts} from '../rocketh/deploy.js';

export default deployScript(
	async ({deploy, read, data, namedAccounts, network}) => {
		const vault = await deploy('Vault', {
			account: namedAccounts.deployer,
			artifact: artifacts.Vault,
			args: [data.usdc],
		});

		if (network.fork) {
			const balance = await read(
				{address: data.usdc, abi: erc20Abi},
				{functionName: 'balanceOf', args: [vault.address]},
			);
			console.log(`vault USDC balance on the fork of ${network.fork.networkName}: ${balance}`);
		}
	},
	{tags: ['Vault']},
);
```

Here `data.usdc` is the token's address per environment ([`data`](../environments/#per-environment-data-data)), which resolves on a fork because data is keyed by the environment name.

## See also

- [Captured transactions](../captured-transactions/) for turning what the rehearsal sent into Safe proposals, and for replaying a deployment inside a Solidity test.
- [Handling unknown signers](../unknown-signers/) for the Safe-owned steps a rehearsal exists to exercise, and for turning impersonation off to test the deferral path.
- [Guarding execute calls](../execute-guard/) for making a deferred privileged step converge on the re-run.
- [A Safe-owned project, end to end](../safe-owned-project/) for a whole rehearsal, from a Safe-owned proxy to the upgrade executed in the Safe app.
- [Production hardening](../production-hardening/) for where a fork rehearsal sits among the other checks before a privileged change.
