# @rocketh/core

## 0.34.0

### Minor Changes

- d2935e6: A call that fails on the in-process chain says where in the Solidity source, in a project compiled with forge that has `@rocketh/forge` installed: the error's stack starts with the Solidity functions the call went through, each with its file and line, and the same lines are its `solidityTrace`. When the contract gave no reason, the message ends with one (`Reason: 0x... was called and has no code`). It works for transactions, reads and gas estimates. `ast = true` in `foundry.toml` adds the names of internal functions.

  It is on by default. A call that succeeds costs nothing more, and one that fails is run twice. `createInProcessChain({solidityTrace: false})` turns it off. It needs a webevm and an evm2-wasm that have it; with older ones, and in a Hardhat project, errors are what they were.

  What finds the lines is `@rocketh/core/solidity-trace`, which no other module imports, and what reads forge's output is `@rocketh/forge/solidity-build`. `@rocketh/forge/webevm-node` gives the same to webevm-node: `webevm-node --hook @rocketh/forge/webevm-node`.

## 0.33.0

### Minor Changes

- 00019c0: A `read` that reverts now says what was read and names the error, as a transaction does: `ownerOf on Registry reverted with NoSuchToken(3)`, where the node's `execution reverted` used to be all there was. An error of another contract further down the call is named too, when a deployment record declares it. It is a new `ReadRevertedError`, from `@rocketh/read-execute/errors`, with `revertReason`, the revert `data`, and what the node threw as `cause`. The error of an `execute` guard whose read reverts quotes the same words, or the node's own message where that is what `read` throws, which used to show as `[object Object]` on a node reached over HTTP.

  Code that read the `code` or the `message` of the node's error, or a test that expects `execution reverted`, now finds that error under `cause`. An error with no revert data (a bare `revert()`) is thrown unchanged, and so is the error of Hardhat's network when it already names the reason (`reverted with custom error 'NoSuchToken(3)'`), so tests of Hardhat projects see what they saw.

- f71b2f6: An `rpcUrl` can be a configuration variable, so that a URL with an API key in it can be kept in the keystore: `chains: {1: {rpcUrl: configVariable('MAINNET_RPC_URL')}}`, and the same in an environment's `overrides` and `whenForked`. It is looked up as the secrets of `localAccounts` are, only by a run that connects there, and the password of the keystore is asked once per run. The URL never reaches the chain's `info`, an export, a deployment record or a message, which say `configVariable('MAINNET_RPC_URL')`. A variable that gives no URL stops the run with an `UnresolvableRpcUrlError`: there is no fallback to the chain's public endpoint. In a browser, pass `resolveConfigurationVariable`. Runs under Hardhat connect through Hardhat, as before.

  **What may need a change.** The type of `rpcUrl` is now `RpcUrl`, which is `string | ConfigurationVariable`, in the config types and in what `getChainConfigFromUserConfig` and `resolveDevRunEndpoint` return. TypeScript code that reads it as a string has to handle both. Nothing changes at run time for a config that gives strings.

  **`rocketh-export --verify` asks the environment's own endpoint.** It uses the `rpcUrl` of the environment's `overrides` when there is one, as a run does. It used to ask the chain's, which could be a public endpoint.

  An `rpcUrl` of `overrides` or `whenForked` that is unset (`process.env.X` with no `X`) still stops the run, now with a message that says so.

## 0.32.0

### Minor Changes

- 0aece90: `--log-events` (`logEvents` as an execution parameter) prints the events of each transaction a run sends, by name: `Registry emitted MessageChanged(user: 0x..., message: "hello")`. It is off by default, on `rocketh` and on `hardhat deploy`.

  The reason of a failed transaction now also names an error thrown by another contract further down the call, when a deployment record declares it. It used to be a selector and raw bytes.

  `createContractDecoder(contracts)`, from `@rocketh/core`, is what both use: it names calls, events and errors from the names, addresses and ABIs it is given, in a browser too. Structs and nested arrays in the arguments of an error now read `{owner: 0x..., ids: [1,2]}` where numbers used to be quoted.

## 0.31.0

### Minor Changes

