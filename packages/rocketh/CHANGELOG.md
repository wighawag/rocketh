# rocketh

## 0.37.1

### Patch Changes

- d2f51af: A run that waits for a receipt from a node with automine off says so after ten seconds, and what to do about it. It used to wait without a word.

## 0.37.0

### Minor Changes

- d2935e6: A call that fails on the in-process chain says where in the Solidity source, in a project compiled with forge that has `@rocketh/forge` installed: the error's stack starts with the Solidity functions the call went through, each with its file and line, and the same lines are its `solidityTrace`. When the contract gave no reason, the message ends with one (`Reason: 0x... was called and has no code`). It works for transactions, reads and gas estimates. `ast = true` in `foundry.toml` adds the names of internal functions.

  It is on by default. A call that succeeds costs nothing more, and one that fails is run twice. `createInProcessChain({solidityTrace: false})` turns it off. It needs a webevm and an evm2-wasm that have it; with older ones, and in a Hardhat project, errors are what they were.

  What finds the lines is `@rocketh/core/solidity-trace`, which no other module imports, and what reads forge's output is `@rocketh/forge/solidity-build`. `@rocketh/forge/webevm-node` gives the same to webevm-node: `webevm-node --hook @rocketh/forge/webevm-node`.

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0

## 0.36.0

### Minor Changes

- dd85b7d: Solidity's `console.log` prints on the in-process chain (a `memory` run with no provider, and `createInProcessChain`), with Hardhat's library and with forge-std's. It prints when Hardhat does: for a transaction and a call, reverted ones included, and not for the gas estimate made before a transaction, unless the contract fails in that estimate.

  It is on by default, so a run or a test whose contracts log now prints those lines on the standard output. `createInProcessChain({consoleLog: false})` turns it off, and a function given instead receives each line.

## 0.35.0

### Minor Changes

- 28f9518: The `rocketh` command now stops when the endpoint of an environment serves another chain than the one it declares (`WrongChainError`). It used to go on: the node refused a transaction signed for another chain, but when the same contracts were already there nothing was sent, and the other chain's deployments were saved as this environment's. The run stops before it reads an account or asks for a keystore password for one, and before it sends or saves anything. A node that answers `eth_chainId` with something that is not a chain id is refused too. Runs given a provider, `hardhat deploy` among them, already refused another chain. Environments that declare 31337 or 1337, whatever id their dev node has, and fork runs are not affected.

  **What may stop working.** An environment of a live network whose endpoint points at a local fork with another chain id, run without saying it is a fork. Run it with `--is-fork`, and put the endpoint in `environments.<name>.whenForked.rpcUrl`.

  If such a run left wrong records, `deployments/<name>/.chain` holds the other chain's id, and the next run on the right endpoint stops: its message now says so. rocketh does not delete them: check them and move the folder away.

## 0.34.0

### Minor Changes

- 00019c0: A `read` that reverts now says what was read and names the error, as a transaction does: `ownerOf on Registry reverted with NoSuchToken(3)`, where the node's `execution reverted` used to be all there was. An error of another contract further down the call is named too, when a deployment record declares it. It is a new `ReadRevertedError`, from `@rocketh/read-execute/errors`, with `revertReason`, the revert `data`, and what the node threw as `cause`. The error of an `execute` guard whose read reverts quotes the same words, or the node's own message where that is what `read` throws, which used to show as `[object Object]` on a node reached over HTTP.

  Code that read the `code` or the `message` of the node's error, or a test that expects `execution reverted`, now finds that error under `cause`. An error with no revert data (a bare `revert()`) is thrown unchanged, and so is the error of Hardhat's network when it already names the reason (`reverted with custom error 'NoSuchToken(3)'`), so tests of Hardhat projects see what they saw.

- f71b2f6: An `rpcUrl` can be a configuration variable, so that a URL with an API key in it can be kept in the keystore: `chains: {1: {rpcUrl: configVariable('MAINNET_RPC_URL')}}`, and the same in an environment's `overrides` and `whenForked`. It is looked up as the secrets of `localAccounts` are, only by a run that connects there, and the password of the keystore is asked once per run. The URL never reaches the chain's `info`, an export, a deployment record or a message, which say `configVariable('MAINNET_RPC_URL')`. A variable that gives no URL stops the run with an `UnresolvableRpcUrlError`: there is no fallback to the chain's public endpoint. In a browser, pass `resolveConfigurationVariable`. Runs under Hardhat connect through Hardhat, as before.

  **What may need a change.** The type of `rpcUrl` is now `RpcUrl`, which is `string | ConfigurationVariable`, in the config types and in what `getChainConfigFromUserConfig` and `resolveDevRunEndpoint` return. TypeScript code that reads it as a string has to handle both. Nothing changes at run time for a config that gives strings.

  **`rocketh-export --verify` asks the environment's own endpoint.** It uses the `rpcUrl` of the environment's `overrides` when there is one, as a run does. It used to ask the chain's, which could be a public endpoint.

  An `rpcUrl` of `overrides` or `whenForked` that is unset (`process.env.X` with no `X`) still stops the run, now with a message that says so.

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0

## 0.33.0

### Minor Changes

- 0aece90: `--log-events` (`logEvents` as an execution parameter) prints the events of each transaction a run sends, by name: `Registry emitted MessageChanged(user: 0x..., message: "hello")`. It is off by default, on `rocketh` and on `hardhat deploy`.

  The reason of a failed transaction now also names an error thrown by another contract further down the call, when a deployment record declares it. It used to be a selector and raw bytes.

  `createContractDecoder(contracts)`, from `@rocketh/core`, is what both use: it names calls, events and errors from the names, addresses and ABIs it is given, in a browser too. Structs and nested arrays in the arguments of an error now read `{owner: 0x..., ids: [1,2]}` where numbers used to be quoted.

### Patch Changes

- Updated dependencies [0aece90]
  - @rocketh/core@0.32.0

## 0.32.1

### Patch Changes

- 0284a85: On Hardhat's network, in process or through `hardhat node`, a transaction refused because it reverts throws Hardhat's own error again when Hardhat names the reason (`reverted with custom error 'InvalidMessage("")'`), as before 0.32.0. That error has a Solidity stack trace (in process), names the errors of contracts further down the call, and has the words tests of Hardhat projects look for. On nodes of any other kind, `TransactionRevertedError` names the error as in 0.32.0.
- 1e2111e: A mnemonic or a key of `localAccounts` whose environment variable is set to `SECRET`, as hardhat-deploy's network helpers allow (`MNEMONIC_sepolia=SECRET`), now stops the run with how to move the secret, instead of "is not a phrase of 12, 15, 18, 21 or 24 words". `localAccounts` does not follow that word: a variable that is not set is already looked up in Hardhat's keystore.

## 0.32.0

### Minor Changes

- 44c511f: A transaction the node refuses because it reverts, usually while estimating its gas, now says what was called and names the error: `setMessage on GreetingsRegistry reverted with InvalidMessage("")`, where the node's own text used to be all there was. It is a new `TransactionRevertedError`, with `revertReason`, the revert `data`, and what the node or the wallet threw as `cause`. Code that read `code` or `message` of that original error now finds it under `cause`. An error with no revert data is thrown unchanged, and so is the node's answer to a transaction handed over already signed. The commands (`rocketh`, `rocketh-forge solidity`) print that one line and exit with code 1.

## 0.31.0

### Minor Changes

- 8f2906b: A `memory` run with no provider now runs on a chain in the same process: `rocketh -e memory`, or `loadAndExecuteDeploymentsFromFiles({})` in a test, needs no anvil and no Hardhat. Install its packages, which are optional peer dependencies, to use it: `webevm`, `@webevm/devnode` and `evm2-wasm`. The chain holds anvil's ten accounts, or the `localAccounts` the environment declares, funded. An environment named `memory` that declared a `chain` used to connect to that chain's endpoint (`127.0.0.1:8545` for 31337, or its `chains[<id>].rpcUrl`): to keep doing so, give it the endpoint in its own `overrides.rpcUrl`.

  `createInProcessChain()`, from `@rocketh/node/in-process-chain`, gives that chain to a caller: its provider, to hand to a run of an environment of any name, and its state as the alloc map forge's `vm.loadAllocs` reads.

## 0.30.0

### Minor Changes

- b26ec7a: A run stopped by the node now says why. A refusal, such as an account without funds, reaches rocketh as the node's JSON-RPC error, which is not an `Error`, and the `rocketh` command crashed with `UnhandledPromiseRejection ... "#<Object>"`. It now prints the message and the code (`Insufficient funds for gas * price + value (code -32003)`) and exits with code 1. A node that cannot be reached is reported the same way, with the endpoint redacted: the stack trace printed before showed the whole URL, its API key included.

  `hardhat deploy`, `rocketh-forge`, `rocketh-export`, `rocketh-doc` and `rocketh-verify` print anything thrown that is not an error in the same way, and `rocketh-export --verify` no longer shows the endpoint's key when the node does not answer. `rocketh` and `@rocketh/node` export the wording as `describeRpcFailure`.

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

