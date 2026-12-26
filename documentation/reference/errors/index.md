# Common errors

The errors a run most often stops on, each as rocketh prints it (the first lines, with example values), what it means, and where the fix is explained. Search this page for the start of your message. Every message here is checked against the code by a test, so it reads as it does in your terminal; the values in it (names, addresses, chain ids) are examples.

## Accounts and signers

### A named account cannot be resolved

```text
cannot resolve the named account "deployer" for environment "sepolia" (chain 11155111, endpoint https://sepolia.infura.io/<redacted>):
  - "deployer" is configured as index 0, but the node lists no accounts.
```

The run stopped before any script ran, because an account in `accounts` gives nothing usable for this environment. Most often it is an index (`deployer: 0`) on a real network: without `localAccounts` an index means one of the node's own accounts, and a public endpoint holds none. Declare the environment's `localAccounts`, with the secret as a configuration variable. When it says a configuration variable was not found, the environment declares them and the secret is stored nowhere this run looks: set it with `rocketh keystore set <name>`, or as an environment variable. When it says the value is empty (`privateKey:undefined`), the environment variable you interpolate into the signer string is not set where the run started. The message lists every account that failed, each with its own reason, and ends with the fix for your case. See [Named accounts on a real network](../../named-accounts/#named-accounts-on-a-real-network), and [Under hardhat-deploy](../../named-accounts/#when-the-network-has-no-accounts) when it starts with `Error in community plugin hardhat-deploy:`. Programmatically it is an `UnresolvableAccountsError`.

### A transaction's `from` is an account rocketh cannot sign for

```text
Unknown signer for account 0xfC72680ec948469C21B14F5fFD3FfC7fDa7aE3cD
  Execute the following transaction out-of-band, then re-run:
```

The `from` is a Safe, a timelock or a key rocketh does not hold, and the run had no terminal to pause in (in CI, or with `--skip-prompts` or `--on-unknown-signer throw`), so it deferred the transaction and stopped with an `UnknownSignerError`. Nothing was sent. Execute the printed transaction where its authority lives and run again; a step rocketh checks on chain, or one with a `guard`, is then skipped. From a terminal the run pauses instead and takes the hash of the executed transaction. See [In CI it does not hang, it throws](../../unknown-signers/#in-ci-it-does-not-hang-it-throws) and [What makes the re-run converge](../../unknown-signers/#what-makes-the-re-run-converge).

### rocketh wants to ask you something and there is no terminal

```text
Cannot ask for confirmation: stdin is not a terminal, so there is nobody to answer.
```

A confirmation was needed (the question is printed after this line) and stdin is not a terminal. Run it from a terminal, or pass `--skip-prompts`, which skips every confirmation and forces `--on-unknown-signer throw`. See [CLI](../cli/).

## Chains and deployment folders

### The RPC URL is a configuration variable with no value

```text
Cannot connect to the node of "sepolia": its `rpcUrl` is the configuration variable "SEPOLIA_RPC_URL", which was not found. Set it where this run looks it up (...). No other endpoint was tried.
```

`rpcUrl: configVariable('SEPOLIA_RPC_URL')` names a secret that is stored nowhere this run looks. Store it with `npx rocketh keystore set SEPOLIA_RPC_URL`, or set an environment variable of that name (the only way on CI). The message says so too when the value cannot be read or is not an `http(s)` URL, without showing it. In a browser, pass `resolveConfigurationVariable` in the run parameters. rocketh does not fall back to the chain's public endpoint. See [Configuration variables](../configuration/#configuration-variables). Programmatically it is an `UnresolvableRpcUrlError`.

### The node is not the chain the environment declares

```text
The node reports chainId 31337, but environment "sepolia" declares chain 11155111. Refusing to continue: every transaction would be signed for chain 31337.
```

or, from the `rocketh` command:

```text
The node at https://rpc.example/<redacted> is on chain 31337, but environment "sepolia" is on chain 11155111. Nothing was sent or saved: what this run found on chain 31337 would have been recorded as deployments of "sepolia".
```

The endpoint of the environment answers for another chain. When that node is a fork of the network, say so, and rocketh runs it as a fork: `--is-fork` on the `rocketh` command line, `HARDHAT_FORK` with hardhat-deploy, `environment: {fork: 'sepolia'}` programmatically ([Telling rocketh the run is a fork](../../fork-runs/#telling-rocketh-the-run-is-a-fork)). Otherwise the endpoint, or the chain declared for the environment, is wrong. A local development chain declared as 31337 or 1337 only gets a warning, since a local node that forks another network reports that network's id. The second message names the setting the endpoint comes from; programmatically it is a `WrongChainError`.

### The deployment folder belongs to another chain

```text
Loading deployment from environment 'sepolia' (with chainId: 11155111) for a different chainId (1). The records in deployments/sepolia were made on chain 11155111, and the node of this run is on chain 1. (...) rocketh moves records aside on a chain id change only for a dev run (...)
```

The `.chain` file of `deployments/sepolia` records chain 11155111, and the node of this run is chain 1. rocketh refuses to read records made on another chain, so that pointing a network at another chain cannot make it believe a contract is deployed. Fix the endpoint, or use another environment name for the other chain. See [The folder](../../deployment-records/#the-folder).

When the node is the right one, the records are the wrong ones: earlier versions of the `rocketh` command could save some from an endpoint of another chain, when the same contracts were already there. rocketh deletes and moves nothing: check the files, move the folder away and run again.

When the message says that the chain id is not written as rocketh writes it, the records may well be the right ones: keep them, and correct the `.chain` file as it says.

The last sentence of the message names the one case where rocketh moves the records aside instead: a dev node restarted with a new chain id, whose records were made on a dev chain too (see [Local development chains](../../environments/#local-development-chains)).

### The chain was reset since the records were written

```text
Deployment folder for environment 'localhost' was recorded with genesisHash 0x8e9e..., but the current chain's genesisHash is 0x51d2....
```

Same chain id, but not the same chain: the node was restarted, so the records describe contracts that no longer exist. For a chain you reset on purpose, set `deleteDeploymentsIfDifferentGenesisHash: true` on its chain config and rocketh moves the stale records to the environment's `.previous/` folder itself (it is already on for 31337 and 1337, see [Local development chains](../../environments/#local-development-chains)). The rest of the message covers the case of a stale value in a real network's `.chain` file.

### A deployment folder with no `.chain` file

```text
A '.chain' or '.chainId' file is expected to be present in the deployment folder for network sepolia
```

`deployments/sepolia` exists but does not say which chain it belongs to, so rocketh will not read it. It is usually a folder copied by hand, or one whose `.chain` file was not committed (check your `.gitignore`). Restore the file: it holds `{"chainId": "...", "genesisHash": "..."}` ([The folder](../../deployment-records/#the-folder)).

### The packages of the in-process chain are not installed

```text
This run has no provider and no endpoint, so it runs on a chain in this process, which needs packages that @rocketh/node does not install by itself (not installed: webevm, @webevm/devnode, evm2-wasm).
```

The run is `memory`, or names no environment. Install the packages with the command the message ends with, or, if you meant a node, name its environment. See [Run and test without a node](../../in-process-chain/).

## Fork runs

### `--reset` on a fork run

```text
Refusing to reset on a fork run: this would delete the deployment records of 'mainnet', the network being simulated, and a fork run never writes them back.
```

A fork run reads the forked network's records, so a reset would delete the real ones. Drop `--reset`, or rehearse from a clean slate under another environment name. See [A fork does not SAVE](../../fork-runs/#a-fork-does-not-save-and-you-do-not-have-to-remember-that).

### Saving asked for on a fork run

```text
Refusing to save on a fork run: saving was asked for, and this run is a fork of 'mainnet', so it would write its rehearsal into the deployment records of 'mainnet', the network being simulated.
```

The run was asked to save (`--save-deployments` with `--is-fork`, `--save-deployments true` with `HARDHAT_FORK`, or `saveDeployments: true` with a fork input) and stopped before any script ran. A fork run never saves: what it deploys exists only on the fork node. Drop the option to rehearse; to keep the deployments of a long-lived fork, declare it as an environment of its own and deploy to it without declaring a fork. See [Keeping the deployments of a long-lived fork](../../fork-runs/#keeping-the-deployments-of-a-long-lived-fork).

### The node did not confirm that it is a fork

```text
Refusing to run as a fork of 'mainnet': the node at http://127.0.0.1:8545 did not confirm that it is a fork (neither anvil_nodeInfo nor hardhat_metadata reported one), so this run may be talking to the live network. No account was read and nothing was sent.
```

The run was declared a fork, and its node is not one, or cannot say so. Check that `environments.mainnet.whenForked.rpcUrl` names the fork node and not a live endpoint, and that the node was started as a fork (`anvil --fork-url ...`, not a plain `anvil`). Under Hardhat, the message names the network the run is connected to: with `HARDHAT_FORK` it has to be `fork`, the one `addForkConfiguration` adds, also when a script or a test opens its own connection. No flag skips this check. A hosted fork that answers neither method is declared as an environment of its own. See [The node has to confirm it is a fork](../../fork-runs/#the-node-has-to-confirm-it-is-a-fork).

### The fork has a real chain id, and the config refuses to sign for it

```text
Refusing to sign on this fork of 'mainnet': the node at http://127.0.0.1:8545 reports chain id 1, which is not a local dev one, so whoever runs it could broadcast the signed transactions on the network of that id. environments.mainnet.whenForked.signTransactions is {onRealChainId: 'refuse'}. No account was read and nothing was signed or sent.
```

anvil keeps the chain id of the network it forks. Start it with a dev one, `anvil --fork-url <url> --chain-id 31337` (contracts then see that id), or, for a node you run yourself, set `signTransactions: {onRealChainId: 'allow'}`. If you do not need rocketh to sign on the fork, remove the setting: the node then sends as your accounts. See [What a rehearsal signs](../../fork-runs/#what-a-rehearsal-signs).

### `signTransactions` has another value

```text
environments.mainnet.whenForked.signTransactions cannot be used: it is `true`. It is false, the default, for rocketh not to sign on a fork, or, for it to sign, {onRealChainId: 'refuse'} or {onRealChainId: 'allow'}, which says what to do when the fork has the chain id of a real network.
```

Signing on a fork means choosing what to do on a real chain id, so there is no `true`. See [What a rehearsal signs](../../fork-runs/#what-a-rehearsal-signs).

### The fork node cannot send as an account

```text
Could not send a transaction from 0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266 on this fork of 'mainnet': rocketh does not sign on a fork, and the node refused to impersonate the account (hardhat_impersonateAccount: Method not found). Nothing was signed or sent.
```

By default rocketh has the fork node impersonate the accounts it holds the keys of, and never signs instead. Use a node that can, such as anvil or Hardhat, or have rocketh sign with `whenForked.signTransactions`. See [What a rehearsal signs](../../fork-runs/#what-a-rehearsal-signs).

### Hardhat would sign for the fork

```text
Could not send a transaction from 0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266 on this fork of 'mainnet': rocketh does not sign on a fork, and the hardhat network "fork" has `accounts` of its own, which Hardhat signs its transactions with instead of handing them to the node. Set `accounts: 'remote'` on "fork" in your hardhat config, so that the fork node sends them. Nothing was signed or sent.
```

`networks.fork` is a network of type `http` with a mnemonic or keys, so Hardhat turns every transaction sent through it into a signed one, which the live network would accept when the fork has its chain id. With `accounts: 'remote'` the fork node sends as your accounts. See [What a rehearsal signs](../../fork-runs/#what-a-rehearsal-signs).

### A script sends from a local account through the node

```text
Refusing to send a transaction from 0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266 through the node on this fork of 'mainnet': it would fail on the live network, whose node does not hold the key of this account. rocketh does: send it with `deploy`, `execute` or `tx`, which sign it there.
```

The script used `@rocketh/viem`'s `getWritableContract(name, {account})`, or `env.network.provider`, from an account given by a mnemonic or a key. Both ask the node to sign, and the node of a live network holds no key. The rehearsal stops where the live run would. Send that transaction with `execute` or `tx`.

### The fork node is not running

```text
Could not reach the node at http://127.0.0.1:8545 to ask which chain the fork of "mainnet" is connected to.
```

rocketh attaches to a fork somebody started, it does not start one. Start it (`anvil --fork-url ...`), or name its endpoint in `environments.mainnet.whenForked.rpcUrl`. See [rocketh attaches to a fork](../../fork-runs/#rocketh-attaches-to-a-fork-it-does-not-create-one).

## Transactions and scripts

### A transaction was mined but failed

```text
transaction 0x5c50...e1a7 did not succeed: its receipt reports status 0x0. rocketh requires a successful status before it records anything, so nothing was saved.
...
It reverted with InvalidMessage("").
```

The transaction is on chain and reverted, usually out of gas, a failed `require`, or a constructor that threw. Nothing was recorded for it, so the next run tries the step again once you fix the cause. Programmatically it is an `UnsuccessfulTransactionError`.

To say why, rocketh replays the transaction with `eth_call` at the block it was mined in and decodes the revert data: a custom error with its arguments (decoded with the contract ABI `execute` was given, then the ABI of the deployments at the called address, so a contract the environment has no record of is covered too; the artifact's ABI for a deployment), `Error("...")` for a failed `require`, or `Panic(0x11): ...` with the panic's meaning. The reason is also on the error as `revertReason`. When the replay cannot tell (it does not revert, because the transaction ran out of gas or depended on state that changed, the node does not keep that block's state, or the node does not answer within 5 seconds), the last line says `The revert reason could not be found: ...` instead. A transaction the node refuses instead of mining it is the next entry.

### A transaction was refused because it reverts

```text
setMessage on GreetingsRegistry reverted with InvalidMessage("")
```

The call or the constructor reverts, and the node said so instead of mining the transaction, usually while estimating its gas. That is what happens to a failing `execute` with no `gas`, on a live network too. The reason is decoded as above, from the data in the node's answer. An error of another contract, further down the call, is named when a deployment record of the environment declares it, and shown by its selector otherwise. If several records give that selector another meaning, every reading is shown. Programmatically it is a `TransactionRevertedError`, with the reason as `revertReason`, the raw `data`, and what the node or the wallet threw as `cause`.

A refusal with no such data (not enough funds, a request refused in the wallet, a bare `revert()`) is thrown as the node or the wallet gave it. So is one where Hardhat's network already names the reason (`reverted with custom error 'InvalidMessage("")'`); in Hardhat's own process it has a Solidity stack trace too.

### A read reverted

```text
ownerOf on GreetingsRegistry reverted with NoSuchToken(3)
```

The view function that `read` or `readByName` called reverts. The reason is found and worded as for a transaction, in the entry above, errors of contracts further down the call included, and the same errors are thrown as the node gave them: one with no revert data (a bare `revert()`), and one where Hardhat's network already names the reason. Programmatically it is a `ReadRevertedError`, from `@rocketh/read-execute/errors`, with the same `revertReason`, `data` and `cause`.

### A script returned `true` with no `id`

```text
deploy script "002_set_admin.ts" returned true, which asks rocketh to record it as done and never run it again, but it has no id to record it under.
```

`return true` makes a script run once, and rocketh records that under the script's `id`, which this one does not have. Add one in the options of `deployScript` (`{tags: ['Admin'], id: 'set_admin'}`), or return nothing if the script should run every time. The script itself ran; nothing was recorded for it. See [A script that returns `true` is never run again](../../script-lifecycle/#a-script-that-returns-true-is-never-run-again).

### A guard could not answer

```text
the guard on "getOperationState" of 0xbbbb...bbbb could not be evaluated, so nothing was executed: getOperationState on Timelock reverted with Error("TimelockController: unknown operation")
```

An `execute` guard threw while reading the chain, and a guard that cannot answer stops the run rather than sending a transaction that may already have happened. The end of the line is the underlying failure. See [Trap 2: a guard that cannot answer FAILS the run](../../execute-guard/#trap-2-a-guard-that-cannot-answer-fails-the-run).

### `execute` of `deployViaProxy` mixes its two forms

```text
`execute` for Vault mixes the flat form ({methodName, args}) with the explicit {init, onUpgrade} form.
```

Use one: `{methodName, args}` is called on the first deployment and on every upgrade, `{init, onUpgrade}` names one call for each. Nothing was deployed. See [Upgradeable contracts with proxies](../../proxies/).

## Extensions and `rocketh/config.ts`

### An extension entry is not a function

```text
extension entry "Foo" is a class, which cannot be called with the environment.
```

Something spread into `extensions` exports a class (or a constant) from its root. Every entry is called with the environment, so the root of an extension may hold only curried `(env) => …` functions; the class goes on a subpath. When the package is your own, move it; when it is not, spread only what you use. See [Writing an extension](../../extending/#the-root-export-surface-may-contain-only-curried-functions).

### An extension entry threw before the script started

```text
extension entry "myEntry" threw while the environment was being set up
```

Every entry is called with the environment before each deploy script, whether the script uses it or not, so an entry that throws fails every script. The original message follows on the same line. See [Every entry runs before every script](../../extending/#every-entry-runs-before-every-script).

### `catchUnknownSigner` was given a promise

```text
@rocketh/unknown-signer: catchUnknownSigner takes a FUNCTION, not a promise.
```

Add the arrow: `catchUnknownSigner(() => execute(...))`, not `catchUnknownSigner(execute(...))`. The same applies to `withUnknownSignerPolicy`. See [`catchUnknownSigner` in a migrated script](/hardhat-deploy/migration/#catch-unknown-signer).

### No Hardhat connection in a deploy script

```text
Hardhat deploy connection not found in the environment.
```

`env.getHardhatConnection()` (or `getHardhatConnection(env)`) was called in a run that does not come from Hardhat: the `rocketh` command, a browser, or a test fixture that passes only a provider. Read `env.hardhatConnection`, which is `undefined` there, or pass `extra: {connection}` in the fixture. See [The Hardhat connection](/hardhat-deploy/scripts/#the-hardhat-connection).

## Exporting

### Nothing to export

```text
no deployments to export for environment 'sepolia'
  no such deployment folder: /home/me/my-project/deployments/sepolia
```

`rocketh-export` found no records for that environment. The next lines say why (no folder, an empty folder, or the environments it did find, which usually reveals a typo in `-e`). Nothing was written, and the previous export is left as it was. Programmatically it is a `NoDeploymentsError`. See [Exporting Deployments](../../exporting-and-verifying/#exporting-deployments).

### A configured export could not be written

```text
rocketh-export: a configured export could not be written, so nothing was written (every previous file was left untouched):
  - configured export[1], export of every environment to web/schema.ts (format function):
      the format function returned object, not a string: it must return the file's contents (a string, or a promise of one), or undefined to write nothing
```

`rocketh-export` writes every `export` entry of the config (unless `--only`), and one of them could not be written: no environment holding a deployment, a `format` function that threw or returned neither a string nor `undefined`, or a failed `--verify`. Each failed entry is listed with its index and paths, and nothing was written for any entry. Programmatically it is a `ConfiguredExportError`, whose `failures` hold each entry's error. See [Writing the configured exports without deploying](../../exporting-and-verifying/#writing-the-configured-exports-without-deploying).