- 7b5aab4: A mnemonic, its passphrase or a private key in `localAccounts` can be a configuration variable, as in Hardhat: `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}`. The secret is looked up by name, only when a run on that environment has an account given by index, and once per run. `rocketh` exports `configVariable` (with Hardhat's optional format), and the one from `hardhat/config` is accepted as it is. A key is accepted as Hardhat accepts it, without its `0x` or with blanks around it.

  The runtime does the lookup, through `resolveConfigurationVariable` in the run parameters. `@rocketh/node`, and so the `rocketh` command, reads the environment variable of that name. A variable that is not found, or a runtime that looks up none (a browser), is reported in the same `UnresolvableAccountsError` as the other accounts, by the variable's name and never its value; `UnresolvableAccountReason` gains `configuration-variable-not-found` and `configuration-variable-unreadable`.

  Only `localAccounts` takes one. `accounts: {deployer: configVariable('DEPLOYER_KEY')}` type-checks, as a per-network map would, so it is refused by name with `localAccounts` as the fix (the reason `configuration-variable-as-account`).

  The error of a signer protocol that quotes a URL with the key in it no longer shows the rest of that URL.

- da56dc9: An environment can declare the accounts rocketh signs with: `localAccounts`, a mnemonic (`{mnemonic, passphrase?, count?, path?, initialIndex?}`, as in a Hardhat network's `accounts`) or a list of private keys, with or without their `0x`. A named account given by index (`deployer: 0`) is then that local account, on a live network as on a dev node, with no signer protocol to register; with nothing declared, an index is the node's account, as before.

  It is a chain setting: `chains[<id>]`, then `environments.<name>.overrides`, then `whenForked` on a fork, the most specific one replacing the others. A fork inherits the accounts of the network it simulates, and `null` at any layer means "none here". An unset or unusable secret, or an index beyond the declared accounts, stops the run before any script, in the same `UnresolvableAccountsError` as the other accounts, and no value is printed.

  A mistake that would silently give other accounts is refused too: an option `localAccounts` does not have, a `passphrase` that is declared but unset, not found or empty (`''` means none), and an English mnemonic with a word that is not in the BIP-39 list (the message gives its position, never the word) or a wrong checksum. A mnemonic in another language is not checked.

  What cannot be detected can be seen: before a run asks for confirmation, or before its first script when it asks nothing, it prints each named account that is a local account with its address (`Local accounts of 'sepolia', which rocketh signs with:`). Check it before you fund it. A local dev chain prints none.

- b2e1e96: **Behaviour change: a fork run no longer signs with the keys rocketh holds.** A fork node such as anvil reports the chain id of the network it forks, so whoever runs it could broadcast the signed transactions of a rehearsal on the live network. A transaction from an account rocketh signs for (`localAccounts`, a private key, a signer protocol) is now sent by the fork node, which impersonates the account, on `--is-fork`, `HARDHAT_FORK` and `{fork}` runs alike. The address, nonce, gas and fees are the same as before, `autoImpersonate` has no say in it, and nothing changes off a fork or for the node's own accounts. When the node cannot impersonate, the run stops.

  With hardhat-deploy, a `fork` network of type `http` (written by hand, `addForkConfiguration` makes an in-process one) now needs `accounts: 'remote'` to send from such an account: with `accounts` of its own, Hardhat would sign the transaction itself, so the run stops and says so. The execution parameter `providerSigns` tells rocketh the same of any other provider.

  `environments.<name>.whenForked.signTransactions` makes rocketh sign on a fork: `{onRealChainId: 'refuse'}` refuses a fork whose chain id is not a dev one, before any secret is read, and `{onRealChainId: 'allow'}` signs whatever the id and prints a notice when it is a real one. The default is `false`, and any other value is refused (`ForkSigningRefusedError`).

  A script that sends from such an account through the provider (`@rocketh/viem`'s `getWritableContract(name, {account})`, `env.network.provider`) is refused on a fork that does not sign, even when the fork node lists the account, since it would fail on the live network. Send with `execute` or `tx`.

  In a test with `createTestEnvironment`, a fork run with an account given by key now reaches the mock node as `eth_sendTransaction` instead of `eth_sendRawTransaction`, and fails with `impersonation: 'fail'`. To keep testing what is signed, set `whenForked: {signTransactions: {onRealChainId: 'allow'}}`.

- f4b0fd4: **Breaking: a fork run is refused when its node does not confirm that it is a fork.** A run started with `--is-fork`, `HARDHAT_FORK` or a `{fork}` environment acts as the accounts of the network it simulates, so with `whenForked.rpcUrl` pointing at a live endpoint by mistake it could send real transactions. The node is now always asked (`anvil_nodeInfo`, `hardhat_metadata`), before any account is resolved or any keystore password asked for, and nothing overrides a "no": not `--skip-prompts`, not `whenForked.confirm`, and there is no question left to answer. Before, such a run asked for confirmation, and with `--skip-prompts` it went ahead. anvil and Hardhat confirm their forks, so nothing changes with them.

  A fork service whose node answers neither method can no longer be used with `--is-fork`. Declare it as an environment of its own and deploy to it as an ordinary run: it then has its own records, and impersonates only with `autoImpersonate: true`.

  The refusal is an `UnconfirmedForkError`, which `rocketh` exports with `formatUnconfirmedForkMessage`. The `rocketh` command and Hardhat print it without a stack trace. In `@rocketh/core`, the type `ConfirmationDecision` is gone: `askBeforeRun` and `askBeforeReset` are booleans. The mock node of `createTestEnvironment` confirms the fork of a fork run.

- cca70fd: `localAccounts` works under Hardhat, in `hardhat deploy` and `loadEnvironmentFromHardhat`: an environment that declares them signs with them, whatever `accounts` the Hardhat network configures. With none declared, the Hardhat network's accounts are used as before. A `HARDHAT_FORK` run inherits those of the network it forks, and `whenForked: {localAccounts: null}` goes back to the fork network's accounts.

  A configuration variable in `localAccounts` is looked up as Hardhat looks up its own: the environment variable of that name, else the project's plugins. With `hardhat-keystore`, `npx hardhat keystore set DEPLOYER_MNEMONIC` is all `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}` needs, and one run asks for the password at most once.

  An account given by index that cannot be resolved is reported with the fix for where the index comes from: `localAccounts` when it is declared, the Hardhat network otherwise. `formatUnresolvableAccountsMessage` takes `nodeAccountsName` and `configurationVariableSource` for an entry point to word it.

  When the Hardhat network configures other accounts than the declared ones, a notice says that they are not used, naming that network. A run started another way says "the node's own accounts"; `nodeAccountsName` in the run parameters is what an entry point calls them.

- 1c68659: The `rocketh` command finds a configuration variable of `localAccounts` in Hardhat's keystore, with no Hardhat in the project: a secret stored with `npx hardhat keystore set DEPLOYER_MNEMONIC` serves `rocketh`, `rocketh-forge solidity` and `loadEnvironmentFromFiles` as it serves `hardhat deploy`. The order is Hardhat's: the environment variable, then the development keystore, then the production one, whose password is asked for on the terminal, hidden, at most once per run and only when a needed variable is in it. No keystore is read on CI.

  A wrong password, a keystore that was changed, one of another version than `hardhat-v3-keystore-1`, a symbolic link to no keystore, a home folder that is not an absolute path, and a password needed without a terminal are reported in `UnresolvableAccountsError`, never with the password or the secret. After a wrong password the message says to run again. `--skip-prompts` still asks for that password, as `hardhat deploy --skip-prompts` does.

  `PromptExecutor` gains an optional `promptSecret`, which asks for a text without showing it. `@rocketh/node` now depends on `@noble/ciphers`, loaded only to decrypt a keystore's secret.

## 0.30.0

### Minor Changes

- d71146b: `rocketh-export` writes the `export` entries declared in `rocketh/config.ts`, byte for byte what the end of a deploy run writes, `format` functions included, so a generated contracts file that is not committed is regenerated on a fresh clone or in a web build without deploying. With no output flag it writes only them (no `-e` needed); output flags (`--out`, `--ts`, ...) add to them, as the deploy commands' `--export` does, and the new `--only` leaves them out. `-e <environment>` is handed to the `format` functions; one file that cannot be written writes nothing (`ConfiguredExportError`); `--verify` checks the chain before anything is written (for the configured exports, only the `-e` environment when one is given, else every environment); `--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` are refused without an output flag. From code: `runConfigured` in `@rocketh/export` (`run` and `runAll` still write only the outputs given), `exportConfiguredDeployments` / `renderConfiguredExports` in `@rocketh/node`, which also exports the render-then-write building blocks (`renderDeployments`, `renderAllDeployments`, `writeExportFiles`); `collectDeployments` takes `verify`.

  BREAKING for configs using the fields shipped in the previous minor: a configured export now always covers every environment. `all` and `namedExports` are removed and refused when the config is loaded, with what to write instead, and `format` receives `(deployments, {environment})`: every environment keyed by chain id then environment name, and the environment the export is written for (the deploy run's, or `rocketh-export -e`'s), so a file of one environment, named exports included, is a `format` over `environment`. A `format` may return `undefined` to write nothing for that call, leaving its previous file as it is (what a file of one environment returns when handed none). `ExportFormatter` is no longer generic; `ExportFormatterContext` is new. A configured export that fails at the end of a deploy run now points at `rocketh-export -e <environment>` instead of a new deploy, and every re-run the deploy step suggests names the deployments folder (`-d <folder>`) when it is not the default. An invalid configured export entry is reported by `rocketh-export` as a message rather than a stack trace. See ADR 0026.

## 0.29.0

### Minor Changes

- 76c7b51: A config export entry (`UserConfig.export`) may give a `format` function: it receives the export data (every environment keyed by chain id then environment name by default, the run's environment with `all: false`) and its returned string, awaited when it is a promise, is written as is to each path. The export data types (`ExportedDeploymentsByChain`, `ExportedDeployments`, `ContractExport`, and `ExportFormatter`) are now defined in `@rocketh/core` and re-exported by `@rocketh/node` and `@rocketh/export`; their shape is a published format (ADR 0025). `@rocketh/node` also exports `collectDeployments`, the single-environment counterpart of `collectAllDeployments`.
- 053e2aa: An `export` list in `rocketh/config.ts` (`UserConfig.export`): each entry (`{path, all?, namedExports?, bytecode?, devChainName?}`) is written at the end of every successful deploy run that saved its deployments, under `rocketh` and `hardhat deploy` alike, with the skip and failure rules of `--export`. `all` defaults to `true` (every environment, as `rocketh-export --all --out`). Invalid entries are refused when the config is loaded. `--export` / `--export-all` add to the configured exports.
- 5aa33af: **Breaking: a local dev chain no longer asks for confirmation** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/a-saving-fork-run-is-an-error.md`). A run against a node reporting 31337, 1337 or an id of the local dev range (ADR 0020) that `chains` does not describe now asks neither the confirmation before the run (environment, chain, gas prices) nor the one before `--reset`. Every other chain asks both, as before, and a fork run is unchanged. A new per-chain setting, `confirm: boolean | {run?: boolean, reset?: boolean}` on `ChainUserConfig` (so also in an environment's `overrides`), overrides either default: `confirm: true` on `chains[31337]` restores both questions on a dev node (a fresh id of the range during a dev run included), `confirm: {reset: true}` only the one before `--reset`, and `confirm: false` on a live chain asks nothing there. `--skip-prompts` still asks nothing and still forces `--on-unknown-signer throw`; `confirm` never changes the unknown-signer policy. `ResolvedExecutionParams.askBeforeProceeding` is replaced by `askBeforeRun` and `askBeforeReset` (`ExecutionParams.askBeforeProceeding` keeps its meaning).
- 04fb735: **Breaking: a fork run no longer asks for confirmation by default** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/per-chain-confirm-and-dev-chain-default.md`). A fork run (`rocketh --is-fork`, `HARDHAT_FORK`, or `environment: {fork}`) whose node confirms it is a fork asks neither the question before the run nor the one before `--reset`, whatever chain id the node reports. The node is asked at the confirmation gate: `anvil_nodeInfo` (anvil's `forkConfig.forkUrl`) or `hardhat_metadata` (a Hardhat node's or Hardhat's in-process engine's `forkedNetwork`); an error or a missing method counts as not confirmed. A node that confirms neither is not trusted as a fork: the run prints a line saying the run was given as a fork and the node did not confirm one, and asks both questions, whatever `whenForked.confirm` says. On a verified fork, `environments.<name>.whenForked.confirm` sets the questions (`true` restores both, an object sets each); it is the only `confirm` a fork run reads, so `chains[<forked id>].confirm` and `overrides.confirm`, which describe the live chain, do not apply. `ResolvedExecutionParams.askBeforeRun` / `askBeforeReset` are now a `ConfirmationDecision` (`boolean | 'unless-verified-fork'`). `hardhat deploy` no longer forces `--skip-prompts` on a `HARDHAT_FORK` run (it still does on a plain in-memory network), so it also no longer forces `--on-unknown-signer throw` there: the policy resolves as for any run, and a rehearsal pauses for a Safe when a terminal is attached. Pass `--skip-prompts` to get the previous behaviour; it still asks nothing and forces `throw`.

## 0.28.0

### Minor Changes

- 7bd5a02: A transaction that is mined but reverts (status 0, as on anvil or a live network) now reports its revert reason: rocketh replays it with `eth_call` at the receipt's block and decodes the revert data (a custom error with its arguments, `Error(string)`, or `Panic(uint256)` with its meaning) into the `UnsuccessfulTransactionError` message and its new `revertReason` field. When the replay cannot tell, the message says so in one line. A transaction that succeeds makes no extra request, and the replay is abandoned after 5 seconds, so a node that hangs on it cannot delay the error. `@rocketh/core` exports the `decodeRevertData` and `extractRevertData` helpers it uses, and `broadcastExecution` accepts an optional `abi`, the ABI to decode such a revert with: its errors are tried first, then those of the deployment records at the called address, then `Error(string)` and `Panic(uint256)`. `@rocketh/read-execute`'s `execute` passes the contract's ABI, so a call to a contract the environment has no record of reports its custom error too.

## 0.27.0

### Minor Changes

- f06c255: A dev reset moves the old records aside instead of deleting them (ADR 0020). When a chain's genesis changed (with `deleteDeploymentsIfDifferentGenesisHash` on), and now also when a dev run finds records made on another dev chain id (a dev node restarted with a fresh id), the records are moved to `deployments/<environment>/.previous/` (replaced on every reset) with a console notice naming the old and new ids or genesis hashes. The genesis reset used to delete them silently. A chain id change resets only when the run is a dev run, the recorded id is 31337, 1337 or an undescribed id in the local dev range, and `deleteDeploymentsIfDifferentGenesisHash` is on; every other mismatch still throws, now with a hint naming that rule.

  `DeploymentStore` gains an optional `archive(deploymentsFolder, environmentName, archiveName)` method, implemented by the `@rocketh/node` filesystem store, the `@rocketh/web` VFS store and `@rocketh/test-utils`' `createMapDeploymentStore`. A store without it falls back to deleting, and the notice says nothing was kept. `rocketh` exports `isDevNodeChainId` and `PREVIOUS_RECORDS_FOLDER`.

## 0.26.1

### Patch Changes

- ff0181d: When an extension entry throws while a deploy script's environment is being set up (every entry is called with the environment before the script runs, whether or not the script uses it), the error now names the entry: `extension entry "<name>" threw while the environment was being set up (...): <original message>`. The same error object is rethrown, so code catching it by class still does.
- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.

## 0.26.0

### Minor Changes

- 832b78c: Unknown-signer ergonomics for a Safe-owned call executed through the Safe app.

  - The called function's ABI is printed with an unsignable contract call, as one JSON line (`abi: [...]`) next to `contract:`, ready to paste into a Safe's Transaction Builder when it cannot fetch the target's ABI. `execute` takes it from the deployment it was given (for an overloaded function, the overload actually encoded) and passes it on the new optional `UnknownSignerContractCall.abi`. The thrown `UnknownSignerError`, the interactive pause and `catchUnknownSigner`'s printed block show it; `catchUnknownSigner`'s returned value is unchanged (v1's four keys) and captured transactions do not carry it.
  - The deployment named in the unknown-signer message is found without merging ABIs, so a proxy address (whose main and `_Proxy` records share functions such as `owner()`) no longer logs a "could not resolve a deployment name ... ABI conflict" warning. When several records share the address (`X` and `X_Proxy`, `X_DiamondProxy` or `X_Router`), the base name `X` is shown, deterministically whatever order the records were loaded in.
  - A pasted transaction sent to the account rocketh could not sign for is no longer accepted on that basis alone. A Safe `execTransaction` is decoded: one whose inner call is exactly the request (same `to`, `value`, `data`, operation CALL) is accepted as "the Safe executed exactly this call"; one that executed something else goes to the confirmation prompt, which says what the Safe executed instead. A transaction to the account that carries the requested calldata verbatim is still accepted (for a Safe, only inside a MultiSend DELEGATECALL or a call to the target itself; a Safe call to another contract that merely carries it, such as a timelock `schedule`, goes to confirmation); one that shows nothing of what it executed is now confirmed by the user rather than accepted silently.

## 0.25.1

### Patch Changes

- 2f05095: Fork-rehearsal refinements to 0.25.0.

  - `fundImpersonatedAccounts` lends exactly the most a transaction can cost in gas (its gas limit times its max fee per gas, which rocketh now fills for such a transaction) instead of a flat 1000 ETH. Value is no longer lent, so a Safe sending ETH it does not have fails on the fork as it would for real.
  - Whether an account the node lists in `eth_accounts` is impersonated is now decided by how the config DECLARES it, not by whether it has code (an EOA can carry code too, EIP-7702): with auto-impersonation on, an account declared by address is impersonated and classified `impersonated`, one declared by index stays `node`. If impersonating it fails, it stays `node`. No `eth_getCode` is asked anymore. A node dev account written out by address is therefore treated as impersonated during such a run (including by `fundImpersonatedAccounts`); declare it by index to keep it `node`.

## 0.25.0

### Minor Changes

- 626ff54: Two fixes for rehearsing a Safe-owned step on a fork.

  - `fundImpersonatedAccounts` (chain config, `overrides`, `whenForked`, or per run): lends an impersonated account the ETH for each of its transactions and, once mined, sets its balance to what it would be had it paid no gas. Impersonation makes a Safe the payer of its own calls, which it never is for real, and a Safe usually holds no ETH. Off by default; accounts rocketh did not impersonate are never touched.
  - A named account the node lists in `eth_accounts` but which has contract code is no longer classified `node` when auto-impersonation is on: it is impersonated and classified `impersonated`. anvil lists an address it has impersonated as its own, so on a node reused across rehearsals the Safe's transactions used to be captured as `node`, and a batch consumer filtering on `impersonated` silently got none.

## 0.24.0

### Minor Changes

- 77d4f02: Require `eip-1193@^0.7.1`, a breaking release of the EIP-1193 types, and move to the renamed helpers `@eip-1193/jsonrpc-provider@^0.5.0` (was `eip-1193-jsonrpc-provider`) and `@eip-1193/signer@^0.4.0` (was `eip-1193-signer`).

  Provider types: every slot that takes a provider (`ExecutionParams.provider`, a chain config's `provider`, a `remote` signer, `BaseProvider`) and `env.network.provider` are now `EIP1193CoreProvider` instead of `EIP1193ProviderWithoutEvents`. Since eip-1193 0.7.0 the latter means the browser-wallet surface, so it rejected a provider typed as `EIP1193NodeProvider` or `EIP1193HttpNodeProvider` although rocketh never calls a wallet-only method. `EIP1193CoreProvider` is the set every provider serves, so a wallet, a node and an HTTP node provider are all accepted. In exchange, `env.network.provider` no longer advertises `wallet_*` methods or `eth_subscribe`: rocketh may be running against a node or over plain HTTP, where neither exists.

  What can break in your own code: the provider types rocketh exposes (such as `env.network.provider`) come from `eip-1193`, and 0.7.0 removed the `request()` catch-all overload. A call to a method that is not in the provider's method table, such as `evm_mine` or `hardhat_impersonateAccount`, used to compile silently and is now a type error; type the call against an extended table (`RequestRPC<CoreMethods & {evm_mine: {params: []; result: string}}>`), or for a genuinely dynamic call cast with `provider as unknown as EIP1193GenericRequestProvider`. `EIP1193FeeHistory.reward` is now optional and `gasUsedRatio` is `number[]`.

  Fixed: the gas-price estimate no longer crashes when `eth_feeHistory` omits `reward`, which a node does for an empty `rewardPercentiles` list. It now returns no estimates for no percentiles, and names the missing field otherwise.

- 73cb641: A proxied deployment's `<name>` record carries `implementation` again: the address of the implementation the record describes, as established by the run that wrote it (deployed with, upgraded to, or read from the EIP-1967 slot), never a live reading of the chain. An upgrade deferred to an unsignable owner leaves it on the old implementation. A record written before this change gains the field on the next run that reaches the proxy, without moving `numDeployments`, through the new `keepNumDeployments` option of `env.save`.
- 5cc0bbd: Run-wide fee defaults: `--gas-price`, `--max-fee-per-gas` and `--max-priority-fee-per-gas` (in wei) on the `rocketh` CLI (which also accepts hardhat-deploy v1's `--gasprice`, `--maxfee`, `--priorityfee`) and on `hardhat deploy`, or `gasPrice` / `maxFeePerGas` / `maxPriorityFeePerGas` on `ExecutionParams`. They apply to every transaction whose call states no fee option of its own (deploy, execute, tx, and the deterministic-factory bootstrap); a run-level `gasPrice` sends legacy transactions on any chain, the EIP-1559 values send EIP-1559 even on a chain declared legacy. A run-level `gasPrice` together with an EIP-1559 value, or a value that is not a non-negative integer, is refused at startup. A run that sets none sends exactly what it sent before.

## 0.23.1

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.

## 0.23.0

### Minor Changes

- 66fc44f: Support chains that reject EIP-1559 transactions. A chain declared with `transactionType: 'legacy'` (default `'eip1559'`) gets legacy (type 0) transactions from `deploy`, `execute` and `tx`, deterministic-deployment bootstrapping included, and any call can pass `gasPrice` or `type: 'legacy'` to send a legacy transaction. `gasPrice` combined with `maxFeePerGas` / `maxPriorityFeePerGas` is refused with a message naming both. Chains left at the default send exactly what they sent before.

## 0.22.0

### Minor Changes

- f1301be: A per-network named-account entry of `null` now means the account is absent on that network, as in hardhat-deploy v1, instead of crashing environment construction with a raw `TypeError`. `AccountType` admits `null` as a per-network value; such a name has no entry in `namedAccounts`, `namedSigners`, `addressSigners` or `addressSignability`, and `ResolvedNamedAccounts` / `ResolvedNamedSigners` type it as possibly `undefined`. A name with no entry for the network and no `default` still fails with the readable `cannot get account for ...` message.

## 0.21.0

### Minor Changes

- 4a0525e: A run now remembers what it sent: `env.capturedTransactions` holds every transaction the run broadcast, in order, each carrying the intent (or the raw payload it relayed) and the sender's signability.
- 2e06f01: A transaction hash pasted at the interactive unknown-signer prompt that this node has never heard of no longer ends the run: the question is asked again with that hash offered back as the starting value, so a truncated paste, a dropped character or an RPC that had not caught up costs an edit rather than a re-run. Pressing enter on the offered value looks for the same hash again. The re-asking is bounded and shares ONE budget of three questions per pause with the existing malformed-paste re-ask, so alternating the two cannot loop; when it runs out the transaction defers exactly as `cannot sign` does, saving nothing. `PromptExecutor.promptText` requests gain an optional `initial` (the new `TextPromptRequest` type), honoured by `@rocketh/node` through the prompt library's own initial-value support, recorded by the `@rocketh/test-utils` double, and safely ignorable elsewhere; `@rocketh/web` still supplies no text ability.

## 0.20.0

### Minor Changes

- d479e65: A fork now has somewhere to state what makes it different from the network it forks: a `whenForked` sub-key on that network's own environment entry (`environments: {mainnet: {chain: 1, whenForked: {rpcUrl: 'http://127.0.0.1:8546', autoImpersonate: true}}}`). It is the same override bag as the existing `overrides`, layered on top of it and applied ONLY when the run is a fork, so the order is the forked network's `chains[<id>]`, then that environment's `overrides`, then the fork layer, most specific winning. Declaring it does not put a run into fork mode: a run is a fork because of how it was invoked, and on a plain run of the same environment the layer is ignored entirely. The local endpoint a fork dials is no longer read from `chains[31337]`, which is where a user configures their own dev node, so a dev node on a port of the user's choosing can no longer decide where a fork of another network is expected to listen; with nothing declared a fork dials the conventional local endpoint `http://127.0.0.1:8545` (exported as `CONVENTIONAL_LOCAL_RPC_URL`), which is where both anvil and `hardhat node` listen, so the zero-configuration case is unchanged and a fork no longer needs a local chain entry to have an endpoint at all. The type change is additive: `whenForked` is optional, and `environments[<name>].chain` is now optional too, so an entry may exist only to say where a fork listens.
- ef77a3d: `env.network.fork` now says WHICH network the run simulates instead of "the environment argument was not a string". A run given `{fork: 'mainnet'}` reports `{networkName: 'mainnet'}`, with the forked network's `chainId` when it is known (supplied with the fork input, else declared as `environments['mainnet'].chain`) and absent when neither source said, rather than borrowing the connected node's id. A run with no environment, which is the in-memory default, is no longer flagged as a fork. That case is worth calling out because it is the documented test-fixture idiom (`loadAndExecuteDeploymentsFromFiles({provider})`): `env.network.fork` was previously truthy on every such run and is now absent, so a script branching on it changes course; the run now resolves its chain configuration under the id the node reports rather than always under `31337`, which is identical against a hardhat node and different against one reporting anything else; and its deployment folder is no longer exempt from the chainId/genesis identity check. Each of those was the fork exemption applying where nothing was being forked. The field stays absent (falsy) off a fork, so `if (env.network.fork)` reads exactly as before, and a fork still loads the forked network's deployment records by skipping the chain-identity check at load time.

### Patch Changes

- 6a274cb: A fork run now builds transactions declaring the chain id its NODE reports, instead of always declaring the local chain bucket's 31337. `env.network.chain.id`, which `execute`, `tx` and `deploy` hex-encode into a transaction's `chainId` field, is the id the provider answered with, so a fork against anvil (which reports the forked network's id) no longer signs transactions a node believing itself to be chain 1 would reject, while a fork against hardhat (which reports its own 31337) is unchanged. Only the id follows the node: the rest of `env.network.chain`, above all its rpc urls, still describes the local fork node, and the configuration, deployment records and semantics still follow the network being simulated. The chain-identity warning no longer fires on a fork under either provider shape, since a fork is exactly where the declared (simulated) chain and the node's chain legitimately disagree; off a fork a genuine mismatch still warns, and the id the run adopts is the node's whenever a node answered. `@rocketh/core` changes only in documentation: `Environment['network']['chain']` now states on the type itself that it is the CONNECTED chain and that its `id` is the node's, since that is the field user scripts read.

## 0.19.13

### Patch Changes

- ef2a3f6: Point the playground README at the documentation's new URL, and replace the six-line stub READMEs with real package documentation: what the package is for, how to wire it into `rocketh/config.ts`, a worked example, an option reference, and the gotchas that are easy to get wrong (proxy initializers running through `execute`, a diamond's facet set being declarative so a removed entry removes selectors on chain, `@rocketh/viem` writes bypassing the managed broadcast path, an empty export being an error rather than a no-op).
- 28426fe: Rewrite the npm-facing metadata so the packages are discoverable by the terms people actually search, rather than by a name they have to already know.

  Every package carried the same four keywords (`rocketh`, `ethereum`, `deployment`, `test`), which meant the scope was findable only by someone who had already heard of it. Keywords are now per-package and include the terms a search starts from: `hardhat-deploy`, `solidity`, `smart-contracts`, `evm`, `viem`, plus the specifics each package is the answer to (`create2`/`create3`, `uups`/`erc1967`/`erc173`, `eip-2535`, `etherscan`/`sourcify`, `safe`/`multisig`).

  Descriptions defined each package in terms of rocketh itself ("provide deploy function for rocketh"), which is the one thing a first-time reader on npm cannot yet resolve. They now lead with the capability and anchor it to known concepts. Also fixes a typo in `@rocketh/read-execute` ("read abd execute").

  `rocketh`'s `homepage` now points at https://rocketh.dev rather than the monorepo README.

- e7ce24b: Remove the `./account` subpath export. It pointed at `./dist/account.js`, but there is no `src/account.ts` and nothing was ever emitted for it, so `import '@rocketh/core/account'` always failed to resolve. Nothing imported it. Account resolution is not a standalone helper: `resolveAccount` and `resolveAccountOrUndefined` are methods on `Environment` (`env.resolveAccount('deployer')`).

## 0.19.12

### Patch Changes

- 916507d: Record a deployment whenever the chain agrees with the target, not only when this run is what changed it.

  **The bug.** `deployViaProxy` wrote the proxy's record only inside the branch that performs an upgrade. That answers "did THIS run change anything?", which is a different question from "does the record still describe reality", and the two come apart whenever the upgrade happens somewhere else. For a governed upgrade that is always: the run that wants it throws `UnknownSignerError` at the `_execute` before reaching the save, and the run after governance executes finds the implementation slot already correct and skips the whole branch. No run wrote the record, so it kept the OLD implementation's ABI indefinitely.

  That record is what `@rocketh/export` ships to a frontend, what `env.get<Abi>(name)` hands the next script, and what `@rocketh/doc` documents. All three went silently stale, and only for users whose upgrades are governed by a Safe, a timelock or any other account rocketh cannot sign for, which is exactly why it survived: in the ordinary signable flow the upgrade and the save happen in the same run.

  Reproduced end to end against a local node with `demoes/hardhat-deploy/governance`: after deferring an upgrade, executing it on the multisig, and re-running to convergence, the chain ran the new implementation while `Registry.json` still described the old one.

  **Same defect in `@rocketh/diamond`**, same cause: the save lived inside `if (changesDetected)`. Worth noting the change DETECTION was always right, since it reads the on-chain loupe rather than the record, so a deferred `diamondCut` did converge. Only the record was left behind.

  **`@rocketh/router` was affected too, and does not need governance to reach it.** Its save was guarded on `!existingDeployment || router.newlyDeployed`, and `extraABIs` contribute to the merged ABI without reaching the router's constructor args. So adding one was a silent no-op: the router is not redeployed, nothing is saved, and the record keeps an ABI that omits it.

  All three now re-record when the stored record disagrees with what is declared and on chain, guarded so an ordinary converged re-run still writes nothing. An upgrade a run actually performs still saves unconditionally: two implementations can differ while their ABIs are identical, so making that save conditional would freeze `numDeployments` on a real upgrade and break `upgradeIndex`, which reads the counter to decide which step of an upgrade sequence has already run.

  `upgradeIndex` now has an integration test that runs the story it exists for, `0` then `1` then `2` across separate calls, and asserts the second run broadcasts nothing. Its existing unit tests hand `checkUpgradeIndex` a fabricated record, so they could never have shown that the feature did not survive a reload.

  **`numDeployments` counts changes to the RECORD**, whether rocketh made the change or merely observed one made elsewhere. An upgrade executed by a Safe out-of-band therefore counts exactly as one rocketh sent itself, and the deferred path now produces the same record as the signable path, that field included.

  **Renamed `save`'s `doNotCountAsNewDeployment` option to `considerItAsFreshDeployment`** (`@rocketh/core` type, `rocketh` implementation). The old name promised "do not increment" and actually did something stronger: it ASSERTS a count of 1. That was harmless for its two callers, which each record something deployed exactly once, and a trap for anyone reaching for it to refresh a record whose history matters, which the work above nearly did. The name now states the behaviour. This is a breaking rename of an option on `Environment.save`, and both in-tree callers were updated: `@rocketh/deploy` (recording a CREATE3 address that already holds the right code) and `@rocketh/diamond` (its fresh-diamond path). If you call `save` yourself with the old option name, a plain object literal will fail its excess-property check loudly, but a loosely typed options variable will silently stop asserting a fresh deployment and start incrementing instead.

  **`numDeployments` now survives to disk.** `save()` counted into the in-memory record and then wrote the UNCOUNTED argument, so the field reached a file only when a caller happened to spread an object that already carried one. Anything reading it across runs, `checkUpgradeIndex` most of all, was working from a number that silently restarted. It now serialises the counted record.

  It is **omitted while the count is 1**, which is the overwhelmingly common case and says nothing. Absent already reads back as 1, since the increment is `(old.numDeployments || 1) + 1`, so this keeps files small rather than introducing a case anyone downstream has to remember. A record reset by `considerItAsFreshDeployment` drops the field again.

  Note for anyone with committed `deployments/` folders: the first run after upgrading may rewrite a record that had gone stale and tick its `numDeployments`, which is the fix doing its job. Records that have only ever been deployed once gain nothing, and the occasional file carrying `numDeployments: 1` today will shed it.

## 0.19.11

### Patch Changes

- 8547e39: Replace `pushUnknownSignerPolicy` / `popUnknownSignerPolicy` on the environment with a single `runUnderUnknownSignerPolicy(frame, action)`.

  ```ts
  // before
  env.pushUnknownSignerPolicy({policy: 'throw'});
  try {
  	await action();
  } finally {
  	env.popUnknownSignerPolicy();
  }

  // after
  await env.runUnderUnknownSignerPolicy({policy: 'throw'}, () => action());
  ```

  Behaviour is unchanged: same precedence (innermost frame, else the run's `onUnknownSigner`), same capability ceiling degrading `'ask'` to `'throw'` where no human can be reached, same invariant that a frame never turns a signable account into a throw. `catchUnknownSigner` and `withUnknownSignerPolicy` are untouched at the surface, so no deploy script changes.

  **Why one verb instead of two.** A stranded frame is no longer representable: the environment owns both ends of the scope, so a caller cannot forget the `finally`, and an unbalanced pop (a documented no-op, which meant a leaked policy announced itself only as changed behaviour much later) cannot be written at all.

  **And it is what unblocks the concurrency limitation.** The policy scope is dynamic scope over a sequential run, so `Promise.all` of two actions inside one `catchUnknownSigner` shares one frame and leaks it between them, in both directions since `'ask'` landed (ADR 0006). Fixing that means a scope that follows the ASYNC CAUSAL CHAIN rather than wall-clock time, so that work started inside the wrapper inherits the frame and work started outside it does not: `AsyncLocalStorage` on Node, `AsyncContext` when it reaches browsers.

  What stood in the way was not the storage, it was this API. Two independent verbs can only be backed by ambient mutable state, so the frame stack was part of the published contract of `@rocketh/core` and could not be swapped without a second breaking change. It is now an implementation detail of one method, and `AsyncLocalStorage` being Node-only is not a blocker either: ADR 0007 already established the pattern for a capability only some runtimes provide, injected on the environment by `@rocketh/node`, with a fallback elsewhere.

  The leak itself is NOT fixed here, and the limitation stands until that work lands. This removes the reason it could not be fixed cheaply.

  Only code that drove the seam directly is affected. Nothing in `@rocketh/deploy`, `@rocketh/proxy`, `@rocketh/diamond` or `@rocketh/read-execute` called these.

## 0.19.10

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.

## 0.19.9

### Patch Changes

- c833bda: Message wording: the auto-impersonation note said the node "did not accept it (only a fork or dev node, such as anvil or hardhat, implements that RPC)", which misleads a user who IS on a fork. The same outcome also covers a node that implements the RPC and REFUSED the account, which the suite explicitly tests. The message now says both, matching what the JSDoc already said.

## 0.19.8

### Patch Changes

- 11ab414: Expose `env.addressSignability`, a four-state (`local` / `node` / `impersonated` / `unsignable`) classification of whether rocketh can sign for a given address. Computed after auto-impersonation runs, keyed by lowercased address (like `addressSigners`), returns `'unsignable'` for an address never seen during setup. Additive — no existing behaviour changes and no transaction routing changes.

  Also narrows the auto-impersonation candidate set to named accounts whose resolved signer is `remote` (matching the helper's own doc comment). Before, `hardhat_impersonateAccount` was also sent for `signerOnly` accounts (privateKey, hardware, protocol) that already sign locally, wasting RPC. Dev/fork-only, since `autoImpersonate` is enabled only on simulated networks; the accepted risk is that a script calling `eth_sendTransaction` directly from a privateKey-derived named account on a dev node (which worked by accident) will stop working — those calls should now go through `broadcastExecution`.

- a5db88c: Add the `'ask'` unknown-signer policy and the interactive resolver at the broadcast seam.

  `onUnknownSigner` is now `'throw' | 'ask' | 'auto'`, and `'auto'` (still the default) is CAPABILITY-AWARE: it resolves to `'ask'` where the run can ask a human for text (`env.canPromptForText()`, i.e. a `PromptExecutor` implementing `promptText`) and to `'throw'` where it cannot. Capability is a CEILING, so an explicit `'ask'` also degrades to `'throw'` without a prompt. `@rocketh/node` now supplies its `promptText` ONLY when stdin is a terminal, so a CI run (whose stdin is not) simply has no text capability and takes the throw path: it never prompts and never hangs. The gate lives in the runtime rather than in `canPromptForText()`, which stays pure method presence (ADR 0007), because `prompts` asked a question with no terminal behind it never settles and never rejects (measured in `docs/spikes/ask-policy-interactive-resolver/prompts-non-tty-behaviour.md`).

  Under `'ask'`, a transaction whose `from` is unsignable PAUSES: rocketh presents the exact transaction (the undegraded `UnknownSignerError` message), the user executes it out-of-band on their Safe and pastes the resulting transaction hash, and the run CONTINUES through the same pending-transaction pipeline a normal broadcast uses, returning a real receipt with no send RPC attempted. Because the resolver resolves instead of throwing, a multi-step governed action pauses at each unsignable step and completes in ONE run. The pasted hash is registered with the transaction-hash tracker, so gas reporting does not omit an externally-executed transaction. A hash this node has never heard of is looked up for a bounded number of rounds and then reported as NOT FOUND rather than polled for ever, and a receipt without a successful status fails loudly, naming both the transaction and the pasted hash; neither saves anything. The receipt fetched to check that is handed to the pipeline, so one pasted transaction is waited for once.

  Answering "cannot sign" (or pressing enter, aborting the prompt, or failing to paste a valid hash) degrades to the existing defer workflow: the full transaction is printed and the same `UnknownSignerError` is thrown, still caught by `catchUnknownSigner`. Signable accounts are entirely unaffected — the policy is still consulted only inside the `unsignable` branch, so `local`, `node` and `impersonated` accounts broadcast exactly as before, and a pre-signed `raw` transaction never reaches the seam. `@rocketh/unknown-signer` only gains doc-comment corrections now that `'ask'` exists.

- aac0ca1: Tell the user when auto-impersonation was enabled but did not resolve the account.

  The impersonation attempt deliberately SWALLOWS an unsupported or refused `hardhat_impersonateAccount`, which is what lets `autoImpersonate` be harmless on a provider that is not a dev node. The cost was silence: a user who switched it on against the wrong kind of node got an unknown-signer error later with nothing saying impersonation had ever been tried. `UnknownSignerErrorData` now carries an optional `autoImpersonation` outcome, and the error message says which of two things happened: `'attempted'` (this account WAS a candidate, `hardhat_impersonateAccount` was sent and the node did not accept it) or `'not-a-candidate'` (never attempted for this account, because the candidates are the NAMED accounts the node would otherwise have to sign for). The two shapes have different fixes, so they do not collapse into one message, and the note is printed directly under the error's header rather than after `data:`, which for a deployment is the whole creation bytecode.

  With `autoImpersonate` off, the message is byte-for-byte unchanged: no new noise on the common path, where the user never asked for impersonation at all.

  It is a MESSAGE detail and nothing more (ADR 0006). `autoImpersonate` remains a NODE CAPABILITY resolved BEFORE the seam and `onUnknownSigner` remains the POLICY afterwards: the outcome is recorded at setup and read only where the error is built, inside the `unsignable` branch, so no control flow, no signability classification and no policy decision changed. Documentation gains the browser/fork route: `@rocketh/web` implements no text prompt by design, so `'ask'` degrades to `throw` there, and the fork answer is impersonation rather than interactivity, with its three real constraints (naming the addresses is mandatory, it needs a node implementing the impersonation RPC, and it is run-level rather than per-transaction).

- 9319520: Make the unknown-signer policy reachable from the shell and settable once for every chain.
  - **New CLI option on both CLIs:** `rocketh --on-unknown-signer <throw|ask|auto>` and `hardhat deploy --on-unknown-signer <throw|ask|auto>`. Previously the only run-level lever was the programmatic `ExecutionParams.onUnknownSigner`, so there was no way to say "not interactive, just this once" from a terminal. An invalid value is rejected by name rather than silently passed through, and omitting the flag leaves config in charge.
  - **Fix: `--skip-prompts` now also forces `throw`** on both CLIs. It is documented as "skip any prompts" but only ever silenced the reset and gas-price confirmations, which was harmless until the interactive resolver landed and made `'auto'` prompt by default on a TTY. It wins over an explicit `--on-unknown-signer ask`, since asking to be prompted and not prompted at once is a contradiction and not prompting is the safe half. (For hardhat-deploy this also covers an in-memory network, where `skipPrompts` is forced on and there is no Safe to execute anything on.)
  - **New top-level `onUnknownSigner` in `UserConfig`**, so a repo-wide default is one line instead of one per `chains[id]` entry. Full precedence is now run parameter (including the CLI flag) > chain config > top-level config > the built-in `'auto'`; a more specific setting always wins.

  Docs: `@rocketh/unknown-signer` is now documented primarily as an EXTENSION (spread it into `extensions` and call `catchUnknownSigner(() => …)` straight off the deploy-script environment, no `env` threading), with the curried `catchUnknownSigner(env)(…)` form shown for use outside a deploy script.

- 2797550: Carry a text-prompt CAPABILITY on the environment, on every construction path. `PromptExecutor` gains an OPTIONAL `promptText` method (returning `{value}` or `{cancelled: true}`) whose ABSENCE is the capability signal, and the prompt now rides `ExecutionParams.promptExecutor` (and its resolved form) — the same road `autoImpersonate` travels — so it reaches `createEnvironment` from the executor, from `loadEnvironmentFromStore` (the path hardhat-deploy takes, where no executor is in scope) and from the shared test harness alike. Environments expose the per-CAPABILITY predicate `env.canPromptForText()`, true only when a text prompt genuinely exists: a prompt object being present is not enough, since `@rocketh/web`'s confirm returns `{proceed: true}` without asking anyone. See `docs/adr/0007-prompt-capability-on-the-environment-not-the-executor.md`.

  `@rocketh/node` implements `promptText` (reading the answer keyed by `request.name`, as the `prompts` library returns it) and supplies its prompt on the hardhat-deploy path, so those runs carry the capability by default; a caller-supplied prompt still wins. `@rocketh/web` deliberately does not implement it. Purely additive and inert: nothing branches on the capability yet, and `onUnknownSigner` resolves and broadcasts exactly as before.

- 43b9545: Throw a first-class `UnknownSignerError` at the single broadcast choke point when a transaction's `from` is unsignable, replacing the opaque `cannot get signer for ...` error there. Because `deploy`, `execute`, `tx` and the proxy upgrade path all funnel through `broadcastTransaction`, the mechanism is transaction-agnostic: a Safe/multisig owner, a hardware wallet left unplugged or any account rocketh cannot sign for now surfaces the exact transaction to execute out-of-band. The decision is made on `addressSignability`, so `local`, `node` and `impersonated` accounts broadcast exactly as before.

  Add `onUnknownSigner: 'throw' | 'auto'`, resolved as execution param > chain config > default `'auto'`, mirroring how `autoImpersonate` is threaded. `'auto'` degrades to `'throw'` while no interactive resolver exists, so CI never prompts and never hangs. It is a POLICY, orthogonal to the `autoImpersonate` node-capability switch (which runs before the seam and is unchanged), and it deliberately has no `'impersonate'` value.

  Add `env.pushUnknownSignerPolicy(frame)` / `env.popUnknownSignerPolicy()` to the `Environment` interface: a scoped policy-frame stack that `@rocketh/unknown-signer`'s `catchUnknownSigner` will use. A frame changes what happens to an `unsignable` account only — it never turns a `local`, `node` or `impersonated` account into a throw.

  `@rocketh/test-utils` is a test-only touch: harness tests that broadcast from a named account the mock node did not list in `eth_accounts` now declare `nodeAccounts`, since such an account is (correctly) unsignable.

- e20634b: Name the function in an `UnknownSignerError` raised from a contract call. `execute` / `executeByName` now declare the call they encode through the new `options.contract` on `env.broadcastExecution` (`{method, args}`), and the seam at the broadcast choke point turns it into `contract: {name?, method, args}` on the error. A user whose proxy owner is a Safe therefore reads `contract: Proxy.upgradeTo("0x...")` and knows which function to run out-of-band, instead of only an address.

  `contract.name` is resolved on the error path through the environment's existing `fromAddressToNamedABIOrNull`, so it is absent when the target address matches no deployment (the message then falls back to `to`), and enrichment can never replace the error with an unrelated one.

  Non-contract paths are unchanged and leave `contract` unset: a plain `tx()`, a value transfer and a deploy have no function to name.

  `@rocketh/test-utils` is a type-only touch, mirroring the widened `broadcastExecution` signature.

- d800333: Add `UnknownSignerError` to `@rocketh/core`, the shared carrier for "the transaction a human or multisig must execute out-of-band". Thrown when a privileged call targets an account rocketh cannot sign for (for example a Safe that owns a proxy). The payload mirrors hardhat-deploy v1's shape — `{from, to?, data?, value?, contract?: {name?, method, args}}` — with one deliberate divergence: `contract.name` is optional and resolved downstream by reverse-lookup (see ADR 0006). Exported as both a value and a type so importers can `catch` via `instanceof` or fall back to `err.name === 'UnknownSignerError'` across dual-published boundaries.
- 01d5bfb: `withEnvironment` now refuses a bad extension root export BY NAME instead of failing with an anonymous `TypeError`.

  An extension package's root may export only curried `(env) => …` functions, because the documented user idiom is a namespace spread (`{...deployExtension, ...myExtension}`) and every entry is called as `value(env)`. A re-exported class or plain constant previously died on `Class constructor … cannot be invoked without 'new'` or `func is not a function`, neither of which says WHICH export is at fault, and this happens at deploy-script run time rather than at build time. Both are now rejected with the offending key named and the fix stated (move it to a subpath export, as `@rocketh/unknown-signer` does with `UnknownSignerError` on `./errors`).

  No working configuration changes: both shapes already threw here, so this only replaces an unhelpful crash with a diagnosable one. Getters (`(env) => value` returning a non-function) remain a supported shape and are unaffected, since the check is on the ENTRY being callable and never on what it returns.

## 0.19.7

### Patch Changes

- 09ea46d: Fix "cannot get signer" for named accounts declared with a private key, a signer protocol, or a checksummed address. `addressSigners` is now keyed by a lowercased address at both write sites and at the leftover-account filter, matching every reader (which already lowercased). `resolveAccountOrUndefined` now normalises like `resolveAccount`, so both resolvers agree. Address values exposed by `namedAccounts`/`unnamedAccounts` are unchanged.

## 0.19.6

### Patch Changes

- 6456996: Fix spurious deployment wipes caused by using the `"earliest"` block tag as the genesis fingerprint.

  rocketh fetched the chain's genesis hash via `eth_getBlockByNumber("earliest")`. On pruned nodes `"earliest"` does not return genesis — geth resolves it to `HistoryPruningCutoff()` and reth to `earliest_block_number()`, i.e. the prune-cutoff block whose hash is not the genesis hash and drifts as history is pruned. The recorded `.chain` genesisHash therefore stopped matching, and because `deleteDeploymentsIfDifferentGenesisHash` was hardcoded `true` for every non-fork environment, rocketh silently deleted the entire deployments folder on real chains whenever the node pruned (or two nodes pruned to different points).

  Genesis is now fetched explicitly via block number `0x0`. On a pruned node that throws (geth `PrunedHistoryError` / reth `PrunedHistoryUnavailable`) or returns null, the genesis hash is left undefined and the mismatch check is skipped entirely — no delete, no throw. Dev/full nodes (never pruned) keep returning the real genesis, so reset detection still works there.

  The delete-on-mismatch behavior is now configurable via a new chain config option `deleteDeploymentsIfDifferentGenesisHash` (resolved like `autoMine`/`autoImpersonate`), using `??` so an explicit `false` on a default-`true` chain actually opts out (`||` would have silently ignored the opt-out). It defaults to `true` for the recognised dev chain ids 1337 and 31337 (reset detection out of the box) and `false` everywhere else. Non-dev chains now throw with a clear reason on a genesis mismatch instead of silently wiping — the message explains how to mark a resettable chain (set the option to `true`) or recover a stale `.chain` (remove its `genesisHash` field, e.g. left over from the old `"earliest"` behavior). The option also inherits per-environment `overrides` for free.

## 0.19.5

### Patch Changes

- 7249888: Allow arbitrary `@custom:*` natspec keys (e.g. `@custom:oz-upgrades-unsafe-allow`) on `DevMethodDoc` so OpenZeppelin upgradeable-contract natspec type-checks without casting — issue #44

## 0.19.4

### Patch Changes

- b2987d7: Do not include viem's default public RPC in a chain's `info.rpcUrls` by default.

  Previously, for every viem-known chain, rocketh merged viem's default public RPC
  endpoint (e.g. `https://<id>.rpc.thirdweb.com`) into `chains[id].info.rpcUrls`.
  That endpoint is rate-limited, can disappear, and was getting baked into
  serialized chain info (frontend exports, wallet "add network" data).

  Now, only an RPC url set explicitly in the config appears in `info.rpcUrls`; the
  required `default` entry is kept with an empty `http` list otherwise. Chain
  metadata (name, nativeCurrency, multicall3, block explorers, ...) is still always
  populated from viem. Deploying keeps working with zero config: viem's default RPC
  is still provided to the deploy path via the chain's top-level `rpcUrl`, so it is
  used but never serialized.

  Set the new top-level config flag `includeDefaultRPCUrlsInChainInfos: true` to
  restore the previous behavior of including viem's default RPC in `info.rpcUrls`.

  Also exposes `mergeChainConfig` from `@rocketh/node` (the pure per-chain merge
  used during config resolution).

## 0.19.3

### Patch Changes

- 034b3a7: retry config + read-execute use it for AbiDecodingZeroDataError errors on existing deployments

## 0.19.2

### Patch Changes

- c6fa24e: add reset + make loading deployment a separate step from createEnvionment

## 0.19.1

### Patch Changes

- packagesWithLogsEnabled + latest deps

## 0.19.0

### Minor Changes

- autoMine

## 0.18.4

### Patch Changes

- environment refactor for simpler extensions

## 0.18.3

### Patch Changes

- add confirmationsRequired option

## 0.18.2

### Patch Changes

- fix package version

## 0.18.1

### Patch Changes

- revert mistake

## 0.18.0

### Minor Changes

- inject default chains instead of getting it at runtime

## 0.17.17

### Patch Changes

- fix address resolution

## 0.17.16

### Patch Changes

- fix

## 0.17.15

### Patch Changes

- ignore supportsInterface conflit for ERC173Proxy

## 0.17.14

### Patch Changes

- latest deps

## 0.17.13

### Patch Changes

- add auto impersonation

## 0.17.12

### Patch Changes

- add metadata to packages

## 0.17.11

### Patch Changes

- add licenses

## 0.17.10

### Patch Changes

- update deps

## 0.17.9

### Patch Changes

- 8ef1407: fix typos + improvements
- ef83a74: update deps
- ce1e98f: readme
- e01378e: publish src too

## 0.17.8

### Patch Changes

- add logging

## 0.17.7

### Patch Changes

- f7a81d8: refactor logging

## 0.17.6

### Patch Changes

- f4431ed: removing dependence on ethers

## 0.17.5

### Patch Changes

- update deps and dev deps

## 0.17.4

### Patch Changes

- provider available: doNotRequireRpcURL

## 0.17.3

### Patch Changes

- dc5aefe: allow for custom deployment message

## 0.17.2

### Patch Changes

- add ability to add message to simple tx broadcast

## 0.17.1

### Patch Changes

- 6642ece: reorg using @rocketh/core for utility functions and types (still reexported from rocketh)