- c36ebc1: A named account given as a private key needs no registered signer protocol any more: `rocketh` signs for a bare key (`'0x' + 64 hex`) and for `privateKey:0x...` itself, under the CLI, hardhat-deploy, tests and the browser alike. `signerProtocols: {privateKey}` from `@rocketh/signer` keeps working, and a `privateKey` protocol you register is still the one used. The signing code is loaded only when an account needs it. What a web app that gives rocketh no key loads at startup still grows a little, by how much depends on its bundler: about 2.5 KB gzipped with Vite 7 and 8, about 23 KB with esbuild's code splitting, whose entry chunk imports a shared one that holds secp256k1.

  `UnresolvableAccountReason` loses `private-key-without-protocol`, which can no longer happen. `rocketh` now depends on `viem` directly (it was already installed through `@rocketh/core`).

- 1c68659: The `rocketh` command finds a configuration variable of `localAccounts` in Hardhat's keystore, with no Hardhat in the project: a secret stored with `npx hardhat keystore set DEPLOYER_MNEMONIC` serves `rocketh`, `rocketh-forge solidity` and `loadEnvironmentFromFiles` as it serves `hardhat deploy`. The order is Hardhat's: the environment variable, then the development keystore, then the production one, whose password is asked for on the terminal, hidden, at most once per run and only when a needed variable is in it. No keystore is read on CI.

  A wrong password, a keystore that was changed, one of another version than `hardhat-v3-keystore-1`, a symbolic link to no keystore, a home folder that is not an absolute path, and a password needed without a terminal are reported in `UnresolvableAccountsError`, never with the password or the secret. After a wrong password the message says to run again. `--skip-prompts` still asks for that password, as `hardhat deploy --skip-prompts` does.

  `PromptExecutor` gains an optional `promptSecret`, which asks for a text without showing it. `@rocketh/node` now depends on `@noble/ciphers`, loaded only to decrypt a keystore's secret.

### Patch Changes

- ec847f6: A named account given by index that cannot be resolved, because the node holds no keys, is now reported with `localAccounts` as the fix: declare the environment's accounts in `rocketh/config.ts`, with the secret as a configuration variable. The message says where the run looks the variable up. Under Hardhat, the accounts of the Hardhat network are still named as the other way.

  The documentation and the `rocketh-deploy` skill present `localAccounts` as the way to configure the accounts of a live network, and keep `privateKey:` strings and signer protocols for one account with a signer of its own.

- 39da12b: `rocketh keystore set <name>` stores a mnemonic or a key in Hardhat's keystore, encrypted, with no Hardhat in the project: a Foundry project can now keep the secrets of its `localAccounts` there and name them with `configVariable('<name>')`. `list`, `delete <name>` and `path` come with it, and `--dev` for the development keystore. They behave as `npx hardhat keystore` does, on the same files and in the same format, so each tool reads what the other stored.

  A password or a secret is typed at a prompt that shows nothing, and refused as an argument. One that is pasted with more than one line, a control character, a terminal escape sequence or an emoji is refused too, rather than stored as something else, and so is such a password when a deploy run asks for it. The keystore is shared by all of a user's projects, so nothing is written when the password is wrong, when the file was changed or is of another version, or when another command changed it meanwhile, and the file is replaced in one step. When it is a symbolic link, the file it points to is the one replaced and the link stays; a link that points nowhere is refused. So is an empty or relative `HOME` or a relative `XDG_CONFIG_HOME`, which would put the keystore in the project. A name that already exists needs `--force`.

  `rocketh -e keystore` still deploys to an environment of that name. The message for a configuration variable that was not found now names the command.

- 19c6e5b: The errors "Could not reach the node at ..." and "The node at ... answered ..." no longer print the whole RPC url, whose path or query string often holds an API key: they show its scheme and host only, in the message and in the cause. The same goes for an on-chain verified export given no way to connect.
- Updated dependencies [7b5aab4]
- Updated dependencies [da56dc9]
- Updated dependencies [b2e1e96]
- Updated dependencies [f4b0fd4]
- Updated dependencies [cca70fd]
- Updated dependencies [1c68659]
  - @rocketh/core@0.31.0

## 0.29.2

### Patch Changes

- fa27ca7: The `rocketh`, `rocketh-verify` and `rocketh-forge` CLIs load their `.env` files with ldenv 0.10 (was 0.6), so a `.env` can name more files in `LDENV_EXTRA_FILES` (a dev stack's ports file, say) and a `${PORT_X}` reference from one of them expands to its value instead of an empty string. An env file written for ldenv 0.6 can read differently: `ENV_ROOT_FOLDER` is replaced by `LDENV_OVERRIDE_FOLDER` or `LDENV_BASE_FOLDER`, `.root.env` and `MODE_ENV` are no longer read, `ENV_EXTRA_FILES` in a file is refused, `${X}` resolves to X's final value whichever file sets it, a reference cycle is an error, and a value from the process environment is no longer expanded. An env file ldenv refuses stops the CLI with `<cli>: <reason>`, the reason naming the file, exit 1. The process env still wins over every file. `rocketh` no longer depends on ldenv (it imported nothing from it).

## 0.29.1

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/core@0.30.0

## 0.29.0

### Minor Changes

- 1701c57: **Breaking: a fork run asked to save is now an error** (ADR 0023). A combination that was accepted before now fails, before any script runs: `saveDeployments: true` with a fork input (`environment: {fork: ...}`), `rocketh -e <network> --is-fork --save-deployments` (message on stderr, exit code 1), and `hardhat deploy --save-deployments true` with `HARDHAT_FORK` (which the task used to ignore without a word; it now fails before compiling). Saving there wrote the rehearsal into the live network's own deployment records. To keep the deployments of a long-lived fork, declare it as an environment of its own (the forked chain's id, the fork node's endpoint) and deploy to it without declaring a fork. A fork run without the option still does not save, and an explicit `saveDeployments: false` is unchanged. `rocketh` exports the check as `refuseSavingAForkRun`, so an entry point can refuse at its own boundary with the same message.
- 5aa33af: **Breaking: a local dev chain no longer asks for confirmation** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/a-saving-fork-run-is-an-error.md`). A run against a node reporting 31337, 1337 or an id of the local dev range (ADR 0020) that `chains` does not describe now asks neither the confirmation before the run (environment, chain, gas prices) nor the one before `--reset`. Every other chain asks both, as before, and a fork run is unchanged. A new per-chain setting, `confirm: boolean | {run?: boolean, reset?: boolean}` on `ChainUserConfig` (so also in an environment's `overrides`), overrides either default: `confirm: true` on `chains[31337]` restores both questions on a dev node (a fresh id of the range during a dev run included), `confirm: {reset: true}` only the one before `--reset`, and `confirm: false` on a live chain asks nothing there. `--skip-prompts` still asks nothing and still forces `--on-unknown-signer throw`; `confirm` never changes the unknown-signer policy. `ResolvedExecutionParams.askBeforeProceeding` is replaced by `askBeforeRun` and `askBeforeReset` (`ExecutionParams.askBeforeProceeding` keeps its meaning).
- 04fb735: **Breaking: a fork run no longer asks for confirmation by default** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/per-chain-confirm-and-dev-chain-default.md`). A fork run (`rocketh --is-fork`, `HARDHAT_FORK`, or `environment: {fork}`) whose node confirms it is a fork asks neither the question before the run nor the one before `--reset`, whatever chain id the node reports. The node is asked at the confirmation gate: `anvil_nodeInfo` (anvil's `forkConfig.forkUrl`) or `hardhat_metadata` (a Hardhat node's or Hardhat's in-process engine's `forkedNetwork`); an error or a missing method counts as not confirmed. A node that confirms neither is not trusted as a fork: the run prints a line saying the run was given as a fork and the node did not confirm one, and asks both questions, whatever `whenForked.confirm` says. On a verified fork, `environments.<name>.whenForked.confirm` sets the questions (`true` restores both, an object sets each); it is the only `confirm` a fork run reads, so `chains[<forked id>].confirm` and `overrides.confirm`, which describe the live chain, do not apply. `ResolvedExecutionParams.askBeforeRun` / `askBeforeReset` are now a `ConfirmationDecision` (`boolean | 'unless-verified-fork'`). `hardhat deploy` no longer forces `--skip-prompts` on a `HARDHAT_FORK` run (it still does on a plain in-memory network), so it also no longer forces `--on-unknown-signer throw` there: the policy resolves as for any run, and a rehearsal pauses for a Safe when a terminal is attached. Pass `--skip-prompts` to get the previous behaviour; it still asks nothing and forces `throw`.

### Patch Changes

- Updated dependencies [76c7b51]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [04fb735]
  - @rocketh/core@0.29.0

## 0.28.0

### Minor Changes

