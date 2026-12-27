# @rocketh/node

## 0.33.0

### Minor Changes

- 9a02211: The in-process chain answers `debug_traceTransaction` and `debug_traceCall`, with webevm 0.19 and evm2-wasm 0.3 or later. It keeps the state of the last 16 blocks for that, so reads at a past block (`eth_call` and `eth_getStorageAt` with a block number, for example) are answered too, where they were refused.

## 0.32.0

### Minor Changes

- d2935e6: A call that fails on the in-process chain says where in the Solidity source, in a project compiled with forge that has `@rocketh/forge` installed: the error's stack starts with the Solidity functions the call went through, each with its file and line, and the same lines are its `solidityTrace`. When the contract gave no reason, the message ends with one (`Reason: 0x... was called and has no code`). It works for transactions, reads and gas estimates. `ast = true` in `foundry.toml` adds the names of internal functions.

  It is on by default. A call that succeeds costs nothing more, and one that fails is run twice. `createInProcessChain({solidityTrace: false})` turns it off. It needs a webevm and an evm2-wasm that have it; with older ones, and in a Hardhat project, errors are what they were.

  What finds the lines is `@rocketh/core/solidity-trace`, which no other module imports, and what reads forge's output is `@rocketh/forge/solidity-build`. `@rocketh/forge/webevm-node` gives the same to webevm-node: `webevm-node --hook @rocketh/forge/webevm-node`.

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0
  - rocketh@0.37.0

## 0.31.0

### Minor Changes

- dd85b7d: Solidity's `console.log` prints on the in-process chain (a `memory` run with no provider, and `createInProcessChain`), with Hardhat's library and with forge-std's. It prints when Hardhat does: for a transaction and a call, reverted ones included, and not for the gas estimate made before a transaction, unless the contract fails in that estimate.

  It is on by default, so a run or a test whose contracts log now prints those lines on the standard output. `createInProcessChain({consoleLog: false})` turns it off, and a function given instead receives each line.

### Patch Changes

- Updated dependencies [dd85b7d]
  - rocketh@0.36.0

## 0.30.1

### Patch Changes

- Updated dependencies [28f9518]
  - rocketh@0.35.0

## 0.30.0

### Minor Changes

- f71b2f6: An `rpcUrl` can be a configuration variable, so that a URL with an API key in it can be kept in the keystore: `chains: {1: {rpcUrl: configVariable('MAINNET_RPC_URL')}}`, and the same in an environment's `overrides` and `whenForked`. It is looked up as the secrets of `localAccounts` are, only by a run that connects there, and the password of the keystore is asked once per run. The URL never reaches the chain's `info`, an export, a deployment record or a message, which say `configVariable('MAINNET_RPC_URL')`. A variable that gives no URL stops the run with an `UnresolvableRpcUrlError`: there is no fallback to the chain's public endpoint. In a browser, pass `resolveConfigurationVariable`. Runs under Hardhat connect through Hardhat, as before.

  **What may need a change.** The type of `rpcUrl` is now `RpcUrl`, which is `string | ConfigurationVariable`, in the config types and in what `getChainConfigFromUserConfig` and `resolveDevRunEndpoint` return. TypeScript code that reads it as a string has to handle both. Nothing changes at run time for a config that gives strings.

  **`rocketh-export --verify` asks the environment's own endpoint.** It uses the `rpcUrl` of the environment's `overrides` when there is one, as a run does. It used to ask the chain's, which could be a public endpoint.

  An `rpcUrl` of `overrides` or `whenForked` that is unset (`process.env.X` with no `X`) still stops the run, now with a message that says so.

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0
  - rocketh@0.34.0

## 0.29.0

### Minor Changes

- 0aece90: `--log-events` (`logEvents` as an execution parameter) prints the events of each transaction a run sends, by name: `Registry emitted MessageChanged(user: 0x..., message: "hello")`. It is off by default, on `rocketh` and on `hardhat deploy`.

  The reason of a failed transaction now also names an error thrown by another contract further down the call, when a deployment record declares it. It used to be a selector and raw bytes.

  `createContractDecoder(contracts)`, from `@rocketh/core`, is what both use: it names calls, events and errors from the names, addresses and ABIs it is given, in a browser too. Structs and nested arrays in the arguments of an error now read `{owner: 0x..., ids: [1,2]}` where numbers used to be quoted.

- 7f03611: `createFixtureLoader(provider)`, from `@rocketh/node/fixtures`, gives the `loadFixture` of Hardhat's network helpers on any node with `evm_snapshot` and `evm_revert`: rocketh's in-process chain, webevm-node, anvil or Hardhat. What a test's setup deploys is deployed once, and each test starts from the state it left.

### Patch Changes

- Updated dependencies [0aece90]
  - @rocketh/core@0.32.0
  - rocketh@0.33.0

## 0.28.1

### Patch Changes

- Updated dependencies [44c511f]
  - rocketh@0.32.0

## 0.28.0

### Minor Changes

- 8f2906b: A `memory` run with no provider now runs on a chain in the same process: `rocketh -e memory`, or `loadAndExecuteDeploymentsFromFiles({})` in a test, needs no anvil and no Hardhat. Install its packages, which are optional peer dependencies, to use it: `webevm`, `@webevm/devnode` and `evm2-wasm`. The chain holds anvil's ten accounts, or the `localAccounts` the environment declares, funded. An environment named `memory` that declared a `chain` used to connect to that chain's endpoint (`127.0.0.1:8545` for 31337, or its `chains[<id>].rpcUrl`): to keep doing so, give it the endpoint in its own `overrides.rpcUrl`.

  `createInProcessChain()`, from `@rocketh/node/in-process-chain`, gives that chain to a caller: its provider, to hand to a run of an environment of any name, and its state as the alloc map forge's `vm.loadAllocs` reads.

### Patch Changes

- Updated dependencies [8f2906b]
  - rocketh@0.31.0

## 0.27.0

### Minor Changes

- b26ec7a: A run stopped by the node now says why. A refusal, such as an account without funds, reaches rocketh as the node's JSON-RPC error, which is not an `Error`, and the `rocketh` command crashed with `UnhandledPromiseRejection ... "#<Object>"`. It now prints the message and the code (`Insufficient funds for gas * price + value (code -32003)`) and exits with code 1. A node that cannot be reached is reported the same way, with the endpoint redacted: the stack trace printed before showed the whole URL, its API key included.

  `hardhat deploy`, `rocketh-forge`, `rocketh-export`, `rocketh-doc` and `rocketh-verify` print anything thrown that is not an error in the same way, and `rocketh-export --verify` no longer shows the endpoint's key when the node does not answer. `rocketh` and `@rocketh/node` export the wording as `describeRpcFailure`.