- 7bd5a02: A transaction that is mined but reverts (status 0, as on anvil or a live network) now reports its revert reason: rocketh replays it with `eth_call` at the receipt's block and decodes the revert data (a custom error with its arguments, `Error(string)`, or `Panic(uint256)` with its meaning) into the `UnsuccessfulTransactionError` message and its new `revertReason` field. When the replay cannot tell, the message says so in one line. A transaction that succeeds makes no extra request, and the replay is abandoned after 5 seconds, so a node that hangs on it cannot delay the error. `@rocketh/core` exports the `decodeRevertData` and `extractRevertData` helpers it uses, and `broadcastExecution` accepts an optional `abi`, the ABI to decode such a revert with: its errors are tried first, then those of the deployment records at the called address, then `Error(string)` and `Panic(uint256)`. `@rocketh/read-execute`'s `execute` passes the contract's ABI, so a call to a contract the environment has no record of reports its custom error too.

### Patch Changes

- 9600d49: A named account whose signer string has no value (`privateKey:undefined`, `privateKey:null` or `privateKey:`, what `` `privateKey:${process.env.DEPLOYER_PRIVATE_KEY}` `` becomes when the variable is not set) now fails through `UnresolvableAccountsError` with the new reason `empty-signer-value`, naming the account and the environment and pointing at the unset variable, instead of a stack trace from inside the `privateKey` protocol. The protocol is still called first, so a signer protocol of your own that accepts an empty value (`ledger:` for a default path, say) keeps working: the new reason is reported only when the protocol throws. Any other error a signer protocol throws while resolving an account is reported the same way with the new reason `signer-protocol-failed` and the protocol's message (the value is never shown), collected with the other accounts that cannot be resolved.
- Updated dependencies [7bd5a02]
  - @rocketh/core@0.28.0

## 0.27.0

### Minor Changes

- f06c255: A dev reset moves the old records aside instead of deleting them (ADR 0020). When a chain's genesis changed (with `deleteDeploymentsIfDifferentGenesisHash` on), and now also when a dev run finds records made on another dev chain id (a dev node restarted with a fresh id), the records are moved to `deployments/<environment>/.previous/` (replaced on every reset) with a console notice naming the old and new ids or genesis hashes. The genesis reset used to delete them silently. A chain id change resets only when the run is a dev run, the recorded id is 31337, 1337 or an undescribed id in the local dev range, and `deleteDeploymentsIfDifferentGenesisHash` is on; every other mismatch still throws, now with a hint naming that rule.

  `DeploymentStore` gains an optional `archive(deploymentsFolder, environmentName, archiveName)` method, implemented by the `@rocketh/node` filesystem store, the `@rocketh/web` VFS store and `@rocketh/test-utils`' `createMapDeploymentStore`. A store without it falls back to deleting, and the notice says nothing was kept. `rocketh` exports `isDevNodeChainId` and `PREVIOUS_RECORDS_FOLDER`.

- 8e8c7e4: A provider-less dev run asks its node which chain it is (ADR 0021). A run with no provider (the `rocketh` CLI) of an environment declaring 31337 or 1337 now asks its node for `eth_chainId` at the endpoint it then connects to (`environments[<name>].overrides.rpcUrl`, else `chains[<declared>].rpcUrl`, else that chain's default url), so a dev node started with a fresh chain id is signed for with its own id, and a node answering another id is never followed by a connection to that id's configured endpoint. When the node cannot be reached the run stops with a message naming the endpoint, instead of signing for the declared id. `rocketh` exports `resolveDevRunEndpoint`. A provider-less run declaring any other id is unchanged.
- 0c45f26: A dev run follows its node's chain id (ADR 0020). An environment declaring 31337 or 1337 whose node reports the other dev id, or an id in the local dev range (a dev node started with `DEV_CHAIN_ID=fresh`), now adopts the node's id without a warning and keeps the dev configuration: `chains[31337]` for an in-range id, else the declared id's entry, with `info.id` set to the node's id, whatever the runtime prefilled in `chains`. That includes the reset default: `deleteDeploymentsIfDifferentGenesisHash` is on for a dev run against an in-range id, as for 31337. An in-range id described in `chains` is a real network, and every other combination behaves as before. `rocketh` exports the predicate `isDevRun(config, declaredChainId, nodeChainId)` and `devRunConfigurationChainId`.

  `createTestEnvironment` gains `describedChainId`, the id under which it injects its default `chains` entry (defaults to `chainId`), to model a node reporting an id the config does not describe.

- 1d90278: A local dev chain id that may change on each start (ADR 0020). `rocketh` exports the convention range (`31337` followed by the seconds since 2026-01-01 UTC: `LOCAL_DEV_CHAIN_ID_RANGE_START`, `LOCAL_DEV_CHAIN_ID_RANGE_END`, `LOCAL_DEV_CHAIN_ID_EPOCH_MS`), the declared set `DECLARED_LOCAL_DEV_CHAIN_IDS` (31337, 1337), `isLocalDevChainId(id)`, `isInLocalDevChainIdRange(id)` and a pure `freshLocalDevChainId(nowMs)`, none of which reads the environment. `@rocketh/node` exports `localDevChainId()`, which reads `DEV_CHAIN_ID` (unset or empty for 31337, `31337`, `1337`, an id in the range, or `fresh`; anything else is refused unless forced with `{allowAnyId: true}`), with `LocalDevChainIdError` and `DEV_CHAIN_ID_ENV_VAR`, and installs a `rocketh-dev-chain-id` bin that prints it (`anvil --chain-id $(rocketh-dev-chain-id)`). `hardhat-deploy/helpers` re-exports `localDevChainId()`.

  Behaviour change in hardhat-deploy: the `localhost` network added by `addNetworksFromKnownList` no longer sets `chainId: 31337`, so Hardhat no longer refuses a dev node reporting another id. Every other known chain keeps its `chainId`.

### Patch Changes

- Updated dependencies [f06c255]
  - @rocketh/core@0.27.0

## 0.26.4

### Patch Changes

- cec7707: A deploy script that returns `true` without an `id` now gets an error that names the script, says what `return true` asks for, and shows where the `id` goes (`deployScript`'s options), instead of `<script> return true to not be executed again, but does not provide an id`.

## 0.26.3

### Patch Changes

- 93c9c15: README: link the new "Working with an AI agent" documentation page, which lists the rocketh skills for coding agents and how to install them.

## 0.26.2

### Patch Changes

- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- Updated dependencies [ff0181d]
- Updated dependencies [b575172]
  - @rocketh/core@0.26.1

## 0.26.1

### Patch Changes

- 2fbb55b: README corrections from a documentation audit against the code: `rocketh-doc --except-suffix` takes one comma-separated value; the Etherscan verifier uses Etherscan's V2 API for every chain, and Blockscout has default endpoints for common chains; `viem` is a property in a deploy script, not a function; `@rocketh/web`'s `setupEnvironment` takes a `deploymentStore` option, `loadDeploymentsFromIndexedDB` is deprecated and IndexedDB storage is not a stub; `@rocketh/proxy` forces `strictBytecodeMatch: false` on the proxy contract only; the unknown-signer policy precedence includes the top-level config; the playground's `docs:build` script and button label; and two dead links in the hardhat-deploy README. The root README, published as `rocketh`'s npm README, now lists `@rocketh/viem` and `@rocketh/playground` and requires Node.js 22 or later.

## 0.26.0

### Minor Changes

- 6e2762e: Named accounts that cannot be resolved are now reported in one actionable error, `UnresolvableAccountsError` (exported by `rocketh` with `formatUnresolvableAccountsMessage` and `redactEndpoint`). It names the environment, the chain id and the endpoint it asked (with any path, query string or credentials redacted), lists every account that cannot be resolved with its reason, and gives the fix for the way the run was started. The `rocketh` CLI prints it and exits with code 1, without a stack trace. hardhat-deploy reports it as a plugin error, with the hardhat-side fix: configure `accounts` for that hardhat network, for example through `MNEMONIC_<network>` with its network helpers.
- 832b78c: Unknown-signer ergonomics for a Safe-owned call executed through the Safe app.

  - The called function's ABI is printed with an unsignable contract call, as one JSON line (`abi: [...]`) next to `contract:`, ready to paste into a Safe's Transaction Builder when it cannot fetch the target's ABI. `execute` takes it from the deployment it was given (for an overloaded function, the overload actually encoded) and passes it on the new optional `UnknownSignerContractCall.abi`. The thrown `UnknownSignerError`, the interactive pause and `catchUnknownSigner`'s printed block show it; `catchUnknownSigner`'s returned value is unchanged (v1's four keys) and captured transactions do not carry it.
  - The deployment named in the unknown-signer message is found without merging ABIs, so a proxy address (whose main and `_Proxy` records share functions such as `owner()`) no longer logs a "could not resolve a deployment name ... ABI conflict" warning. When several records share the address (`X` and `X_Proxy`, `X_DiamondProxy` or `X_Router`), the base name `X` is shown, deterministically whatever order the records were loaded in.
  - A pasted transaction sent to the account rocketh could not sign for is no longer accepted on that basis alone. A Safe `execTransaction` is decoded: one whose inner call is exactly the request (same `to`, `value`, `data`, operation CALL) is accepted as "the Safe executed exactly this call"; one that executed something else goes to the confirmation prompt, which says what the Safe executed instead. A transaction to the account that carries the requested calldata verbatim is still accepted (for a Safe, only inside a MultiSend DELEGATECALL or a call to the target itself; a Safe call to another contract that merely carries it, such as a timelock `schedule`, goes to confirmation); one that shows nothing of what it executed is now confirmed by the user rather than accepted silently.

### Patch Changes

- Updated dependencies [832b78c]
  - @rocketh/core@0.26.0

## 0.25.1

### Patch Changes

- 2f05095: Fork-rehearsal refinements to 0.25.0.

  - `fundImpersonatedAccounts` lends exactly the most a transaction can cost in gas (its gas limit times its max fee per gas, which rocketh now fills for such a transaction) instead of a flat 1000 ETH. Value is no longer lent, so a Safe sending ETH it does not have fails on the fork as it would for real.
  - Whether an account the node lists in `eth_accounts` is impersonated is now decided by how the config DECLARES it, not by whether it has code (an EOA can carry code too, EIP-7702): with auto-impersonation on, an account declared by address is impersonated and classified `impersonated`, one declared by index stays `node`. If impersonating it fails, it stays `node`. No `eth_getCode` is asked anymore. A node dev account written out by address is therefore treated as impersonated during such a run (including by `fundImpersonatedAccounts`); declare it by index to keep it `node`.

- Updated dependencies [2f05095]
  - @rocketh/core@0.25.1

## 0.25.0

### Minor Changes

- 626ff54: Two fixes for rehearsing a Safe-owned step on a fork.

  - `fundImpersonatedAccounts` (chain config, `overrides`, `whenForked`, or per run): lends an impersonated account the ETH for each of its transactions and, once mined, sets its balance to what it would be had it paid no gas. Impersonation makes a Safe the payer of its own calls, which it never is for real, and a Safe usually holds no ETH. Off by default; accounts rocketh did not impersonate are never touched.
  - A named account the node lists in `eth_accounts` but which has contract code is no longer classified `node` when auto-impersonation is on: it is impersonated and classified `impersonated`. anvil lists an address it has impersonated as its own, so on a node reused across rehearsals the Safe's transactions used to be captured as `node`, and a batch consumer filtering on `impersonated` silently got none.

### Patch Changes

- Updated dependencies [626ff54]
  - @rocketh/core@0.25.0

## 0.24.1

### Patch Changes

- 1ff99bf: Require `@eip-1193/jsonrpc-provider@^0.6.0`, which returns a `null` JSON-RPC result instead of throwing 'No Result'. Auto-impersonation on a run without a provider (`rocketh -e <network> --is-fork` against anvil, which answers `hardhat_impersonateAccount` with `null`) always looked refused before, so a Safe-owned step in a fork rehearsal stayed unsignable.

## 0.24.0

### Minor Changes

- 77d4f02: Require `eip-1193@^0.7.1`, a breaking release of the EIP-1193 types, and move to the renamed helpers `@eip-1193/jsonrpc-provider@^0.5.0` (was `eip-1193-jsonrpc-provider`) and `@eip-1193/signer@^0.4.0` (was `eip-1193-signer`).

  Provider types: every slot that takes a provider (`ExecutionParams.provider`, a chain config's `provider`, a `remote` signer, `BaseProvider`) and `env.network.provider` are now `EIP1193CoreProvider` instead of `EIP1193ProviderWithoutEvents`. Since eip-1193 0.7.0 the latter means the browser-wallet surface, so it rejected a provider typed as `EIP1193NodeProvider` or `EIP1193HttpNodeProvider` although rocketh never calls a wallet-only method. `EIP1193CoreProvider` is the set every provider serves, so a wallet, a node and an HTTP node provider are all accepted. In exchange, `env.network.provider` no longer advertises `wallet_*` methods or `eth_subscribe`: rocketh may be running against a node or over plain HTTP, where neither exists.

  What can break in your own code: the provider types rocketh exposes (such as `env.network.provider`) come from `eip-1193`, and 0.7.0 removed the `request()` catch-all overload. A call to a method that is not in the provider's method table, such as `evm_mine` or `hardhat_impersonateAccount`, used to compile silently and is now a type error; type the call against an extended table (`RequestRPC<CoreMethods & {evm_mine: {params: []; result: string}}>`), or for a genuinely dynamic call cast with `provider as unknown as EIP1193GenericRequestProvider`. `EIP1193FeeHistory.reward` is now optional and `gasUsedRatio` is `number[]`.

  Fixed: the gas-price estimate no longer crashes when `eth_feeHistory` omits `reward`, which a node does for an empty `rewardPercentiles` list. It now returns no estimates for no percentiles, and names the missing field otherwise.

- 73cb641: A proxied deployment's `<name>` record carries `implementation` again: the address of the implementation the record describes, as established by the run that wrote it (deployed with, upgraded to, or read from the EIP-1967 slot), never a live reading of the chain. An upgrade deferred to an unsignable owner leaves it on the old implementation. A record written before this change gains the field on the next run that reaches the proxy, without moving `numDeployments`, through the new `keepNumDeployments` option of `env.save`.
- 5cc0bbd: Run-wide fee defaults: `--gas-price`, `--max-fee-per-gas` and `--max-priority-fee-per-gas` (in wei) on the `rocketh` CLI (which also accepts hardhat-deploy v1's `--gasprice`, `--maxfee`, `--priorityfee`) and on `hardhat deploy`, or `gasPrice` / `maxFeePerGas` / `maxPriorityFeePerGas` on `ExecutionParams`. They apply to every transaction whose call states no fee option of its own (deploy, execute, tx, and the deterministic-factory bootstrap); a run-level `gasPrice` sends legacy transactions on any chain, the EIP-1559 values send EIP-1559 even on a chain declared legacy. A run-level `gasPrice` together with an EIP-1559 value, or a value that is not a non-negative integer, is refused at startup. A run that sets none sends exactly what it sent before.

### Patch Changes

- Updated dependencies [77d4f02]
- Updated dependencies [73cb641]
- Updated dependencies [5cc0bbd]
  - @rocketh/core@0.24.0

## 0.23.1

### Patch Changes

- bc713e8: An environment that declares a local development chain (31337 or 1337) no longer refuses to start when its node reports a different chain id: it warns and continues with the node's id, as before 0.23.0. This restores the common workflow of using `anvil --fork-url <network>` as `localhost` with the project template's `localhost: {chain: 31337}`, which 0.23.0 broke (anvil keeps the forked network's id). The node is on your own machine, so the refusal protected nothing there. Every other environment still refuses a mismatch off a fork, and that error now lists its fixes more clearly.

## 0.23.0

### Minor Changes

- daa5edc: A run that is not a fork now refuses to start when the node reports a different chain id from the one its environment declares (`environments.<name>.chain`), instead of printing a warning and then signing every transaction for the node's chain. The warning let a node that lies about its chain, such as a wrong or hostile RPC for a testnet environment answering `1`, collect transactions signed for mainnet on keys that are commonly shared across networks. Fork runs are unchanged: there the two ids legitimately differ. If you run a local node that simulates another network, run it as a fork (`--is-fork` on the rocketh CLI, `environment: {fork: '<name>'}` programmatically, `HARDHAT_FORK` with hardhat-deploy); the error message says so.

### Patch Changes

- f001ace: Errors raised while resolving named accounts no longer print private keys. `cannot get account for <name>` used to dump the whole account definition, which for a per-network map included the keys configured for every other network; an unprefixed key mistaken for an account reference was quoted verbatim; and `@rocketh/signer` echoed the full value when a key lacked its `0x`. GitHub masks only an exact secret string, so a key printed inside a larger value reached CI logs unmasked. Definitions are now described with anything key-shaped replaced by `<redacted>`, keeping the account name, network keys and protocol name. A bare private key with no `privateKey` signer protocol registered now gets its own message naming the fix.

## 0.22.1

### Patch Changes

- 5605359: Require `eip-1193-jsonrpc-provider@^0.4.4`, the first release that declares a licence (MIT). The code is byte-identical to 0.4.3; the bump only makes licence scanners stop reporting it as Unknown.
- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [e06dd5d]
  - @rocketh/core@0.23.1

## 0.22.0

### Minor Changes

- 66fc44f: Support chains that reject EIP-1559 transactions. A chain declared with `transactionType: 'legacy'` (default `'eip1559'`) gets legacy (type 0) transactions from `deploy`, `execute` and `tx`, deterministic-deployment bootstrapping included, and any call can pass `gasPrice` or `type: 'legacy'` to send a legacy transaction. `gasPrice` combined with `maxFeePerGas` / `maxPriorityFeePerGas` is refused with a message naming both. Chains left at the default send exactly what they sent before.

### Patch Changes

- Updated dependencies [66fc44f]
  - @rocketh/core@0.23.0

## 0.21.1

### Patch Changes

- a20cad9: A named account configured as the name of another account that is not in `accounts` (a typo such as `owner: 'nosuchname'`) is now refused with a message naming both, instead of crashing environment construction with a raw `TypeError`. A reference cycle (`a: 'b', b: 'a'`, or `a: 'a'`) is refused with the cycle spelled out, instead of recursing forever.
- f1301be: A per-network named-account entry of `null` now means the account is absent on that network, as in hardhat-deploy v1, instead of crashing environment construction with a raw `TypeError`. `AccountType` admits `null` as a per-network value; such a name has no entry in `namedAccounts`, `namedSigners`, `addressSigners` or `addressSignability`, and `ResolvedNamedAccounts` / `ResolvedNamedSigners` type it as possibly `undefined`. A name with no entry for the network and no `default` still fails with the readable `cannot get account for ...` message.
- Updated dependencies [f1301be]
  - @rocketh/core@0.22.0

## 0.21.0

### Minor Changes

- 4a0525e: A run now remembers what it sent: `env.capturedTransactions` holds every transaction the run broadcast, in order, each carrying the intent (or the raw payload it relayed) and the sender's signability.
- 2e06f01: A transaction hash pasted at the interactive unknown-signer prompt that this node has never heard of no longer ends the run: the question is asked again with that hash offered back as the starting value, so a truncated paste, a dropped character or an RPC that had not caught up costs an edit rather than a re-run. Pressing enter on the offered value looks for the same hash again. The re-asking is bounded and shares ONE budget of three questions per pause with the existing malformed-paste re-ask, so alternating the two cannot loop; when it runs out the transaction defers exactly as `cannot sign` does, saving nothing. `PromptExecutor.promptText` requests gain an optional `initial` (the new `TextPromptRequest` type), honoured by `@rocketh/node` through the prompt library's own initial-value support, recorded by the `@rocketh/test-utils` double, and safely ignorable elsewhere; `@rocketh/web` still supplies no text ability.

### Patch Changes

- 3716c63: An unknown-signer deferral that HALTS the run now says the same transaction will be surfaced again on the next run, attributing it to the abort happening before the script's completion could be recorded (so even an `id` plus `return true` script re-runs), and points at the interactive path as the way out. A `catchUnknownSigner` action stays quiet, since its script does not stop. The interactive prompt now states that a hash from a transaction executed after an earlier run is accepted.
- 589d910: A fork run now REFUSES to reset instead of deleting the simulated network's deployment records. A fork run is the forked network for RECORDS (ADR 0014), so its deployment folder is keyed by the simulated network's name, while "a fork does not save" guarantees the run writes nothing back. `rocketh -e mainnet --is-fork --reset` therefore deleted `deployments/mainnet/` (records, `.chain` and `.migrations.json`) and then rehearsed against nothing, which no user can have wanted, so the combination is refused rather than warned about. The error names the network whose records were at stake and is raised while the environment is built, before the executor asks the user to confirm the deletion. Every route into fork mode is covered (`--is-fork`, `HARDHAT_FORK`, a configured fork input), and a reset on a run that is not a fork is unchanged.
- Updated dependencies [4a0525e]
- Updated dependencies [2e06f01]
  - @rocketh/core@0.21.0

## 0.20.0

### Minor Changes

- f6f3049: A fork run no longer saves by default, so it cannot write into the deployment records of the network it simulates. A fork's environment NAME is the forked network's, because that is the folder it READS and reading those records is the point of forking, but the same name made saving default ON, so a rehearsal of mainnet wrote into `deployments/mainnet`. The rule now lives in core (`resolveExecutionParams`) rather than in each caller: hardhat-deploy paired its fork input with `saveDeployments: false` itself, so any second caller that forgot that argument corrupted production records silently, and that pairing has been removed now that core owns it. The term sits above BOTH default branches, including the no-provider short-circuit that answers before the environment name is looked at, since a fork driven without a provider is exactly the case a `--is-fork` flag will produce. An explicit `saveDeployments: true` still saves on a fork, because the explicit value is read before any default and "I know what I am doing, write it" has to stay expressible; there is deliberately no fork-saves-elsewhere destination. Non-fork runs are untouched, `memory`/`hardhat`/`default` and the no-provider case included, and the READ path is untouched: a fork still loads the forked network's folder and still skips the chain-identity check to do it.
- 359711a: `ExecutionParams.network` is removed. It was an alias for `environment`, readable only because `getEnvironmentName` reached for it through a cast (`(executionParams as any).network`): it appeared in no type, so only a JavaScript caller (or one casting) could have been passing it. It was not entirely undocumented, and that is the migration note that matters: `@rocketh/node`'s own README used it in its "then in a test" snippet, which is corrected in this same release. Passing it now throws an error naming `environment`, rather than being ignored: ignoring it would turn `{network: 'mainnet'}` into the default in-memory run, so a caller who meant mainnet would get a run that deploys nowhere and reports nothing wrong. A caller still passing `network` should rename it to `environment`, which has always accepted the same value.
- a074103: Auto-impersonation now defaults ON for a fork run, and stays off everywhere else. Impersonation is what makes an account rocketh cannot sign for executable on a node that supports it, so it is the only reason a Safe-owned step runs at all during a fork rehearsal; a fork with it off stopped at the first privileged call, which is the opposite of what someone forking mainnet wants to see. Only the LAST term of the resolution changed: an execution parameter still wins over the chain configuration of the network being SIMULATED, which still wins over the default, so an explicit `autoImpersonate: false` keeps turning it off and the unknown-signer deferral path stays exercisable on a fork exactly as before. A value configured on the forked network's chain entry is now honoured in both directions, including a `false`, which required the chain term to stop defaulting itself to `false` and start distinguishing "nobody configured impersonation" from "configured off". Nothing about the unknown-signer seam moves: `autoImpersonate` remains a node CAPABILITY resolved before the seam and `onUnknownSigner` remains the policy afterwards (`docs/adr/0006-unknown-signer-seam-and-orthogonal-autoimpersonate.md`), and the fork default gives the policy no new value.
- d479e65: A fork now has somewhere to state what makes it different from the network it forks: a `whenForked` sub-key on that network's own environment entry (`environments: {mainnet: {chain: 1, whenForked: {rpcUrl: 'http://127.0.0.1:8546', autoImpersonate: true}}}`). It is the same override bag as the existing `overrides`, layered on top of it and applied ONLY when the run is a fork, so the order is the forked network's `chains[<id>]`, then that environment's `overrides`, then the fork layer, most specific winning. Declaring it does not put a run into fork mode: a run is a fork because of how it was invoked, and on a plain run of the same environment the layer is ignored entirely. The local endpoint a fork dials is no longer read from `chains[31337]`, which is where a user configures their own dev node, so a dev node on a port of the user's choosing can no longer decide where a fork of another network is expected to listen; with nothing declared a fork dials the conventional local endpoint `http://127.0.0.1:8545` (exported as `CONVENTIONAL_LOCAL_RPC_URL`), which is where both anvil and `hardhat node` listen, so the zero-configuration case is unchanged and a fork no longer needs a local chain entry to have an endpoint at all. The type change is additive: `whenForked` is optional, and `environments[<name>].chain` is now optional too, so an entry may exist only to say where a fork listens.
- ef77a3d: `env.network.fork` now says WHICH network the run simulates instead of "the environment argument was not a string". A run given `{fork: 'mainnet'}` reports `{networkName: 'mainnet'}`, with the forked network's `chainId` when it is known (supplied with the fork input, else declared as `environments['mainnet'].chain`) and absent when neither source said, rather than borrowing the connected node's id. A run with no environment, which is the in-memory default, is no longer flagged as a fork. That case is worth calling out because it is the documented test-fixture idiom (`loadAndExecuteDeploymentsFromFiles({provider})`): `env.network.fork` was previously truthy on every such run and is now absent, so a script branching on it changes course; the run now resolves its chain configuration under the id the node reports rather than always under `31337`, which is identical against a hardhat node and different against one reporting anything else; and its deployment folder is no longer exempt from the chainId/genesis identity check. Each of those was the fork exemption applying where nothing was being forked. The field stays absent (falsy) off a fork, so `if (env.network.fork)` reads exactly as before, and a fork still loads the forked network's deployment records by skipping the chain-identity check at load time.
- 334b260: A fork run with no `provider` now asks the node it attaches to which chain it is, instead of throwing `Could not find chainId ...`. Fork-only, since a fork's endpoint is known without a chain id; the node's answer wins over `environments[<name>].chain`, which keeps naming the SIMULATED network; and an unreachable node fails with the endpoint named.
- 93e6ef5: A fork run now takes its deployment semantics and policy from the network it SIMULATES instead of from the local node it is CONNECTED to. Deterministic deployment, the unknown-signer policy, auto-impersonation, the confirmation count, auto-mining and the environment TAGS come from `chains[<forked network's id>]`, so a fork of mainnet is configured like mainnet and a `localhost` chain entry no longer applies its own tags (which deploy scripts branch on) and policy to a mainnet rehearsal. The CONNECTION is unchanged and still resolved from the local chain entry, so a fork run keeps talking to the fork and never to the forked network's public endpoint, and `env.network.chain` still reports the connected chain, so transactions declare the same `chainId` as before. The lookup key is the fork descriptor's chain id when it is known and the id the run computed from the provider otherwise, which needs no configuration at all against a node reporting the forked chain's id (anvil), and lands on the previous behaviour against one reporting a local engine id (hardhat). Environment-level `overrides` still apply on top.

### Patch Changes

- 6a274cb: A fork run now builds transactions declaring the chain id its NODE reports, instead of always declaring the local chain bucket's 31337. `env.network.chain.id`, which `execute`, `tx` and `deploy` hex-encode into a transaction's `chainId` field, is the id the provider answered with, so a fork against anvil (which reports the forked network's id) no longer signs transactions a node believing itself to be chain 1 would reject, while a fork against hardhat (which reports its own 31337) is unchanged. Only the id follows the node: the rest of `env.network.chain`, above all its rpc urls, still describes the local fork node, and the configuration, deployment records and semantics still follow the network being simulated. The chain-identity warning no longer fires on a fork under either provider shape, since a fork is exactly where the declared (simulated) chain and the node's chain legitimately disagree; off a fork a genuine mismatch still warns, and the id the run adopts is the node's whenever a node answered. `@rocketh/core` changes only in documentation: `Environment['network']['chain']` now states on the type itself that it is the CONNECTED chain and that its `id` is the node's, since that is the field user scripts read.
- 54233e9: A fork run no longer inherits `environments[<name>].overrides.rpcUrl`, which on the environment of a real network is that network's own endpoint. Inheriting it pointed a fork run at production while the user believed they were on their fork, silently, with the deployment records and every impersonated step landing against the real chain. On a fork the endpoint now comes from `whenForked.rpcUrl`, else the conventional local endpoint; every other field in the `overrides` bag still crosses, so a fork keeps being configured like the network it simulates, and a NON-fork run of the same environment still dials the endpoint its overrides name. This is the same rule that already kept `chains[<forked id>]` from supplying the connection, applied one layer higher: connection from the local side, everything else from the network being simulated. The hazard was latent rather than live, since the only caller able to fork today always passes a `provider`, which beats any `rpcUrl` in the merge; it would have become reachable on the planned `--is-fork` path.
- Updated dependencies [6a274cb]
- Updated dependencies [d479e65]
- Updated dependencies [ef77a3d]
  - @rocketh/core@0.20.0

## 0.19.20

### Patch Changes

- dd3550e: Explain why an unknown-signer error did not resolve interactively. The documented main path for an account rocketh cannot sign for is that it PAUSES, prints the transaction, and takes back the hash you pasted after executing it out-of-band. The capability ceiling silently turns that into a plain throw wherever no human can be reached, which is exactly CI and `--skip-prompts`, and therefore the first place most people meet the error at all. `UnknownSignerError` now carries a note saying what would have happened with a terminal attached and which of the three conditions applies.

  The note is added only when the run WANTED to ask and could not. An explicit `onUnknownSigner: 'throw'` is silent, which includes every `catchUnknownSigner` action (that wrapper scopes `'throw'`), so the defer workflow keeps the message it always had.

- 28426fe: Rewrite the npm-facing metadata so the packages are discoverable by the terms people actually search, rather than by a name they have to already know.

  Every package carried the same four keywords (`rocketh`, `ethereum`, `deployment`, `test`), which meant the scope was findable only by someone who had already heard of it. Keywords are now per-package and include the terms a search starts from: `hardhat-deploy`, `solidity`, `smart-contracts`, `evm`, `viem`, plus the specifics each package is the answer to (`create2`/`create3`, `uups`/`erc1967`/`erc173`, `eip-2535`, `etherscan`/`sourcify`, `safe`/`multisig`).

  Descriptions defined each package in terms of rocketh itself ("provide deploy function for rocketh"), which is the one thing a first-time reader on npm cannot yet resolve. They now lead with the capability and anchor it to known concepts. Also fixes a typo in `@rocketh/read-execute` ("read abd execute").

  `rocketh`'s `homepage` now points at https://rocketh.dev rather than the monorepo README.

- Updated dependencies [ef2a3f6]
- Updated dependencies [28426fe]
- Updated dependencies [e7ce24b]
  - @rocketh/core@0.19.13

## 0.19.19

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

- Updated dependencies [916507d]
  - @rocketh/core@0.19.12

## 0.19.18

### Patch Changes

- 753705b: Document how to run rocketh against something valuable, in one place, and add a security policy.

  The operational advice that decides whether a deployment tool is safe to point at mainnet was spread across an ADR, a changeset, three sections of the documentation and a rebuttal in a notes file. A reader with an upgrade to perform had no page to read, so `documentation.md` now has a **Production hardening** section that collects it and says which parts are defaults you should check rather than features you must install:

  - keep the signing authority outside the deployment environment, and set `onUnknownSigner: 'throw'` when the run administers something live;
  - `catchUnknownSigner` catches what rocketh CANNOT sign, and is not a "never broadcast" switch;
  - `autoImpersonate` is off by default and belongs to fork testing, so the thing to check is that it is not switched on for a production chain;
  - rehearse on a fork, and read the chain again afterwards, because a successful receipt says a transaction was mined, not that the intended state transition happened;
  - read the diamond cut plan, especially the removals, since a declarative selector diff removes by design;
  - pass `--verify` on the export that ships, and treat the generated file as a build artifact rather than a record;
  - review a deployment-record address change like a code change, and pin the tooling exactly in a repository whose job is to administer live contracts.

  `SECURITY.md` gives vulnerability reports a private channel (a GitHub security advisory) and, more usefully, states the boundary that decides what a vulnerability here even is: rocketh silently doing something other than what the script asked for is one, and a deploy script misusing an admin key it was handed is the deployment environment's design. It also lists the accepted, documented properties that are not worth reporting, so a reader can tell the difference between something already known and something new.

  Also fixed: the deploy-script example under "Deploying Contracts" still imported from `#rocketh`, the subpath-imports alias that setup no longer uses. It reads `../rocketh/deploy.js`, like every other example on the page.

- 7fdb319: Document what the interactive unknown-signer path now checks, that `catchUnknownSigner` is not a "never send" switch, and that `linkedData` is public.

  Three gaps in `documentation.md`, all about the same thing: what a reader can rely on when a privileged transaction is involved.

  **The stated residual risk was out of date.** It said an execution's pasted hash is checked for success "and nothing else", which stopped being true when the evidence check landed. It now describes what is actually weighed (the transaction itself, a Safe execution, a wrapper carrying the calldata, or nothing), that the last case pauses and asks rather than refusing, since governance executed by proposal id looks exactly like a wrong hash, and what remains accepted: no wallet ABI is decoded, so a user who deliberately confirms the wrong transaction is believed. What is gone is the silent case.

  **`catchUnknownSigner` reads like a "never send" switch and is not one.** It catches the case where rocketh CANNOT sign; an account it CAN sign for still broadcasts inside the wrapper, which is what makes a mixed run work. A production run that unexpectedly holds the admin key therefore sends the admin transaction. The docs now say so and show the assertion to write instead, using `env.addressSignability`, which is public API and needed no new feature.

  **`linkedData` is public.** It is stored in the deployment record and copied into every export, so it reaches the frontend bundle and the repository. Fine for a prefix, an admin address or a start block; the wrong place for an API key or an RPC URL with a token in it.

  Also documented: the diamond cut plan (and why a declarative selector diff removes functions by design), `--verify` for exports, and the identifier constraint on the `--tsm` / `--jsm` module formats.

- 400ece3: Weigh whether a pasted transaction is actually the one rocketh asked for, instead of accepting any successful hash.

  When rocketh cannot sign, the interactive path prints the transaction, the user executes it out-of-band and pastes back a hash. For an EXECUTION, the whole of the check was that the hash existed on this network and its receipt reported success. Pasting the hash of an unrelated successful transaction therefore recorded that transaction as the requested proxy upgrade, diamond cut or ownership transfer. A deployment was already held to a stricter standard (`requireDeployedContract` proves code exists at the expected address); an execution had no anchor at all.

  **Equality is not the fix.** A Safe execution is not the transaction rocketh described: it goes to the Safe, carries rocketh's call as an inner payload, and is signed by an owner who is not the `from` at all. A timelock adds another layer. So a mismatch cannot be refused and a match cannot be required.

  The evidence is ranked instead, and the transaction is already in hand (it is fetched before waiting for the receipt), so this costs no extra RPC:

  - **direct**: same `to`, `data` and `value`. It IS the transaction. Values compare numerically, since `0x0`, `0x00` and `0` are the same amount written by different tools.
  - **account**: sent TO the account rocketh needed to act as, which is what every Safe execution looks like from outside. Deliberately outranks `embedded`: it names the executing account rather than merely finding bytes.
  - **embedded**: rocketh's calldata appears verbatim inside the transaction's input, which is what a Safe `execTransaction`, a MultiSend batch or an OpenZeppelin `TimelockController.execute` payload looks like. Wallet-agnostic: no ABI is decoded and no wallet is recognised. Empty calldata is excluded, since `0x` is a substring of everything and a plain ETH transfer would otherwise match every transaction ever mined.
  - **none**: nothing links the two.

  The first three are accepted and the run now says WHICH one matched, because it is about to record a privileged operation as done on the strength of it.

  **`none` asks rather than refuses**, and that is the load-bearing decision. Governance executed by identifier, such as Governor Bravo's `execute(uint256 proposalId)` where the payload was queued in an earlier transaction, carries no trace of the calldata: refusing would break a legitimate workflow. It is also exactly what pasting the wrong hash looks like, and rocketh cannot tell them apart, so it stops and says so. Only an explicit `yes` records it; anything else, including an empty line, a cancelled prompt or a prompt that cannot reach a human, defers the transaction with the same `UnknownSignerError` any other deferral raises, so `catchUnknownSigner` handles it identically and nothing is saved.

  This narrows, but does not remove, the residual risk documented in "Handling unknown signers": a user who deliberately confirms the wrong transaction is still believed. What it removes is the silent case.

  Two test mocks returned an `eth_getTransactionByHash` result with no `to`, `input` or `value`, which no node does; they now return the Safe-execution shape they were always meant to model.

- ad03283: Fail with the name of the deployment record that could not be read, instead of a bare `SyntaxError`.

  Every deployment record was parsed with no error handling, so a truncated or hand-edited JSON file surfaced as:

  ```
  SyntaxError: Expected property name or '}' in JSON at position 2
  ```

  That answers neither of the two questions the reader has, which file and which environment, and it reached users through every path that loads deployments: the `rocketh` CLI, hardhat-deploy, `rocketh-export` and `rocketh-doc`.

  It now names the record, the environment and the folder, keeps the original parse error as `cause`, and says why it stops rather than skipping the file: a deployment rocketh cannot see is one it would **deploy again**, at a new address, silently replacing what the unreadable record described.

  `.migrations.json` keeps its existing non-fatal handling, deliberately, and the asymmetry is now pinned by a test. What is lost there is the record of which scripts have run, and those are idempotent by design, so the run continues; the message just has to say so, or a reader watches every script re-run with no explanation. `failed to parse .migrations.json` named neither the environment nor the consequence, and now does both.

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

- Updated dependencies [8547e39]
  - @rocketh/core@0.19.11

## 0.19.17

### Patch Changes

- 5266a61: Report a chain with no public info as a warning, not an error.

  `getChainConfigFromUserConfig` wrote `chain with id <id> has no public info` to `console.error`, then immediately substituted placeholder chain metadata and carried on. The condition is handled and expected (`info` is optional in `ChainUserConfig`), so anything classifying rocketh's output by severity saw a failure during a completely healthy run: the docs playground, which captures the console, painted a red error line through the middle of a successful deploy.

  It is now `console.warn`, and the message says what it fell back to. A double space in the text (`chain with id 31337  has no public info`, from an empty conditional clause between two spaces) is fixed at the same time.

  `console.warn` and `console.error` both go to stderr in Node, and the substring `has no public info` is unchanged, so redirects and greps keep matching. Tooling that classifies rocketh's stderr BY SEVERITY will see this line move from error to warn, which is the point of the change. The notice deliberately stays on `console` rather than moving to the `named-logs` logger used elsewhere in the package, because `named-logs` returns a no-op unless a factory has been hooked first and only the `@rocketh/node` CLI does that; see `docs/adr/0009-user-facing-notices-stay-on-console.md`.

## 0.19.16

### Patch Changes

- 6c7aee3: Prepare transactions that rocketh signs itself, and stop assuming every provider implements `eth_accounts`.

  **Locally-signed transactions are now prepared before signing.** A `signerOnly` account (what the `privateKey` protocol and hardware/HSM protocols return) signs without the node, so nothing was filling `nonce`, `gas` or the fees: they were signed as zero and any correct node refused the result with `intrinsic gas too low: have 0`. `broadcastTransaction` now fills them (`eth_getTransactionCount` at `pending`, `eth_feeHistory`/`eth_gasPrice` via the estimator the executor already uses, then `eth_estimateGas`) before handing the transaction to the signer.

  The two 1559 fields are resolved together rather than independently, because `maxPriorityFeePerGas > maxFeePerGas` is an invalid pair that nodes reject, and filling either one in isolation can produce it. The filled cap also carries headroom (the base-fee component is doubled, as viem multiplies it by 1.2): a cap of exactly "next block's base fee plus a tip" strands the transaction the moment it misses that block and the base fee steps up.

  `UnsuccessfulTransactionError` is exported from `rocketh`, so a caller can discriminate on the type rather than on message text. It carries the `hash` and the `receipt`.

  The `remote` and `wallet` variants are deliberately left untouched, which is the line viem draws in `sendTransaction`: a `json-rpc` account is passed to `eth_sendTransaction` as-is because the node or wallet is authoritative and is defined to fill what the caller omitted, while a `local` account goes through `prepareTransactionRequest` first. Preparing the json-rpc side would be worse than redundant: handing a wallet our own gas limit takes the estimate out of the user's hands, and an estimate taken at another block can be wrong by the time they confirm. This is done with plain EIP-1193 calls rather than by importing viem, because `rocketh` depends only on `eip-1193` (ADR-0002); viem stays in the optional `@rocketh/viem` extension.

  **An index-based account that the node cannot supply now says so usefully.** A provider that answers `eth_accounts` with `[]` (most public RPC endpoints hold no keys) is, to the user, the same situation as one that rejects the call, and now gets the same actionable message naming the account and suggesting `privateKey:0x...`, instead of the generic "cannot get account".

  **`eth_accounts` is no longer required.** It was called unconditionally when building the environment, before knowing whether any named account was index-based, so execution-only nodes and public RPC endpoints that reject the method were unusable even for configs that name accounts by address or signer protocol. The failure is now remembered and re-raised, with its cause attached, only if an index-based account (`{default: 0}`) actually has to be resolved.

  **A reverted transaction is no longer recorded as a success.** `waitForTransaction` is the single choke point every normal-path receipt passes through, and until now only the pasted-transaction path looked at `receipt.status` at all. A deployment whose transaction reverted (out of gas, a throwing constructor, a failed require) was recorded with its address, so a proxy could be saved over an implementation that was never created and the failure surfaced much later as a call returning `0x`. Such a receipt now raises, and nothing is saved.

  This is a behaviour break rather than a fix to something broken in all cases, hence `minor`. Two consequences worth knowing:

  - A receipt with NO `status` field is also refused, since rocketh will not record what it cannot prove. Pre-Byzantium chains and some node mocks omit it. The message distinguishes this case from an actual revert, so nobody is sent looking for a bug that is not there.
  - Transaction RECOVERY treats a resolved-but-unsuccessful transaction as dealt with: the pending entry is dropped and the shortened list persisted, then the failure is reported. Leaving it would make every later run replay the same reverted hash and fail identically, with no exit but hand-editing `.pending_transactions.json`. A recovery that fails for any OTHER reason still keeps its entry, because that transaction may yet resolve.

  **`displayTransaction` no longer crashes on a `null` fee field.** It branched on `'maxFeePerGas' in transaction`; nodes differ on whether an inapplicable field is omitted or sent as `null`, and on the latter a legacy transaction took the 1559 branch and died on `BigInt(null)`, so a cosmetic log line could take down a deploy run.

  `@rocketh/test-utils`' harness provider gained an `eth_feeHistory` default (one reward entry per requested percentile, as the spec requires), which locally-signed broadcasts now reach.

## 0.19.15

### Patch Changes

- d41ff21: Add exhaustive `default:` branch to the signer-routing switch in `broadcastTransaction` so a future fourth `Signer` variant fails to compile at the call site, and cast / JS-caller / user-supplied-`signerProtocols` paths that violate their own type contract throw a clear error naming the unexpected `signer.type` instead of silently returning `undefined` and failing confusingly downstream in `savePendingExecution`.

## 0.19.14

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/core@0.19.10

## 0.19.13

### Patch Changes

- 6ea32f1: Docs/comments only: correct a documented invariant that `withUnknownSignerPolicy` falsified. `unknownSignerPolicy.ts` (and ADR 0006) claimed the `Promise.all` frame leak could only make a concurrent action throw where it would have prompted, "never the other way round, since a frame only ever forces `throw`" — true only while `catchUnknownSigner` was the sole thing pushing a frame. A per-call override can push `'ask'` or `'auto'`, so the leak now runs in both directions; the capability ceiling still applies to a leaked frame. `documentation.md` also gains the missing nesting caveat on `catchUnknownSigner` (an explicit override written inside it wins), documents the per-call `'auto'` meaning, and moves the `withUnknownSignerPolicy` subsection after the deployment paragraphs it had orphaned.
- 1a583b2: `PendingTransaction.transaction.origin` is now written un-normalised at all five sites, where two of them previously lowercased it. It is a persisted RECORD VALUE, not a lookup key: nothing reads it back, and it reaches the deployment record and the pending-transaction files, so it keeps the address as resolved (EIP-55 checksum intact), exactly as `namedAccounts`/`unnamedAccounts` deliberately do, while the re-hydration paths keep what the node returned. Contrast `addressSigners`, which is a lookup map and stays keyed lowercase. Records written before this change hold lowercased values, so anything that ever starts matching on `origin` must lowercase at the comparison rather than rely on the stored form.
- Updated dependencies [c833bda]
  - @rocketh/core@0.19.9

## 0.19.12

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

- ef4a3b0: Recover and verify the deployed address when a DEPLOYMENT is resolved interactively.

  A deployment from an unsignable `from` under `onUnknownSigner: 'ask'` already paused, took the hash of the transaction the user executed out-of-band, and inherited the successful-status check. It now also has to prove that the pasted transaction actually deployed something before anything is recorded: an ordinary deployment is saved at the address that transaction's OWN receipt reports as created, while a deterministic or factory deployment — whose address is computed from bytecode and salt before broadcast and is preferred over the receipt's — is saved only once there is CODE at that expected address. The confirmation is code-at-address, never transaction parsing, so the wrapper a multisig executed the deployment inside is irrelevant.

  A receipt with no usable contract address (absent OR the zero address, which is truthy and so slipped through every `if (!contractAddress)` check), an expected address holding no code, or an unanswerable `eth_getCode`, all now FAIL LOUDLY and save nothing at all: no deployment record, no pending-transaction state, no gas-report entry. Each error names the deployment, the pasted hash and the transaction that still needs executing.

  Normal broadcasts are untouched and gain NO new failure mode — in particular a deterministic deploy that rocketh sends itself is still recorded at its expected address without a code check. The invariants run at the shared broadcast choke point, which now requires each funnel to state whether it is broadcasting an execution or a deployment, so a future funnel cannot reach the seam without the deployment checks applying.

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

- Updated dependencies [11ab414]
- Updated dependencies [a5db88c]
- Updated dependencies [aac0ca1]
- Updated dependencies [9319520]
- Updated dependencies [2797550]
- Updated dependencies [43b9545]
- Updated dependencies [e20634b]
- Updated dependencies [d800333]
- Updated dependencies [01d5bfb]
  - @rocketh/core@0.19.8

## 0.19.11

### Patch Changes

- 09ea46d: Fix "cannot get signer" for named accounts declared with a private key, a signer protocol, or a checksummed address. `addressSigners` is now keyed by a lowercased address at both write sites and at the leftover-account filter, matching every reader (which already lowercased). `resolveAccountOrUndefined` now normalises like `resolveAccount`, so both resolvers agree. Address values exposed by `namedAccounts`/`unnamedAccounts` are unchanged.
- Updated dependencies [09ea46d]
  - @rocketh/core@0.19.7

## 0.19.10

### Patch Changes

- 6456996: Fix spurious deployment wipes caused by using the `"earliest"` block tag as the genesis fingerprint.

  rocketh fetched the chain's genesis hash via `eth_getBlockByNumber("earliest")`. On pruned nodes `"earliest"` does not return genesis — geth resolves it to `HistoryPruningCutoff()` and reth to `earliest_block_number()`, i.e. the prune-cutoff block whose hash is not the genesis hash and drifts as history is pruned. The recorded `.chain` genesisHash therefore stopped matching, and because `deleteDeploymentsIfDifferentGenesisHash` was hardcoded `true` for every non-fork environment, rocketh silently deleted the entire deployments folder on real chains whenever the node pruned (or two nodes pruned to different points).

  Genesis is now fetched explicitly via block number `0x0`. On a pruned node that throws (geth `PrunedHistoryError` / reth `PrunedHistoryUnavailable`) or returns null, the genesis hash is left undefined and the mismatch check is skipped entirely — no delete, no throw. Dev/full nodes (never pruned) keep returning the real genesis, so reset detection still works there.

  The delete-on-mismatch behavior is now configurable via a new chain config option `deleteDeploymentsIfDifferentGenesisHash` (resolved like `autoMine`/`autoImpersonate`), using `??` so an explicit `false` on a default-`true` chain actually opts out (`||` would have silently ignored the opt-out). It defaults to `true` for the recognised dev chain ids 1337 and 31337 (reset detection out of the box) and `false` everywhere else. Non-dev chains now throw with a clear reason on a genesis mismatch instead of silently wiping — the message explains how to mark a resettable chain (set the option to `true`) or recover a stale `.chain` (remove its `genesisHash` field, e.g. left over from the old `"earliest"` behavior). The option also inherits per-environment `overrides` for free.

- Updated dependencies [6456996]
  - @rocketh/core@0.19.6

## 0.19.9

### Patch Changes

- Updated dependencies [7249888]
  - @rocketh/core@0.19.5

## 0.19.8

### Patch Changes

- Updated dependencies [b2987d7]
  - @rocketh/core@0.19.4

## 0.19.7

### Patch Changes

- 034b3a7: retry config + read-execute use it for AbiDecodingZeroDataError errors on existing deployments
- Updated dependencies [034b3a7]
  - @rocketh/core@0.19.3

## 0.19.6

### Patch Changes

- e06b151: fix cbor logic for bytecode matching + remove unecessary logs

## 0.19.5

### Patch Changes

- c6fa24e: add reset + make loading deployment a separate step from createEnvionment
- Updated dependencies [c6fa24e]
  - @rocketh/core@0.19.2

## 0.19.4

### Patch Changes

- packagesWithLogsEnabled + latest deps
- Updated dependencies
  - @rocketh/core@0.19.1

## 0.19.3

### Patch Changes

- fix gas price report

## 0.19.2

### Patch Changes

- report gas price too

## 0.19.1

### Patch Changes

- fix autoMine

## 0.19.0

### Minor Changes

- autoMine

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.19.0

## 0.18.7

### Patch Changes

- environment refactor for simpler extensions
- Updated dependencies
  - @rocketh/core@0.18.4

## 0.18.6

### Patch Changes

- fix

## 0.18.5

### Patch Changes

- add confirmationsRequired option
- Updated dependencies
  - @rocketh/core@0.18.3

## 0.18.4

### Patch Changes

- fix(rocketh): use 'in' operator for field existence checks to support falsy values

## 0.18.3

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.2

## 0.18.2

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.1

## 0.18.1

### Patch Changes

- fix

## 0.18.0

### Minor Changes

- inject default chains instead of getting it at runtime

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.0

## 0.17.23

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.17

## 0.17.22

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.16

## 0.17.21

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.15

## 0.17.20

### Patch Changes

- latest deps
- Updated dependencies
  - @rocketh/core@0.17.14

## 0.17.19

### Patch Changes

- add auto impersonation
- Updated dependencies
  - @rocketh/core@0.17.13

## 0.17.18

### Patch Changes

- add metadata to packages
- Updated dependencies
  - @rocketh/core@0.17.12

## 0.17.17

### Patch Changes

- add licenses
- Updated dependencies
  - @rocketh/core@0.17.11

## 0.17.16

### Patch Changes

- update deps
- Updated dependencies
  - @rocketh/core@0.17.10

## 0.17.15

### Patch Changes

- b765457: better warning for cahing info missing

## 0.17.14

### Patch Changes

- 8ef1407: fix typos + improvements
- ef83a74: update deps
- ce1e98f: readme
- e01378e: publish src too
- Updated dependencies [8ef1407]
- Updated dependencies [ef83a74]
- Updated dependencies [ce1e98f]
- Updated dependencies [e01378e]
  - @rocketh/core@0.17.9

## 0.17.13

### Patch Changes

- add logging
- Updated dependencies
  - @rocketh/core@0.17.8

## 0.17.12

### Patch Changes

- add tsx back

## 0.17.11

### Patch Changes

- explicit return type for `setupDeployScript`

## 0.17.10

### Patch Changes

- f7a81d8: refactor logging
- Updated dependencies [f7a81d8]
  - @rocketh/core@0.17.7

## 0.17.9

### Patch Changes

- fix eth_feeHistory missing case

## 0.17.8

### Patch Changes

- e737031: get gas price at start + fallback on eth_gasPrice, todo: set for the duration of the execution
- Updated dependencies [f4431ed]
  - @rocketh/core@0.17.6

## 0.17.7

### Patch Changes

- update deps and dev deps
- Updated dependencies
  - @rocketh/core@0.17.5

## 0.17.6

### Patch Changes

- fix message
  - @rocketh/core@0.17.4

## 0.17.5

### Patch Changes

- provider available: doNotRequireRpcURL
- Updated dependencies
  - @rocketh/core@0.17.4

## 0.17.4

### Patch Changes

- dc5aefe: allow for custom deployment message
- Updated dependencies [dc5aefe]
  - @rocketh/core@0.17.3

## 0.17.3

### Patch Changes

- add ability to add message to simple tx broadcast
- Updated dependencies
  - @rocketh/core@0.17.2

## 0.17.2

### Patch Changes

- 6642ece: reorg using @rocketh/core for utility functions and types (still reexported from rocketh)
- c574413: LinkedData vs LinkedDataProvided
- Updated dependencies [6642ece]
  - @rocketh/core@0.17.1

## 0.17.1

### Patch Changes

- better default chain info resolution

## 0.17.0

### Minor Changes

- d67b01f: reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

## 0.17.0-next.0

### Minor Changes

- reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

## 0.16.0

### Minor Changes

- add @roceth/core