- 7b5aab4: A mnemonic, its passphrase or a private key in `localAccounts` can be a configuration variable, as in Hardhat: `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}`. The secret is looked up by name, only when a run on that environment has an account given by index, and once per run. `rocketh` exports `configVariable` (with Hardhat's optional format), and the one from `hardhat/config` is accepted as it is. A key is accepted as Hardhat accepts it, without its `0x` or with blanks around it.

  The runtime does the lookup, through `resolveConfigurationVariable` in the run parameters. `@rocketh/node`, and so the `rocketh` command, reads the environment variable of that name. A variable that is not found, or a runtime that looks up none (a browser), is reported in the same `UnresolvableAccountsError` as the other accounts, by the variable's name and never its value; `UnresolvableAccountReason` gains `configuration-variable-not-found` and `configuration-variable-unreadable`.

  Only `localAccounts` takes one. `accounts: {deployer: configVariable('DEPLOYER_KEY')}` type-checks, as a per-network map would, so it is refused by name with `localAccounts` as the fix (the reason `configuration-variable-as-account`).

  The error of a signer protocol that quotes a URL with the key in it no longer shows the rest of that URL.

- b2e1e96: **Behaviour change: a fork run no longer signs with the keys rocketh holds.** A fork node such as anvil reports the chain id of the network it forks, so whoever runs it could broadcast the signed transactions of a rehearsal on the live network. A transaction from an account rocketh signs for (`localAccounts`, a private key, a signer protocol) is now sent by the fork node, which impersonates the account, on `--is-fork`, `HARDHAT_FORK` and `{fork}` runs alike. The address, nonce, gas and fees are the same as before, `autoImpersonate` has no say in it, and nothing changes off a fork or for the node's own accounts. When the node cannot impersonate, the run stops.

  With hardhat-deploy, a `fork` network of type `http` (written by hand, `addForkConfiguration` makes an in-process one) now needs `accounts: 'remote'` to send from such an account: with `accounts` of its own, Hardhat would sign the transaction itself, so the run stops and says so. The execution parameter `providerSigns` tells rocketh the same of any other provider.

  `environments.<name>.whenForked.signTransactions` makes rocketh sign on a fork: `{onRealChainId: 'refuse'}` refuses a fork whose chain id is not a dev one, before any secret is read, and `{onRealChainId: 'allow'}` signs whatever the id and prints a notice when it is a real one. The default is `false`, and any other value is refused (`ForkSigningRefusedError`).

  A script that sends from such an account through the provider (`@rocketh/viem`'s `getWritableContract(name, {account})`, `env.network.provider`) is refused on a fork that does not sign, even when the fork node lists the account, since it would fail on the live network. Send with `execute` or `tx`.

  In a test with `createTestEnvironment`, a fork run with an account given by key now reaches the mock node as `eth_sendTransaction` instead of `eth_sendRawTransaction`, and fails with `impersonation: 'fail'`. To keep testing what is signed, set `whenForked: {signTransactions: {onRealChainId: 'allow'}}`.

- f4b0fd4: **Breaking: a fork run is refused when its node does not confirm that it is a fork.** A run started with `--is-fork`, `HARDHAT_FORK` or a `{fork}` environment acts as the accounts of the network it simulates, so with `whenForked.rpcUrl` pointing at a live endpoint by mistake it could send real transactions. The node is now always asked (`anvil_nodeInfo`, `hardhat_metadata`), before any account is resolved or any keystore password asked for, and nothing overrides a "no": not `--skip-prompts`, not `whenForked.confirm`, and there is no question left to answer. Before, such a run asked for confirmation, and with `--skip-prompts` it went ahead. anvil and Hardhat confirm their forks, so nothing changes with them.

  A fork service whose node answers neither method can no longer be used with `--is-fork`. Declare it as an environment of its own and deploy to it as an ordinary run: it then has its own records, and impersonates only with `autoImpersonate: true`.

  The refusal is an `UnconfirmedForkError`, which `rocketh` exports with `formatUnconfirmedForkMessage`. The `rocketh` command and Hardhat print it without a stack trace. In `@rocketh/core`, the type `ConfirmationDecision` is gone: `askBeforeRun` and `askBeforeReset` are booleans. The mock node of `createTestEnvironment` confirms the fork of a fork run.

- 39da12b: `rocketh keystore set <name>` stores a mnemonic or a key in Hardhat's keystore, encrypted, with no Hardhat in the project: a Foundry project can now keep the secrets of its `localAccounts` there and name them with `configVariable('<name>')`. `list`, `delete <name>` and `path` come with it, and `--dev` for the development keystore. They behave as `npx hardhat keystore` does, on the same files and in the same format, so each tool reads what the other stored.

  A password or a secret is typed at a prompt that shows nothing, and refused as an argument. One that is pasted with more than one line, a control character, a terminal escape sequence or an emoji is refused too, rather than stored as something else, and so is such a password when a deploy run asks for it. The keystore is shared by all of a user's projects, so nothing is written when the password is wrong, when the file was changed or is of another version, or when another command changed it meanwhile, and the file is replaced in one step. When it is a symbolic link, the file it points to is the one replaced and the link stays; a link that points nowhere is refused. So is an empty or relative `HOME` or a relative `XDG_CONFIG_HOME`, which would put the keystore in the project. A name that already exists needs `--force`.

  `rocketh -e keystore` still deploys to an environment of that name. The message for a configuration variable that was not found now names the command.

- 1c68659: The `rocketh` command finds a configuration variable of `localAccounts` in Hardhat's keystore, with no Hardhat in the project: a secret stored with `npx hardhat keystore set DEPLOYER_MNEMONIC` serves `rocketh`, `rocketh-forge solidity` and `loadEnvironmentFromFiles` as it serves `hardhat deploy`. The order is Hardhat's: the environment variable, then the development keystore, then the production one, whose password is asked for on the terminal, hidden, at most once per run and only when a needed variable is in it. No keystore is read on CI.

  A wrong password, a keystore that was changed, one of another version than `hardhat-v3-keystore-1`, a symbolic link to no keystore, a home folder that is not an absolute path, and a password needed without a terminal are reported in `UnresolvableAccountsError`, never with the password or the secret. After a wrong password the message says to run again. `--skip-prompts` still asks for that password, as `hardhat deploy --skip-prompts` does.

  `PromptExecutor` gains an optional `promptSecret`, which asks for a text without showing it. `@rocketh/node` now depends on `@noble/ciphers`, loaded only to decrypt a keystore's secret.

### Patch Changes

- 19c6e5b: The errors "Could not reach the node at ..." and "The node at ... answered ..." no longer print the whole RPC url, whose path or query string often holds an API key: they show its scheme and host only, in the message and in the cause. The same goes for an on-chain verified export given no way to connect.
- Updated dependencies [ec847f6]
- Updated dependencies [b26ec7a]
- Updated dependencies [7b5aab4]
- Updated dependencies [da56dc9]
- Updated dependencies [b2e1e96]
- Updated dependencies [f4b0fd4]
- Updated dependencies [cca70fd]
- Updated dependencies [c36ebc1]
- Updated dependencies [39da12b]
- Updated dependencies [1c68659]
- Updated dependencies [19c6e5b]
  - rocketh@0.30.0
  - @rocketh/core@0.31.0

## 0.26.1

### Patch Changes

- fa27ca7: The `rocketh`, `rocketh-verify` and `rocketh-forge` CLIs load their `.env` files with ldenv 0.10 (was 0.6), so a `.env` can name more files in `LDENV_EXTRA_FILES` (a dev stack's ports file, say) and a `${PORT_X}` reference from one of them expands to its value instead of an empty string. An env file written for ldenv 0.6 can read differently: `ENV_ROOT_FOLDER` is replaced by `LDENV_OVERRIDE_FOLDER` or `LDENV_BASE_FOLDER`, `.root.env` and `MODE_ENV` are no longer read, `ENV_EXTRA_FILES` in a file is refused, `${X}` resolves to X's final value whichever file sets it, a reference cycle is an error, and a value from the process environment is no longer expanded. An env file ldenv refuses stops the CLI with `<cli>: <reason>`, the reason naming the file, exit 1. The process env still wins over every file. `rocketh` no longer depends on ldenv (it imported nothing from it).
- Updated dependencies [fa27ca7]
  - rocketh@0.29.2

## 0.26.0

### Minor Changes

- d71146b: `rocketh-export` writes the `export` entries declared in `rocketh/config.ts`, byte for byte what the end of a deploy run writes, `format` functions included, so a generated contracts file that is not committed is regenerated on a fresh clone or in a web build without deploying. With no output flag it writes only them (no `-e` needed); output flags (`--out`, `--ts`, ...) add to them, as the deploy commands' `--export` does, and the new `--only` leaves them out. `-e <environment>` is handed to the `format` functions; one file that cannot be written writes nothing (`ConfiguredExportError`); `--verify` checks the chain before anything is written (for the configured exports, only the `-e` environment when one is given, else every environment); `--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` are refused without an output flag. From code: `runConfigured` in `@rocketh/export` (`run` and `runAll` still write only the outputs given), `exportConfiguredDeployments` / `renderConfiguredExports` in `@rocketh/node`, which also exports the render-then-write building blocks (`renderDeployments`, `renderAllDeployments`, `writeExportFiles`); `collectDeployments` takes `verify`.

  BREAKING for configs using the fields shipped in the previous minor: a configured export now always covers every environment. `all` and `namedExports` are removed and refused when the config is loaded, with what to write instead, and `format` receives `(deployments, {environment})`: every environment keyed by chain id then environment name, and the environment the export is written for (the deploy run's, or `rocketh-export -e`'s), so a file of one environment, named exports included, is a `format` over `environment`. A `format` may return `undefined` to write nothing for that call, leaving its previous file as it is (what a file of one environment returns when handed none). `ExportFormatter` is no longer generic; `ExportFormatterContext` is new. A configured export that fails at the end of a deploy run now points at `rocketh-export -e <environment>` instead of a new deploy, and every re-run the deploy step suggests names the deployments folder (`-d <folder>`) when it is not the default. An invalid configured export entry is reported by `rocketh-export` as a message rather than a stack trace. See ADR 0026.

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/core@0.30.0
  - rocketh@0.29.1

## 0.25.0

### Minor Changes

- 1701c57: **Breaking: a fork run asked to save is now an error** (ADR 0023). A combination that was accepted before now fails, before any script runs: `saveDeployments: true` with a fork input (`environment: {fork: ...}`), `rocketh -e <network> --is-fork --save-deployments` (message on stderr, exit code 1), and `hardhat deploy --save-deployments true` with `HARDHAT_FORK` (which the task used to ignore without a word; it now fails before compiling). Saving there wrote the rehearsal into the live network's own deployment records. To keep the deployments of a long-lived fork, declare it as an environment of its own (the forked chain's id, the fork node's endpoint) and deploy to it without declaring a fork. A fork run without the option still does not save, and an explicit `saveDeployments: false` is unchanged. `rocketh` exports the check as `refuseSavingAForkRun`, so an entry point can refuse at its own boundary with the same message.
- 732e5a1: `--export-all <paths>` on both `rocketh` and `hardhat deploy`: after a successful run that saved its deployments, the run writes every environment's deployments into one file, keyed by chain id then environment name, the same file `rocketh-export --all --out` writes (the extension picks the object form). It runs in the same end-of-run step as `--export`, under the same skip and failure rules; a deployments folder with no deployment anywhere is skipped with a notice. `--export` and `--export-all` may be given together. `--named-exports` is refused whenever `--export-all` is given, before the run starts. `RunExportRequest` gains `all?: boolean`, and `parseExportOption` takes `exportAll`.
- 63b44a1: `--export <paths>` and `--named-exports` on both `rocketh` and `hardhat deploy`: after a successful run that saved its deployments, the run writes this environment's export itself, the same file `rocketh-export --out` writes (the extension picks the format). Paths are validated before the run starts. The export is skipped, with a notice and the previous file untouched, after a failed run, on a fork, on a run that did not save (an in-memory network, `--save-deployments false`) and when the environment holds no deployment; an export that fails makes the command exit non-zero (`RunExportError`) once every export was attempted, saying the deployment itself was saved. No on-chain verification happens inside a run. `@rocketh/node` exports `parseExportOption`, `validateRunExportRequests`, `RunExportError` and the `export` run parameter (`RunExportRequest[]` on `NodeExecutionParams`).
- 76c7b51: A config export entry (`UserConfig.export`) may give a `format` function: it receives the export data (every environment keyed by chain id then environment name by default, the run's environment with `all: false`) and its returned string, awaited when it is a promise, is written as is to each path. The export data types (`ExportedDeploymentsByChain`, `ExportedDeployments`, `ContractExport`, and `ExportFormatter`) are now defined in `@rocketh/core` and re-exported by `@rocketh/node` and `@rocketh/export`; their shape is a published format (ADR 0025). `@rocketh/node` also exports `collectDeployments`, the single-environment counterpart of `collectAllDeployments`.
- bded2ec: `rocketh-export` gains `--out <paths>` (the extension picks the format: `.ts`, `.js`, `.json`) and `--named-exports` (one named export per deployment, as `--tsm` / `--jsm`); unknown extensions and `--named-exports` with a `.json` path are refused before anything is written. The export writer and its error classes move to `@rocketh/node` (`exportDeployments`, `resolveExportPaths`), and `@rocketh/export` re-exports them unchanged. A deployment name that cannot be a named export is now refused before any output is written, the object ones included.
- 053e2aa: An `export` list in `rocketh/config.ts` (`UserConfig.export`): each entry (`{path, all?, namedExports?, bytecode?, devChainName?}`) is written at the end of every successful deploy run that saved its deployments, under `rocketh` and `hardhat deploy` alike, with the skip and failure rules of `--export`. `all` defaults to `true` (every environment, as `rocketh-export --all --out`). Invalid entries are refused when the config is loaded. `--export` / `--export-all` add to the configured exports.
- 8eb7d51: `rocketh-export --all` exports every environment under the deployments folder into one file, keyed by chain id then environment name (`{[chainId]: {[environmentName]: entry}}`, each entry what `-e <environment>` writes), skipping dotfiles and folders with no deployment. `-e` is now required only without `--all`, and giving both is refused. The object forms (`--out`, `--ts`, `--js`, `--json`) work with it; `--named-exports`, `--tsm` and `--jsm` are refused. `--verify` checks each environment against its own chain, and no deployment anywhere is a `NoDeploymentsError`. `@rocketh/node` gains the writer (`exportAllDeployments`, and `collectAllDeployments`, which returns the keyed object without writing), and `@rocketh/export` gains `runAll`.

### Patch Changes

- 6d5e81e: The `.d.ts` written beside a `.js` export now replaces the path's extension only: an output in a folder whose name contains `.js` (`web.js-app/out.js`) gets `web.js-app/out.d.ts` instead of failing on a `web.d.ts-app/` folder that does not exist, and a `--js` path with another extension (`out.mjs`) gets `out.d.ts` beside it instead of having its declarations written over it.
- 5aa33af: **Breaking: a local dev chain no longer asks for confirmation** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/a-saving-fork-run-is-an-error.md`). A run against a node reporting 31337, 1337 or an id of the local dev range (ADR 0020) that `chains` does not describe now asks neither the confirmation before the run (environment, chain, gas prices) nor the one before `--reset`. Every other chain asks both, as before, and a fork run is unchanged. A new per-chain setting, `confirm: boolean | {run?: boolean, reset?: boolean}` on `ChainUserConfig` (so also in an environment's `overrides`), overrides either default: `confirm: true` on `chains[31337]` restores both questions on a dev node (a fresh id of the range during a dev run included), `confirm: {reset: true}` only the one before `--reset`, and `confirm: false` on a live chain asks nothing there. `--skip-prompts` still asks nothing and still forces `--on-unknown-signer throw`; `confirm` never changes the unknown-signer policy. `ResolvedExecutionParams.askBeforeProceeding` is replaced by `askBeforeRun` and `askBeforeReset` (`ExecutionParams.askBeforeProceeding` keeps its meaning).
- Updated dependencies [1701c57]
- Updated dependencies [76c7b51]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [04fb735]
  - rocketh@0.29.0
  - @rocketh/core@0.29.0

## 0.24.0

### Minor Changes

- 5f32156: New package `@rocketh/forge`, with the `rocketh-forge` command. `rocketh-forge artifacts` generates typed artifacts from forge's `out/` (after `forge build`), the same module hardhat-deploy generates from Hardhat's artifacts. The generator they share now lives in `@rocketh/node/typed-artifacts`; hardhat-deploy's output is unchanged, byte for byte.

  hardhat-deploy now imports that generator from `@rocketh/node/typed-artifacts`, so it requires `@rocketh/node` 0.24 or newer: upgrade both together.

### Patch Changes

- Updated dependencies [7bd5a02]
- Updated dependencies [9600d49]
  - rocketh@0.28.0
  - @rocketh/core@0.28.0

## 0.23.0

### Minor Changes

- f06c255: A dev reset moves the old records aside instead of deleting them (ADR 0020). When a chain's genesis changed (with `deleteDeploymentsIfDifferentGenesisHash` on), and now also when a dev run finds records made on another dev chain id (a dev node restarted with a fresh id), the records are moved to `deployments/<environment>/.previous/` (replaced on every reset) with a console notice naming the old and new ids or genesis hashes. The genesis reset used to delete them silently. A chain id change resets only when the run is a dev run, the recorded id is 31337, 1337 or an undescribed id in the local dev range, and `deleteDeploymentsIfDifferentGenesisHash` is on; every other mismatch still throws, now with a hint naming that rule.

  `DeploymentStore` gains an optional `archive(deploymentsFolder, environmentName, archiveName)` method, implemented by the `@rocketh/node` filesystem store, the `@rocketh/web` VFS store and `@rocketh/test-utils`' `createMapDeploymentStore`. A store without it falls back to deleting, and the notice says nothing was kept. `rocketh` exports `isDevNodeChainId` and `PREVIOUS_RECORDS_FOLDER`.

- 1d90278: A local dev chain id that may change on each start (ADR 0020). `rocketh` exports the convention range (`31337` followed by the seconds since 2026-01-01 UTC: `LOCAL_DEV_CHAIN_ID_RANGE_START`, `LOCAL_DEV_CHAIN_ID_RANGE_END`, `LOCAL_DEV_CHAIN_ID_EPOCH_MS`), the declared set `DECLARED_LOCAL_DEV_CHAIN_IDS` (31337, 1337), `isLocalDevChainId(id)`, `isInLocalDevChainIdRange(id)` and a pure `freshLocalDevChainId(nowMs)`, none of which reads the environment. `@rocketh/node` exports `localDevChainId()`, which reads `DEV_CHAIN_ID` (unset or empty for 31337, `31337`, `1337`, an id in the range, or `fresh`; anything else is refused unless forced with `{allowAnyId: true}`), with `LocalDevChainIdError` and `DEV_CHAIN_ID_ENV_VAR`, and installs a `rocketh-dev-chain-id` bin that prints it (`anvil --chain-id $(rocketh-dev-chain-id)`). `hardhat-deploy/helpers` re-exports `localDevChainId()`.

  Behaviour change in hardhat-deploy: the `localhost` network added by `addNetworksFromKnownList` no longer sets `chainId: 31337`, so Hardhat no longer refuses a dev node reporting another id. Every other known chain keeps its `chainId`.

### Patch Changes

- Updated dependencies [f06c255]
- Updated dependencies [8e8c7e4]
- Updated dependencies [0c45f26]
- Updated dependencies [1d90278]
  - @rocketh/core@0.27.0
  - rocketh@0.27.0

## 0.22.5

### Patch Changes

- 82e0eef: Update ipfs-gateway-emulator to 5.1.1, which requires the patched @hono/node-server (GHSA-rmxm-3fg6-px4f).
- ed820a8: Update ipfs-gateway-emulator to 5.1.2, which requires the patched hono and @hono/node-server.
- Updated dependencies [93c9c15]
  - rocketh@0.26.3

## 0.22.4

### Patch Changes

- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- Updated dependencies [ff0181d]
- Updated dependencies [b575172]
  - @rocketh/core@0.26.1
  - rocketh@0.26.2

## 0.22.3

### Patch Changes

- 6e2762e: Named accounts that cannot be resolved are now reported in one actionable error, `UnresolvableAccountsError` (exported by `rocketh` with `formatUnresolvableAccountsMessage` and `redactEndpoint`). It names the environment, the chain id and the endpoint it asked (with any path, query string or credentials redacted), lists every account that cannot be resolved with its reason, and gives the fix for the way the run was started. The `rocketh` CLI prints it and exits with code 1, without a stack trace. hardhat-deploy reports it as a plugin error, with the hardhat-side fix: configure `accounts` for that hardhat network, for example through `MNEMONIC_<network>` with its network helpers.
- Updated dependencies [6e2762e]
- Updated dependencies [832b78c]
  - rocketh@0.26.0
  - @rocketh/core@0.26.0

## 0.22.2

### Patch Changes

- Updated dependencies [2f05095]
  - rocketh@0.25.1
  - @rocketh/core@0.25.1

## 0.22.1

### Patch Changes

- Updated dependencies [626ff54]
  - @rocketh/core@0.25.0
  - rocketh@0.25.0

## 0.22.0

### Minor Changes

- 77d4f02: Require `eip-1193@^0.7.1`, a breaking release of the EIP-1193 types, and move to the renamed helpers `@eip-1193/jsonrpc-provider@^0.5.0` (was `eip-1193-jsonrpc-provider`) and `@eip-1193/signer@^0.4.0` (was `eip-1193-signer`).

  Provider types: every slot that takes a provider (`ExecutionParams.provider`, a chain config's `provider`, a `remote` signer, `BaseProvider`) and `env.network.provider` are now `EIP1193CoreProvider` instead of `EIP1193ProviderWithoutEvents`. Since eip-1193 0.7.0 the latter means the browser-wallet surface, so it rejected a provider typed as `EIP1193NodeProvider` or `EIP1193HttpNodeProvider` although rocketh never calls a wallet-only method. `EIP1193CoreProvider` is the set every provider serves, so a wallet, a node and an HTTP node provider are all accepted. In exchange, `env.network.provider` no longer advertises `wallet_*` methods or `eth_subscribe`: rocketh may be running against a node or over plain HTTP, where neither exists.

  What can break in your own code: the provider types rocketh exposes (such as `env.network.provider`) come from `eip-1193`, and 0.7.0 removed the `request()` catch-all overload. A call to a method that is not in the provider's method table, such as `evm_mine` or `hardhat_impersonateAccount`, used to compile silently and is now a type error; type the call against an extended table (`RequestRPC<CoreMethods & {evm_mine: {params: []; result: string}}>`), or for a genuinely dynamic call cast with `provider as unknown as EIP1193GenericRequestProvider`. `EIP1193FeeHistory.reward` is now optional and `gasUsedRatio` is `number[]`.

  Fixed: the gas-price estimate no longer crashes when `eth_feeHistory` omits `reward`, which a node does for an empty `rewardPercentiles` list. It now returns no estimates for no percentiles, and names the missing field otherwise.

- 5cc0bbd: Run-wide fee defaults: `--gas-price`, `--max-fee-per-gas` and `--max-priority-fee-per-gas` (in wei) on the `rocketh` CLI (which also accepts hardhat-deploy v1's `--gasprice`, `--maxfee`, `--priorityfee`) and on `hardhat deploy`, or `gasPrice` / `maxFeePerGas` / `maxPriorityFeePerGas` on `ExecutionParams`. They apply to every transaction whose call states no fee option of its own (deploy, execute, tx, and the deterministic-factory bootstrap); a run-level `gasPrice` sends legacy transactions on any chain, the EIP-1559 values send EIP-1559 even on a chain declared legacy. A run-level `gasPrice` together with an EIP-1559 value, or a value that is not a non-negative integer, is refused at startup. A run that sets none sends exactly what it sent before.

### Patch Changes

- Updated dependencies [77d4f02]
- Updated dependencies [73cb641]
- Updated dependencies [5cc0bbd]
  - rocketh@0.24.0
  - @rocketh/core@0.24.0

## 0.21.4

### Patch Changes

- Updated dependencies [f001ace]
- Updated dependencies [daa5edc]
  - rocketh@0.23.0

## 0.21.3

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [5605359]
- Updated dependencies [e06dd5d]
  - rocketh@0.22.1
  - @rocketh/core@0.23.1

## 0.21.2

### Patch Changes

- Updated dependencies [66fc44f]
  - @rocketh/core@0.23.0
  - rocketh@0.22.0

## 0.21.1

### Patch Changes

- Updated dependencies [a20cad9]
- Updated dependencies [f1301be]
  - rocketh@0.21.1
  - @rocketh/core@0.22.0

## 0.21.0

### Minor Changes

- 2e06f01: A transaction hash pasted at the interactive unknown-signer prompt that this node has never heard of no longer ends the run: the question is asked again with that hash offered back as the starting value, so a truncated paste, a dropped character or an RPC that had not caught up costs an edit rather than a re-run. Pressing enter on the offered value looks for the same hash again. The re-asking is bounded and shares ONE budget of three questions per pause with the existing malformed-paste re-ask, so alternating the two cannot loop; when it runs out the transaction defers exactly as `cannot sign` does, saving nothing. `PromptExecutor.promptText` requests gain an optional `initial` (the new `TextPromptRequest` type), honoured by `@rocketh/node` through the prompt library's own initial-value support, recorded by the `@rocketh/test-utils` double, and safely ignorable elsewhere; `@rocketh/web` still supplies no text ability.
- dbd0b67: `rocketh --write-transactions <file>` writes the transactions a run broadcast, in order, as JSON. Written once, atomically, at the end of a successful run: a run that throws writes nothing and leaves any previous file untouched, and a run without the flag writes no new file at all.

### Patch Changes

- Updated dependencies [4a0525e]
- Updated dependencies [3716c63]
- Updated dependencies [589d910]
- Updated dependencies [2e06f01]
  - @rocketh/core@0.21.0
  - rocketh@0.21.0

## 0.20.0

### Minor Changes

- 4f7ea46: The `rocketh` CLI can now say that the node it is attaching to is a fork: `rocketh -e mainnet --is-fork`. The flag takes no argument, because `-e` already names the environment and a fork run's environment name IS the forked network's name, so the two map straight onto the `{fork: <name>}` input core already accepts. It reaches every fork behaviour that already exists: the run reports the fork descriptor, reads `deployments/mainnet` on a node that is not mainnet, inherits the forked network's settings and tags, impersonates by default so Safe-owned steps execute, and does not write back (`--save-deployments` remains the only way to turn saving on, which is the right shape once the fork default is off). With nothing declared it dials the conventional local endpoint and asks that node which chain it is, so `anvil --fork-url ... ` plus `-e mainnet --is-fork` works with no configuration file change at all; a fork listening elsewhere is still named by `whenForked.rpcUrl`. The name is an ASSERTION about somebody else's node, not an instruction: rocketh attaches to a fork rather than creating one, and `--fork` stays reserved for a future in-process engine that could honour the imperative (ADR 0014). The CLI's option surface moved into `src/cli-options.ts` so that the flags can be parsed by a test, since importing the bin script would run a deployment.

### Patch Changes

- ec0142f: `rocketh --tags <value>` selects scripts again, and `--scripts` / `--deployments` reach core again. All three are REGRESSIONS, not options that never worked: the CLI's option-to-core resolution used to split `--tags` on `,` and carry both folder options, and that layer was removed in `e2dbd6f7` ("revamp of types and resolution", 2025-09-19), leaving `cli.ts` to hand commander's options to core with `...(options as ExecutionParams)`. A cast tells the compiler to stop checking, so a `string` reaching a `string[]` field type-checked: `--tags Token` arrived as the string `'Token'`, the filter engaged, and the selection loop iterated its CHARACTERS. Both failure modes are gone. `--tags Token` selected nothing at all (which read as "no scripts matched" rather than as a bug), and `--tags cat` selected a script tagged `a`, running work nobody asked for. `--tags ''` and an absent flag both mean NO filter, as before, rather than a filter for the empty tag. `--scripts` and `--deployments` were silently dropped by the same cast for a different reason: they are `ConfigOverrides` in core, not run parameters, so they arrived as excess properties nothing reads; they now travel the same route the sibling CLIs (`@rocketh/export`, `@rocketh/doc`, `@rocketh/verifier`) already use for `--deployments`. The cast itself is gone, replaced by a typed `toExecutionParams` mapping in `cli-options.ts` with one explicit entry per option, so the next option whose CLI shape differs from its core shape is a build error rather than a silent misbehaviour; the `onUnknownSigner` and `--is-fork` fix-ups that used to be hand-written after the spread are ordinary entries of it, with unchanged behaviour (an invalid `--on-unknown-signer` still prints the same message on stderr and exits 1). hardhat-deploy's own tag handling, which was already correct, is untouched.
- 52a8a8b: `--tags "a, b"` now selects `a` and `b`. The space a person types after a comma used to become part of the tag, producing `" b"`, which matches no script and then reports itself as "no scripts matched" rather than as a typo, so the flag appeared to work while running only half of what was asked for. Segments are now trimmed and empty ones dropped, so `a,,b` and `a,` behave sensibly too. A value that collapses to nothing (`""`, `" "`, `","`) still means NO filter rather than a filter that matches nothing, which is the case that would otherwise produce a silently do-nothing run. Both entry points parse `--tags` identically, since the rocketh CLI and the hardhat-deploy task must not disagree about what a tag is.
- Updated dependencies [f6f3049]
- Updated dependencies [359711a]
- Updated dependencies [a074103]
- Updated dependencies [6a274cb]
- Updated dependencies [d479e65]
- Updated dependencies [ef77a3d]
- Updated dependencies [54233e9]
- Updated dependencies [334b260]
- Updated dependencies [93e6ef5]
  - rocketh@0.20.0
  - @rocketh/core@0.20.0

## 0.19.22

### Patch Changes

- ef2a3f6: Point the playground README at the documentation's new URL, and replace the six-line stub READMEs with real package documentation: what the package is for, how to wire it into `rocketh/config.ts`, a worked example, an option reference, and the gotchas that are easy to get wrong (proxy initializers running through `execute`, a diamond's facet set being declarative so a removed entry removes selectors on chain, `@rocketh/viem` writes bypassing the managed broadcast path, an empty export being an error rather than a no-op).
- 28426fe: Rewrite the npm-facing metadata so the packages are discoverable by the terms people actually search, rather than by a name they have to already know.

  Every package carried the same four keywords (`rocketh`, `ethereum`, `deployment`, `test`), which meant the scope was findable only by someone who had already heard of it. Keywords are now per-package and include the terms a search starts from: `hardhat-deploy`, `solidity`, `smart-contracts`, `evm`, `viem`, plus the specifics each package is the answer to (`create2`/`create3`, `uups`/`erc1967`/`erc173`, `eip-2535`, `etherscan`/`sourcify`, `safe`/`multisig`).

  Descriptions defined each package in terms of rocketh itself ("provide deploy function for rocketh"), which is the one thing a first-time reader on npm cannot yet resolve. They now lead with the capability and anchor it to known concepts. Also fixes a typo in `@rocketh/read-execute` ("read abd execute").

  `rocketh`'s `homepage` now points at https://rocketh.dev rather than the monorepo README.

- Updated dependencies [dd3550e]
- Updated dependencies [ef2a3f6]
- Updated dependencies [28426fe]
- Updated dependencies [e7ce24b]
  - rocketh@0.19.20
  - @rocketh/core@0.19.13

## 0.19.21

### Patch Changes

- Updated dependencies [916507d]
  - @rocketh/core@0.19.12
  - rocketh@0.19.19

## 0.19.20

### Patch Changes

- Updated dependencies [753705b]
- Updated dependencies [7fdb319]
- Updated dependencies [400ece3]
- Updated dependencies [ad03283]
- Updated dependencies [8547e39]
  - rocketh@0.19.18
  - @rocketh/core@0.19.11

## 0.19.19

### Patch Changes

- 42d7ff6: Publish internal peer dependencies as `^` ranges instead of exact versions.

  Every internal peer was declared `workspace:*`, which pnpm replaces at publish time with the exact version of the peer as it stood at that moment. `@rocketh/export@0.19.19` therefore shipped `peerDependencies: {"@rocketh/node": "0.19.18", "rocketh": "0.19.17"}`, and upgrading that one package forced a consumer to move `@rocketh/node`, `rocketh`, and then everything else pinning the same pair (`hardhat-deploy`, the proxy, router and verifier packages) in a single lockstep step. They are now `workspace:^`, which publishes as `^0.19.18` / `^0.19.17`, meaning `>=0.19.17 <0.20.0`: patch drift inside the 0.19 line is allowed, 0.20.0 is still refused.

  The floor is unchanged, and that is the point. An exact pin and a caret share the same lower bound; they differ only in the ceiling, and a ceiling of "exactly the version that happened to be newest when this package was published" encodes publish timing rather than a compatibility fact. `updateInternalDependencies: "patch"` re-pins these on every release, so the pinned number moved even when the peer's API did not. The caret keeps the lower bound that actually carries meaning (a package needing a fix from its peer still refuses anything older) and drops the upper bound that never did.

  Nine entries across eight packages changed: `hardhat-deploy` (`@rocketh/node`, `rocketh`), `@rocketh/doc` (`@rocketh/node`), `@rocketh/export` (`@rocketh/node`, `rocketh`), `@rocketh/node` (`rocketh`), `@rocketh/playground` (`rocketh`), `@rocketh/test-utils` (`rocketh`), `@rocketh/verifier` (`@rocketh/node`), `@rocketh/web` (`rocketh`). Each consumes named function or type exports of its peer rather than subclassing it, checking `instanceof` against it, or sharing module-level state with it, so none of them requires a single exact peer build. `@rocketh/viem`'s `viem: ^2.45.0` is external and was already a range.

  **What this does NOT do.** Already-published versions keep the exact pins baked into their published `package.json`, and nothing can retroactively widen them. This only takes effect for versions published from this release onward. A project currently stuck on the cascade does not get unstuck by this change alone: it has to re-resolve onto releases that carry the new ranges, which in practice means upgrading the affected rocketh packages once more, after which single-package upgrades within the 0.19 line stop dragging the rest along.

  Two related exact pins are deliberately left alone here and reported separately, because both change installation rather than only the peer constraint. `hardhat-deploy` declares `@rocketh/node` and `rocketh` as regular `dependencies` as well as peers, and a regular dependency pinned exact still forces a specific build, so widening only its peer does not by itself remove `hardhat-deploy` from the cascade. `@rocketh/core` is a regular `workspace:*` dependency of nearly every package and likewise publishes exact, so packages of different vintages can pull in several copies of it.

## 0.19.18

### Patch Changes

- 7f9819e: Stop dropping a user-declared chain whose id viem does not know.

  `readConfig` builds `config.chains` from viem's chain registry and replaces the user's map with it, so a chain id outside that registry (a private network, an in-house devnet, a new rollup) was discarded entirely: not only its `info`, but its `rpcUrl`, `tags`, `deterministicDeployment`, `onUnknownSigner`, `confirmationsRequired` and every other chain-level setting. Deploying to such a chain then either fell back to placeholder chain metadata (`name: 'unknown'`, `UNKNOWN`, which `@rocketh/export` baked into frontend exports) or failed outright with `chain with id <id> has no rpc url provided nor any provider to use`, for a chain that had been declared correctly.

  User-declared ids are now merged in alongside viem's. For an id viem knows, the user's entry keeps layering over viem's metadata field by field, as before; for an id it does not, the user's entry is the whole truth and passes through untouched.

  `mergeChainConfig` (exported) now accepts `undefined` as its `defaultInfo`, meaning "viem has no entry for this id". This widens the parameter type, so existing callers are unaffected.

- 7f9819e: Remove the dead environment-injection block in `readConfig`.

  It built an environment entry for every canonical viem chain name and then threw the result away: the returned config only ever overrode `chains`, so the map was never read. It has been unwired since it was introduced, so removing it changes no behaviour.

  It is removed rather than finished because the design it implemented was rejected on purpose: an auto-injected environment carries viem's public default rpc, those endpoints go stale, and `@rocketh/export` serializes chain info into frontend builds, so a dead public endpoint ended up shipped inside a web app. The reason now lives next to the code and in `docs/adr/0010-environments-stay-explicit.md`, so that unwired code no longer reads as an oversight waiting to be completed.

- Updated dependencies [5266a61]
  - rocketh@0.19.17

## 0.19.17

### Patch Changes

- Updated dependencies [6c7aee3]
  - rocketh@0.19.16

## 0.19.16

### Patch Changes

- Updated dependencies [d41ff21]
  - rocketh@0.19.15

## 0.19.15

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/core@0.19.10
  - rocketh@0.19.14

## 0.19.14

### Patch Changes

- 0397afa: **New refusal:** the confirm prompt now fails with a clear message when stdin is not a terminal, instead of hanging. `prompts@2.4.2` against a non-TTY stdin never settles (`/dev/null` exits the process silently, an open pipe hangs for ever), which is why the text ability is already withheld without a TTY. The confirm could not take that route: nothing branches on `prompt` being present, and both call sites (the `--reset` confirmation and the gas-price confirmation, both behind `askBeforeProceeding`) read "not confirmed" as `exit()`, so silently answering would either destroy deployments nobody agreed to destroy or abort a run for a question nobody was asked. The error names the question it could not ask and points at `--skip-prompts`, which skips every confirmation.
- 9b46130: `createNodePromptExecutor().prompt` now reads the confirm answer keyed by `request.name` (as its sibling `promptText` already did) instead of a fixed `.proceed` key. A confirm named anything other than `proceed` previously read `undefined` and was treated as "do not proceed", silently exiting the run. Both current call sites pass `proceed`, so this is behaviour-identical today. An aborted confirm (Ctrl-C, where `prompts` resolves with the key absent) now reports `{proceed: false}` rather than `{proceed: undefined}`.
- 0692a33: The deploy-script EXECUTE path now builds its prompt executor per call, matching the environment-only loader, so both entry points into `@rocketh/node` decide the text capability from the stdin of the run rather than from stdin at import time. No behaviour change for the CLI or for hardhat-deploy's deploy task (a process's stdin does not become a terminal later, and both already call the same function); it matters for an embedder that imports the module and runs deployments in-process, which could previously observe one capability on the environment path and another on the execute path for the same stdin. A caller-supplied `ExecutionParams.promptExecutor` still wins over both.
- Updated dependencies [6ea32f1]
- Updated dependencies [1a583b2]
- Updated dependencies [c833bda]
  - rocketh@0.19.13
  - @rocketh/core@0.19.9

## 0.19.13

### Patch Changes

- a5db88c: Add the `'ask'` unknown-signer policy and the interactive resolver at the broadcast seam.

  `onUnknownSigner` is now `'throw' | 'ask' | 'auto'`, and `'auto'` (still the default) is CAPABILITY-AWARE: it resolves to `'ask'` where the run can ask a human for text (`env.canPromptForText()`, i.e. a `PromptExecutor` implementing `promptText`) and to `'throw'` where it cannot. Capability is a CEILING, so an explicit `'ask'` also degrades to `'throw'` without a prompt. `@rocketh/node` now supplies its `promptText` ONLY when stdin is a terminal, so a CI run (whose stdin is not) simply has no text capability and takes the throw path: it never prompts and never hangs. The gate lives in the runtime rather than in `canPromptForText()`, which stays pure method presence (ADR 0007), because `prompts` asked a question with no terminal behind it never settles and never rejects (measured in `docs/spikes/ask-policy-interactive-resolver/prompts-non-tty-behaviour.md`).

  Under `'ask'`, a transaction whose `from` is unsignable PAUSES: rocketh presents the exact transaction (the undegraded `UnknownSignerError` message), the user executes it out-of-band on their Safe and pastes the resulting transaction hash, and the run CONTINUES through the same pending-transaction pipeline a normal broadcast uses, returning a real receipt with no send RPC attempted. Because the resolver resolves instead of throwing, a multi-step governed action pauses at each unsignable step and completes in ONE run. The pasted hash is registered with the transaction-hash tracker, so gas reporting does not omit an externally-executed transaction. A hash this node has never heard of is looked up for a bounded number of rounds and then reported as NOT FOUND rather than polled for ever, and a receipt without a successful status fails loudly, naming both the transaction and the pasted hash; neither saves anything. The receipt fetched to check that is handed to the pipeline, so one pasted transaction is waited for once.

  Answering "cannot sign" (or pressing enter, aborting the prompt, or failing to paste a valid hash) degrades to the existing defer workflow: the full transaction is printed and the same `UnknownSignerError` is thrown, still caught by `catchUnknownSigner`. Signable accounts are entirely unaffected — the policy is still consulted only inside the `unsignable` branch, so `local`, `node` and `impersonated` accounts broadcast exactly as before, and a pre-signed `raw` transaction never reaches the seam. `@rocketh/unknown-signer` only gains doc-comment corrections now that `'ask'` exists.

- 9319520: Make the unknown-signer policy reachable from the shell and settable once for every chain.
  - **New CLI option on both CLIs:** `rocketh --on-unknown-signer <throw|ask|auto>` and `hardhat deploy --on-unknown-signer <throw|ask|auto>`. Previously the only run-level lever was the programmatic `ExecutionParams.onUnknownSigner`, so there was no way to say "not interactive, just this once" from a terminal. An invalid value is rejected by name rather than silently passed through, and omitting the flag leaves config in charge.
  - **Fix: `--skip-prompts` now also forces `throw`** on both CLIs. It is documented as "skip any prompts" but only ever silenced the reset and gas-price confirmations, which was harmless until the interactive resolver landed and made `'auto'` prompt by default on a TTY. It wins over an explicit `--on-unknown-signer ask`, since asking to be prompted and not prompted at once is a contradiction and not prompting is the safe half. (For hardhat-deploy this also covers an in-memory network, where `skipPrompts` is forced on and there is no Safe to execute anything on.)
  - **New top-level `onUnknownSigner` in `UserConfig`**, so a repo-wide default is one line instead of one per `chains[id]` entry. Full precedence is now run parameter (including the CLI flag) > chain config > top-level config > the built-in `'auto'`; a more specific setting always wins.

  Docs: `@rocketh/unknown-signer` is now documented primarily as an EXTENSION (spread it into `extensions` and call `catchUnknownSigner(() => …)` straight off the deploy-script environment, no `env` threading), with the curried `catchUnknownSigner(env)(…)` form shown for use outside a deploy script.

- 2797550: Carry a text-prompt CAPABILITY on the environment, on every construction path. `PromptExecutor` gains an OPTIONAL `promptText` method (returning `{value}` or `{cancelled: true}`) whose ABSENCE is the capability signal, and the prompt now rides `ExecutionParams.promptExecutor` (and its resolved form) — the same road `autoImpersonate` travels — so it reaches `createEnvironment` from the executor, from `loadEnvironmentFromStore` (the path hardhat-deploy takes, where no executor is in scope) and from the shared test harness alike. Environments expose the per-CAPABILITY predicate `env.canPromptForText()`, true only when a text prompt genuinely exists: a prompt object being present is not enough, since `@rocketh/web`'s confirm returns `{proceed: true}` without asking anyone. See `docs/adr/0007-prompt-capability-on-the-environment-not-the-executor.md`.

  `@rocketh/node` implements `promptText` (reading the answer keyed by `request.name`, as the `prompts` library returns it) and supplies its prompt on the hardhat-deploy path, so those runs carry the capability by default; a caller-supplied prompt still wins. `@rocketh/web` deliberately does not implement it. Purely additive and inert: nothing branches on the capability yet, and `onUnknownSigner` resolves and broadcasts exactly as before.

- Updated dependencies [11ab414]
- Updated dependencies [a5db88c]
- Updated dependencies [aac0ca1]
- Updated dependencies [ef4a3b0]
- Updated dependencies [9319520]
- Updated dependencies [2797550]
- Updated dependencies [43b9545]
- Updated dependencies [e20634b]
- Updated dependencies [d800333]
- Updated dependencies [01d5bfb]
  - rocketh@0.19.12
  - @rocketh/core@0.19.8

## 0.19.12

### Patch Changes

- Updated dependencies [09ea46d]
  - rocketh@0.19.11
  - @rocketh/core@0.19.7

## 0.19.11

### Patch Changes

- Updated dependencies [6456996]
  - @rocketh/core@0.19.6
  - rocketh@0.19.10

## 0.19.10

### Patch Changes

- Updated dependencies [7249888]
  - @rocketh/core@0.19.5
  - rocketh@0.19.9

## 0.19.9

### Patch Changes

- b624ef0: Fix the `repository.directory` field in package.json (was `packages/rocketh-ode`, now `packages/rocketh-node`).

## 0.19.8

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

- Updated dependencies [b2987d7]
  - @rocketh/core@0.19.4
  - rocketh@0.19.8

## 0.19.7

### Patch Changes

- Updated dependencies [034b3a7]
  - @rocketh/core@0.19.3
  - rocketh@0.19.7

## 0.19.6

### Patch Changes

- Updated dependencies [e06b151]
  - rocketh@0.19.6

## 0.19.5

### Patch Changes

- c6fa24e: add reset + make loading deployment a separate step from createEnvionment
- Updated dependencies [c6fa24e]
  - @rocketh/core@0.19.2
  - rocketh@0.19.5

## 0.19.4

### Patch Changes

- packagesWithLogsEnabled + latest deps
- Updated dependencies
  - rocketh@0.19.4
  - @rocketh/core@0.19.1

## 0.19.3

### Patch Changes

- Updated dependencies
  - rocketh@0.19.3

## 0.19.2

### Patch Changes

- Updated dependencies
  - rocketh@0.19.2

## 0.19.1

### Patch Changes

- Updated dependencies
  - rocketh@0.19.1

## 0.19.0

### Minor Changes

- autoMine

### Patch Changes

- Updated dependencies
  - rocketh@0.19.0
  - @rocketh/core@0.19.0

## 0.18.8

### Patch Changes

- environment refactor for simpler extensions
- Updated dependencies
  - @rocketh/core@0.18.4
  - rocketh@0.18.7

## 0.18.7

### Patch Changes

- Updated dependencies
  - rocketh@0.18.6

## 0.18.6

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.3
  - rocketh@0.18.5

## 0.18.5

### Patch Changes

- Updated dependencies
  - rocketh@0.18.4

## 0.18.4

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.2
  - rocketh@0.18.3

## 0.18.3

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.1
  - rocketh@0.18.2

## 0.18.2

### Patch Changes

- Updated dependencies
  - rocketh@0.18.1

## 0.18.1

### Patch Changes

- @rocketh/node add option to pass config in

## 0.18.0

### Minor Changes

- inject default chains instead of getting it at runtime

### Patch Changes

- Updated dependencies
  - rocketh@0.18.0
  - @rocketh/core@0.18.0

## 0.17.26

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.17
  - rocketh@0.17.23

## 0.17.25

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.16
  - rocketh@0.17.22

## 0.17.24

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.15
  - rocketh@0.17.21

## 0.17.23

### Patch Changes

- latest deps
- Updated dependencies
  - @rocketh/core@0.17.14
  - rocketh@0.17.20

## 0.17.22

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.13
  - rocketh@0.17.19

## 0.17.21

### Patch Changes

- add metadata to packages
- Updated dependencies
  - rocketh@0.17.18
  - @rocketh/core@0.17.12

## 0.17.20

### Patch Changes

- add licenses
- Updated dependencies
  - rocketh@0.17.17
  - @rocketh/core@0.17.11

## 0.17.19

### Patch Changes

- update deps
- Updated dependencies
  - @rocketh/core@0.17.10
  - rocketh@0.17.16

## 0.17.18

### Patch Changes

- Updated dependencies [b765457]
  - rocketh@0.17.15

## 0.17.17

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
  - rocketh@0.17.14

## 0.17.16

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.8
  - rocketh@0.17.13

## 0.17.15

### Patch Changes

- use log level 3 by default

## 0.17.14

### Patch Changes

- fix logger

## 0.17.13

### Patch Changes

- add tsx back
- Updated dependencies
  - rocketh@0.17.12

## 0.17.12

### Patch Changes

- Updated dependencies
  - rocketh@0.17.11

## 0.17.11

### Patch Changes

- ensure import order for setting up logging

## 0.17.10

### Patch Changes

- f7a81d8: refactor logging
- Updated dependencies [f7a81d8]
  - @rocketh/core@0.17.7
  - rocketh@0.17.10

## 0.17.9

### Patch Changes

- Updated dependencies
  - rocketh@0.17.9

## 0.17.8

### Patch Changes

- Updated dependencies [e737031]
- Updated dependencies [f4431ed]
  - rocketh@0.17.8
  - @rocketh/core@0.17.6

## 0.17.7

### Patch Changes

- update deps and dev deps
- Updated dependencies
  - @rocketh/core@0.17.5
  - rocketh@0.17.7

## 0.17.6

### Patch Changes

- Updated dependencies
  - rocketh@0.17.6

## 0.17.5

### Patch Changes

- Updated dependencies
  - rocketh@0.17.5

## 0.17.4

### Patch Changes

- Updated dependencies [dc5aefe]
  - rocketh@0.17.4

## 0.17.3

### Patch Changes

- Updated dependencies
  - rocketh@0.17.3

## 0.17.2

### Patch Changes

- 6642ece: reorg using @rocketh/core for utility functions and types (still reexported from rocketh)
- Updated dependencies [6642ece]
- Updated dependencies [c574413]
  - rocketh@0.17.2

## 0.17.1

### Patch Changes

- Updated dependencies
  - rocketh@0.17.1

## 0.17.0

### Minor Changes

- d67b01f: reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

### Patch Changes

- Updated dependencies [d67b01f]
  - rocketh@0.17.0

## 0.17.0-next.0

### Minor Changes

- reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

### Patch Changes

- Updated dependencies
  - rocketh@0.17.0-next.0

## 0.16.0

### Minor Changes

- add @roceth/core

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.16.0

## 0.15.15

### Patch Changes

- fix

## 0.15.14

### Patch Changes

- auto-mine + faster import by caching

## 0.15.13

### Patch Changes

- forgot to build

## 0.15.12

### Patch Changes

- only export types from eip-1193

## 0.15.11

### Patch Changes

- reexport EIP-1193 types

## 0.15.10

### Patch Changes

- latest deps

## 0.15.9

### Patch Changes

- remove unecessary spinner

## 0.15.8

### Patch Changes

- fix tx nonce fetching

## 0.15.7

### Patch Changes

- proxy: do not merge docs from proxy contract

## 0.15.6

### Patch Changes

- proxy: add checkProxyAdmin and checkABIConflict + merge abi

## 0.15.5

### Patch Changes

- forgot to build

## 0.15.4

### Patch Changes

- megaeth exception not required anymore

## 0.15.3

### Patch Changes

- fix

## 0.15.2

### Patch Changes

- defaultChainProperties

## 0.15.1

### Patch Changes

- better message

## 0.15.0

### Minor Changes

- 851378e: revamp the settings to be allowed to configure per chain as well as per target

### Patch Changes

- 8122cdb: fix
- e6de720: fork
- 1f2e044: fixes + support old hardhat-deploy
- 9d920a8: fix
- c682fd2: canonical chain names export
- 0d7e7ed: fix export
- 691d296: fixes
- cb340e2: fix
- 2b82b5b: fix
- a0fcde6: fixes
- 356f26c: executeDeployScriptsDirectly is now executeDeployScripts
- 03f2406: fixes
- 68151ae: rname target to environment
- e2dbd6f: revamp of types and resolution
- 4d1a814: fix cli
- e260c6d: fix
- feb4780: context only to be provided

## 0.15.0-testing.17

### Patch Changes

- executeDeployScriptsDirectly is now executeDeployScripts

## 0.15.0-testing.16

### Patch Changes

- fix

## 0.15.0-testing.15

### Patch Changes

- context only to be provided

## 0.15.0-testing.14

### Patch Changes

- fixes

## 0.15.0-testing.13

### Patch Changes

- rname target to environment

## 0.15.0-testing.12

### Patch Changes

- canonical chain names export

## 0.15.0-testing.11

### Patch Changes

- fork

## 0.15.0-testing.10

### Patch Changes

- fix export

## 0.15.0-testing.9

### Patch Changes

- fixes

## 0.15.0-testing.8

### Patch Changes

- fix

## 0.15.0-testing.7

### Patch Changes

- revamp of types and resolution

## 0.15.0-testing.6

### Patch Changes

- fix

## 0.15.0-testing.5

### Patch Changes

- fix

## 0.15.0-testing.4

### Patch Changes

- fixes

## 0.15.0-testing.3

### Patch Changes

- fix

## 0.15.0-testing.2

### Patch Changes

- fix cli

## 0.15.0-testing.1

### Patch Changes

- fixes + support old hardhat-deploy

## 0.15.0-testing.0

### Minor Changes

- revamp the settings to be allowed to configure per chain as well as per target

## 0.14.9

### Patch Changes

- consolidate the export format + add ability to augment chain data with custom properties

## 0.14.8

### Patch Changes

- fix

## 0.14.7

### Patch Changes

- latest deps + fix eth_feeHistory

## 0.14.6

### Patch Changes

- network name default considered memory

## 0.14.5

### Patch Changes

- allow to configure polling interval + remove confirmation field from deployment data

## 0.14.4

### Patch Changes

- revert

## 0.14.2

### Patch Changes

- also setup for loadEnvironment (used by hardhat-deploy)

## 0.14.1

### Patch Changes

- fix type

## 0.14.0

### Minor Changes

- setup for both deployScript and loadAndExecuteDeployments

## 0.13.4

### Patch Changes

- extension for loadAndExecuteDeployments

## 0.13.3

### Patch Changes

- fix waitForTransactionReceipt + handle missing earliest

## 0.13.2

### Patch Changes

- fix

## 0.13.1

### Patch Changes

- rename and allow for variable getters in env

## 0.13.0

### Minor Changes

- use env function for extended functions

## 0.12.1

### Patch Changes

- Merge branch 'feat/create3-support'

## 0.12.0

### Minor Changes

- switch to setup function

## 0.11.22

### Patch Changes

- 5bf9962: allow to pass Extra date to environment
- a76870d: signer protocols are specified via config
- de97d9c: fix
- 77c2ffd: fix
- c841f17: use hard deps
- 966bab6: fixes
- c03812e: Extra type generic
- 1148e1c: fix
- 4d37f14: remove use of global, breakinmg change

## 0.11.22-testing.8

### Patch Changes

- fix

## 0.11.22-testing.7

### Patch Changes

- Extra type generic

## 0.11.22-testing.6

### Patch Changes

- fix

## 0.11.22-testing.5

### Patch Changes

- allow to pass Extra date to environment

## 0.11.22-testing.4

### Patch Changes

- fix

## 0.11.22-testing.3

### Patch Changes

- signer protocols are specified via config

## 0.11.22-testing.2

### Patch Changes

- use hard deps

## 0.11.22-testing.1

### Patch Changes

- fixes

## 0.11.22-testing.0

### Patch Changes

- remove use of global, breakinmg change

## 0.11.21

### Patch Changes

- allow minimal deployment info for read/execute

## 0.11.20

### Patch Changes

- use file:// import so it works on windows

## 0.11.19

### Patch Changes

- fix publicInfo for networks

## 0.11.18

### Patch Changes

- fixes + add basescan

## 0.11.17

### Patch Changes

- fix

## 0.11.16

### Patch Changes

- public chain info in config

## 0.11.15

### Patch Changes

- for convenience:support bigint but stringify it

## 0.11.14

### Patch Changes

- LinkedData + remove auto-json-convertion

## 0.11.13

### Patch Changes

- fix

## 0.11.12

### Patch Changes

- fix network specifics script folder

## 0.11.11

### Patch Changes

- actual fix

## 0.11.10

### Patch Changes

- fix

## 0.11.9

### Patch Changes

- 6d4e756: allow to specific data per network
- 82f6787: allow for specific deploy scripts folder per network
- 37e6a46: fix types

## 0.11.8

### Patch Changes

- fix

## 0.11.7

### Patch Changes

- deterministicDeployment fix

## 0.11.6

### Patch Changes

- fixes

## 0.11.5

### Patch Changes

- 4426c7d: remove .json config file + support custom deterministic deployment factory

## 0.11.4

### Patch Changes

- add default tags option for network

## 0.11.3

### Patch Changes

- 2431e8f: remove the use of context

## 0.11.2

### Patch Changes

- f2959f3: display <no-name>
- 169b618: migrations
- aaba9cb: allow to not save deployment + use it for diamond unamed artifact execution
- fee5656: upgradeIndex and numDeployments tracking

## 0.11.1

### Patch Changes

- release as v0.11.1

### Major Changes

- first alpha release

## 0.10.18

### Patch Changes

- fix chains import, no default export

## 0.10.17

### Patch Changes

- hardhat3-rocketh

## 0.10.16

### Patch Changes

- use tsx

## 0.10.15

### Patch Changes

- update latest esbuil

## 0.10.14

### Patch Changes

- latest dependencies

## 0.10.13

### Patch Changes

- forgot to build

## 0.10.12

### Patch Changes

- fixes for rocketh-doc and allow memory hardhat network to be used for it

## 0.10.11

### Patch Changes

- speicfy context from executor

## 0.10.10

### Patch Changes

- unnamedAccounts

## 0.10.9

### Patch Changes

- use pkgroll and @rocketh namespace

## 0.10.8

### Patch Changes

- add ancient8 to chains + export info via rocketh-export

## 0.10.7

### Patch Changes

- export eth utils like getGasPriceEstimate

## 0.10.6

### Patch Changes

- add info about network

## 0.10.5

### Patch Changes

- fix

## 0.10.4

### Patch Changes

- can skp report and prompts

## 0.10.3

### Patch Changes

- router allow extra abi

## 0.10.2

### Patch Changes

- report gas use

## 0.10.1

### Patch Changes

- ask before proceeding option

## 0.10.0

### Minor Changes

- read config always

## 0.9.2

### Patch Changes

- can reverse lookup named abi rom address

## 0.9.1

### Patch Changes

- use latest solidity-proxy

## 0.9.0

### Minor Changes

- get throw if deployment not found, add getOrNull

## 0.8.2

### Patch Changes

- attempt fix

## 0.8.1

### Patch Changes

- remove the need to pass chain

## 0.8.0

### Minor Changes

- use latest viem + add read

## 0.7.6

### Patch Changes

- type devdoc more leniant for older solc

## 0.7.5

### Patch Changes

- type devdoc more leniant for older solc

## 0.7.4

### Patch Changes

- use eip-1193-jsonrpc-provider new name

## 0.7.3

### Patch Changes

- fix

## 0.7.2

### Patch Changes

- use .chain file and include genesisHash

## 0.7.1

### Patch Changes

- use latest eip-1193-json-provider

## 0.7.0

### Minor Changes

- latest deps minus isomorphic-unfetch

## 0.6.20

### Patch Changes

- fix message indentation

## 0.6.19

### Patch Changes

- forgot to build

## 0.6.18

### Patch Changes

- show Contract Address

## 0.6.17

### Patch Changes

- fix deterministic deployment when already deployed + showMessage

## 0.6.16

### Patch Changes

- deterministic deployment via create2 factory

## 0.6.15

### Patch Changes

- confirmations for receipt

## 0.6.14

### Patch Changes

- simplify receipt

## 0.6.13

### Patch Changes

- add receipt to deployments

## 0.6.12

### Patch Changes

- forgot to build

## 0.6.11

### Patch Changes

- log using console if Logging level

## 0.6.10

### Patch Changes

- Option to skip esbuild-register

## 0.6.9

### Patch Changes

- add bytecode and linkedData to export

## 0.6.8

### Patch Changes

- better docs

## 0.6.7

### Patch Changes

- fix types

## 0.6.6

### Patch Changes

- fix types

## 0.6.5

### Patch Changes

- add rocketh-doc

## 0.6.4

### Patch Changes

- void spinner

## 0.6.3

### Patch Changes

- let deploy script accept arguments

## 0.6.2

### Patch Changes

- fix logging

## 0.6.1

### Patch Changes

- latest update + rocketh-router

## 0.6.0

### Minor Changes

- transaction field in deployment

## 0.5.18

### Patch Changes

- add loadEnvironment

## 0.5.17

### Patch Changes

- skip tx recovery when saveDeployments=false

## 0.5.16

### Patch Changes

- return environment instead of just deployments

## 0.5.15

### Patch Changes

- forgot to pass tx info

## 0.5.14

### Patch Changes

- add tx info in all case

## 0.5.13

### Patch Changes

- fixes

## 0.5.12

### Patch Changes

- fix

## 0.5.11

### Patch Changes

- better handling of pending tx

## 0.5.10

### Patch Changes

- show deploy name

## 0.5.9

### Patch Changes

- remove some log as we can't use ora

## 0.5.8

### Patch Changes

- remove ora

## 0.5.7

### Patch Changes

- use latest ora-cjs

## 0.5.6

### Patch Changes

- forgot to build

## 0.5.5

### Patch Changes

- fix

## 0.5.4

### Patch Changes

- use ora-cjs

## 0.5.3

### Patch Changes

- add logging

## 0.5.2

### Patch Changes

- fix

## 0.5.1

### Patch Changes

- 0.5.1
