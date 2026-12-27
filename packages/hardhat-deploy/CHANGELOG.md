# hardhat-deploy

## 2.9.5

### Patch Changes

- Updated dependencies [9a02211]
  - @rocketh/node@0.33.0

## 2.9.4

### Patch Changes

- Updated dependencies [d2935e6]
  - rocketh@0.37.0
  - @rocketh/node@0.32.0

## 2.9.3

### Patch Changes

- Updated dependencies [dd85b7d]
  - rocketh@0.36.0
  - @rocketh/node@0.31.0

## 2.9.2

### Patch Changes

- Updated dependencies [28f9518]
  - rocketh@0.35.0
  - @rocketh/node@0.30.1

## 2.9.1

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - rocketh@0.34.0
  - @rocketh/node@0.30.0

## 2.9.0

### Minor Changes

- 0aece90: `--log-events` (`logEvents` as an execution parameter) prints the events of each transaction a run sends, by name: `Registry emitted MessageChanged(user: 0x..., message: "hello")`. It is off by default, on `rocketh` and on `hardhat deploy`.

  The reason of a failed transaction now also names an error thrown by another contract further down the call, when a deployment record declares it. It used to be a selector and raw bytes.

  `createContractDecoder(contracts)`, from `@rocketh/core`, is what both use: it names calls, events and errors from the names, addresses and ABIs it is given, in a browser too. Structs and nested arrays in the arguments of an error now read `{owner: 0x..., ids: [1,2]}` where numbers used to be quoted.

### Patch Changes

- Updated dependencies [0aece90]
- Updated dependencies [7f03611]
  - rocketh@0.33.0
  - @rocketh/node@0.29.0

## 2.8.2

### Patch Changes

- Updated dependencies [44c511f]
  - rocketh@0.32.0
  - @rocketh/node@0.28.1

## 2.8.1

### Patch Changes

- Updated dependencies [8f2906b]
  - rocketh@0.31.0
  - @rocketh/node@0.28.0

## 2.8.0

### Minor Changes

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

### Patch Changes

- ec847f6: A named account given by index that cannot be resolved, because the node holds no keys, is now reported with `localAccounts` as the fix: declare the environment's accounts in `rocketh/config.ts`, with the secret as a configuration variable. The message says where the run looks the variable up. Under Hardhat, the accounts of the Hardhat network are still named as the other way.

  The documentation and the `rocketh-deploy` skill present `localAccounts` as the way to configure the accounts of a live network, and keep `privateKey:` strings and signer protocols for one account with a signer of its own.

- b26ec7a: A run stopped by the node now says why. A refusal, such as an account without funds, reaches rocketh as the node's JSON-RPC error, which is not an `Error`, and the `rocketh` command crashed with `UnhandledPromiseRejection ... "#<Object>"`. It now prints the message and the code (`Insufficient funds for gas * price + value (code -32003)`) and exits with code 1. A node that cannot be reached is reported the same way, with the endpoint redacted: the stack trace printed before showed the whole URL, its API key included.

  `hardhat deploy`, `rocketh-forge`, `rocketh-export`, `rocketh-doc` and `rocketh-verify` print anything thrown that is not an error in the same way, and `rocketh-export --verify` no longer shows the endpoint's key when the node does not answer. `rocketh` and `@rocketh/node` export the wording as `describeRpcFailure`.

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
  - @rocketh/node@0.27.0

## 2.7.1

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/node@0.26.0
  - rocketh@0.29.1

## 2.7.0

### Minor Changes

- 1701c57: **Breaking: a fork run asked to save is now an error** (ADR 0023). A combination that was accepted before now fails, before any script runs: `saveDeployments: true` with a fork input (`environment: {fork: ...}`), `rocketh -e <network> --is-fork --save-deployments` (message on stderr, exit code 1), and `hardhat deploy --save-deployments true` with `HARDHAT_FORK` (which the task used to ignore without a word; it now fails before compiling). Saving there wrote the rehearsal into the live network's own deployment records. To keep the deployments of a long-lived fork, declare it as an environment of its own (the forked chain's id, the fork node's endpoint) and deploy to it without declaring a fork. A fork run without the option still does not save, and an explicit `saveDeployments: false` is unchanged. `rocketh` exports the check as `refuseSavingAForkRun`, so an entry point can refuse at its own boundary with the same message.
- 732e5a1: `--export-all <paths>` on both `rocketh` and `hardhat deploy`: after a successful run that saved its deployments, the run writes every environment's deployments into one file, keyed by chain id then environment name, the same file `rocketh-export --all --out` writes (the extension picks the object form). It runs in the same end-of-run step as `--export`, under the same skip and failure rules; a deployments folder with no deployment anywhere is skipped with a notice. `--export` and `--export-all` may be given together. `--named-exports` is refused whenever `--export-all` is given, before the run starts. `RunExportRequest` gains `all?: boolean`, and `parseExportOption` takes `exportAll`.
- 63b44a1: `--export <paths>` and `--named-exports` on both `rocketh` and `hardhat deploy`: after a successful run that saved its deployments, the run writes this environment's export itself, the same file `rocketh-export --out` writes (the extension picks the format). Paths are validated before the run starts. The export is skipped, with a notice and the previous file untouched, after a failed run, on a fork, on a run that did not save (an in-memory network, `--save-deployments false`) and when the environment holds no deployment; an export that fails makes the command exit non-zero (`RunExportError`) once every export was attempted, saying the deployment itself was saved. No on-chain verification happens inside a run. `@rocketh/node` exports `parseExportOption`, `validateRunExportRequests`, `RunExportError` and the `export` run parameter (`RunExportRequest[]` on `NodeExecutionParams`).
- 04fb735: **Breaking: a fork run no longer asks for confirmation by default** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/per-chain-confirm-and-dev-chain-default.md`). A fork run (`rocketh --is-fork`, `HARDHAT_FORK`, or `environment: {fork}`) whose node confirms it is a fork asks neither the question before the run nor the one before `--reset`, whatever chain id the node reports. The node is asked at the confirmation gate: `anvil_nodeInfo` (anvil's `forkConfig.forkUrl`) or `hardhat_metadata` (a Hardhat node's or Hardhat's in-process engine's `forkedNetwork`); an error or a missing method counts as not confirmed. A node that confirms neither is not trusted as a fork: the run prints a line saying the run was given as a fork and the node did not confirm one, and asks both questions, whatever `whenForked.confirm` says. On a verified fork, `environments.<name>.whenForked.confirm` sets the questions (`true` restores both, an object sets each); it is the only `confirm` a fork run reads, so `chains[<forked id>].confirm` and `overrides.confirm`, which describe the live chain, do not apply. `ResolvedExecutionParams.askBeforeRun` / `askBeforeReset` are now a `ConfirmationDecision` (`boolean | 'unless-verified-fork'`). `hardhat deploy` no longer forces `--skip-prompts` on a `HARDHAT_FORK` run (it still does on a plain in-memory network), so it also no longer forces `--on-unknown-signer throw` there: the policy resolves as for any run, and a rehearsal pauses for a Safe when a terminal is attached. Pass `--skip-prompts` to get the previous behaviour; it still asks nothing and forces `throw`.

### Patch Changes

- Updated dependencies [1701c57]
- Updated dependencies [732e5a1]
- Updated dependencies [63b44a1]
- Updated dependencies [6d5e81e]
- Updated dependencies [76c7b51]
- Updated dependencies [bded2ec]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [8eb7d51]
- Updated dependencies [04fb735]
  - rocketh@0.29.0
  - @rocketh/node@0.25.0

## 2.6.0

### Minor Changes

- 5f32156: New package `@rocketh/forge`, with the `rocketh-forge` command. `rocketh-forge artifacts` generates typed artifacts from forge's `out/` (after `forge build`), the same module hardhat-deploy generates from Hardhat's artifacts. The generator they share now lives in `@rocketh/node/typed-artifacts`; hardhat-deploy's output is unchanged, byte for byte.

  hardhat-deploy now imports that generator from `@rocketh/node/typed-artifacts`, so it requires `@rocketh/node` 0.24 or newer: upgrade both together.

### Patch Changes

- Updated dependencies [5f32156]
- Updated dependencies [7bd5a02]
- Updated dependencies [9600d49]
  - @rocketh/node@0.24.0
  - rocketh@0.28.0

## 2.5.0

### Minor Changes

- 1d90278: A local dev chain id that may change on each start (ADR 0020). `rocketh` exports the convention range (`31337` followed by the seconds since 2026-01-01 UTC: `LOCAL_DEV_CHAIN_ID_RANGE_START`, `LOCAL_DEV_CHAIN_ID_RANGE_END`, `LOCAL_DEV_CHAIN_ID_EPOCH_MS`), the declared set `DECLARED_LOCAL_DEV_CHAIN_IDS` (31337, 1337), `isLocalDevChainId(id)`, `isInLocalDevChainIdRange(id)` and a pure `freshLocalDevChainId(nowMs)`, none of which reads the environment. `@rocketh/node` exports `localDevChainId()`, which reads `DEV_CHAIN_ID` (unset or empty for 31337, `31337`, `1337`, an id in the range, or `fresh`; anything else is refused unless forced with `{allowAnyId: true}`), with `LocalDevChainIdError` and `DEV_CHAIN_ID_ENV_VAR`, and installs a `rocketh-dev-chain-id` bin that prints it (`anvil --chain-id $(rocketh-dev-chain-id)`). `hardhat-deploy/helpers` re-exports `localDevChainId()`.

  Behaviour change in hardhat-deploy: the `localhost` network added by `addNetworksFromKnownList` no longer sets `chainId: 31337`, so Hardhat no longer refuses a dev node reporting another id. Every other known chain keeps its `chainId`.

### Patch Changes

- Updated dependencies [f06c255]
- Updated dependencies [8e8c7e4]
- Updated dependencies [0c45f26]
- Updated dependencies [1d90278]
  - rocketh@0.27.0
  - @rocketh/node@0.23.0

## 2.4.0

### Minor Changes

- 879c280: `hardhat-deploy init` now writes an `AGENTS.md` that tells an AI agent the rocketh skills exist and how the user can install them. It loads nothing, and the project can delete or edit it.

### Patch Changes

- 1a77db6: The comment above `@rocketh/unknown-signer` in the `hardhat-deploy init` template now describes how rocketh handles an account it cannot sign for (pause and paste the hash, defer and converge with a `guard`, or a fork rehearsal with `--write-transactions`), and presents `catchUnknownSigner` as the helper for scripts ported from hardhat-deploy v1, matching the documentation.
- 6609b99: The README links the migration skill at `https://rocketh.dev/skills/hardhat-deploy-migration/SKILL.md`, where rocketh.dev now serves it.
- 93c9c15: README: link the new "Working with an AI agent" documentation page, which lists the rocketh skills for coding agents and how to install them.
- Updated dependencies [82e0eef]
- Updated dependencies [ed820a8]
- Updated dependencies [93c9c15]
  - @rocketh/node@0.22.5
  - rocketh@0.26.3

## 2.3.0

### Minor Changes

- 57f05e2: New subpath `hardhat-deploy/extensions`, hardhat-deploy as a rocketh extension. Spread it into `extensions` (`import * as hardhatExtension from 'hardhat-deploy/extensions'`) and deploy scripts get `env.hardhatConnection`, the Hardhat network connection of the run typed `NetworkConnection | undefined`, and `env.getHardhatConnection()`, which returns it or throws when called in a run without one. Neither breaks a run that has no connection (the `rocketh` command, a test fixture that passes only a provider): the property is `undefined`, and the method only throws in the script that calls it. A fixture passes the connection with `loadAndExecuteDeploymentsFromFiles({provider: connection.provider, extra: {connection}})`. `getHardhatConnection(env)` from the package root is unchanged, apart from an error that now says where the connection comes from; it was never usable as an extension, which is what the subpath is for.

### Patch Changes

- 96471ec: `hardhat-deploy init` now works with pnpm 11. pnpm 11 stops an install at `ERR_PNPM_IGNORED_BUILDS` until each dependency's build script is allowed or denied in `pnpm-workspace.yaml`, so `init --install` (and a `pnpm install` run by hand afterwards) failed for every pnpm 11 user. The scaffolded project now ships a `pnpm-workspace.yaml` that denies the two it pulls in (esbuild and @parcel/watcher, neither of which needs its script), and `--install` no longer passes `--ignore-workspace`, which made pnpm ignore that file. The file also makes the project a workspace root of its own, which is what keeps it out of a parent workspace.
- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- de7c89a: The error a hardhat v2 project gets when it loads hardhat-deploy v2 now links https://rocketh.dev/hardhat-deploy/migration/ (what each v1 capability became, with a link to the step-by-step guide). It linked a `.html` address the site never served.
- Updated dependencies [b575172]
  - rocketh@0.26.2
  - @rocketh/node@0.22.4

## 2.2.1

### Patch Changes

- 2fbb55b: README corrections from a documentation audit against the code: `rocketh-doc --except-suffix` takes one comma-separated value; the Etherscan verifier uses Etherscan's V2 API for every chain, and Blockscout has default endpoints for common chains; `viem` is a property in a deploy script, not a function; `@rocketh/web`'s `setupEnvironment` takes a `deploymentStore` option, `loadDeploymentsFromIndexedDB` is deprecated and IndexedDB storage is not a stub; `@rocketh/proxy` forces `strictBytecodeMatch: false` on the proxy contract only; the unknown-signer policy precedence includes the top-level config; the playground's `docs:build` script and button label; and two dead links in the hardhat-deploy README. The root README, published as `rocketh`'s npm README, now lists `@rocketh/viem` and `@rocketh/playground` and requires Node.js 22 or later.
- Updated dependencies [2fbb55b]
  - rocketh@0.26.1
  - @rocketh/node@0.22.3

## 2.2.0

### Minor Changes

- 241f899: `addNetworksFromEnv` no longer gives a real network the public test mnemonic (`test test ... junk`) when neither `MNEMONIC_<network>` nor `MNEMONIC` is set. It now follows the rule `addNetworksFromKnownList` already had: only `hardhat`, `localhost`, `memory` and `test` fall back to the test mnemonic, and any other network gets no accounts, so a deploy that needs one stops and names the variable to set instead of signing with a key everyone knows. A dev node configured under another name (for example `ETH_NODE_URI_lan`) now needs its mnemonic set explicitly, such as `MNEMONIC_lan="test test test test test test test test test test test junk"`.

### Patch Changes

- 6e2762e: Named accounts that cannot be resolved are now reported in one actionable error, `UnresolvableAccountsError` (exported by `rocketh` with `formatUnresolvableAccountsMessage` and `redactEndpoint`). It names the environment, the chain id and the endpoint it asked (with any path, query string or credentials redacted), lists every account that cannot be resolved with its reason, and gives the fix for the way the run was started. The `rocketh` CLI prints it and exits with code 1, without a stack trace. hardhat-deploy reports it as a plugin error, with the hardhat-side fix: configure `accounts` for that hardhat network, for example through `MNEMONIC_<network>` with its network helpers.
- a4e96ad: The `hardhat-deploy init` template now includes `@rocketh/unknown-signer`, so `catchUnknownSigner` is available in a new project's deploy scripts without any setup.
- Updated dependencies [6e2762e]
- Updated dependencies [832b78c]
  - rocketh@0.26.0
  - @rocketh/node@0.22.3

## 2.1.1

### Patch Changes

- Updated dependencies [626ff54]
  - rocketh@0.25.0
  - @rocketh/node@0.22.1

## 2.1.0

### Minor Changes

- 5cc0bbd: Run-wide fee defaults: `--gas-price`, `--max-fee-per-gas` and `--max-priority-fee-per-gas` (in wei) on the `rocketh` CLI (which also accepts hardhat-deploy v1's `--gasprice`, `--maxfee`, `--priorityfee`) and on `hardhat deploy`, or `gasPrice` / `maxFeePerGas` / `maxPriorityFeePerGas` on `ExecutionParams`. They apply to every transaction whose call states no fee option of its own (deploy, execute, tx, and the deterministic-factory bootstrap); a run-level `gasPrice` sends legacy transactions on any chain, the EIP-1559 values send EIP-1559 even on a chain declared legacy. A run-level `gasPrice` together with an EIP-1559 value, or a value that is not a non-negative integer, is refused at startup. A run that sets none sends exactly what it sent before.

### Patch Changes

- Updated dependencies [77d4f02]
- Updated dependencies [73cb641]
- Updated dependencies [5cc0bbd]
  - rocketh@0.24.0
  - @rocketh/node@0.22.0

## 2.0.30

### Patch Changes

- Updated dependencies [f001ace]
- Updated dependencies [daa5edc]
  - rocketh@0.23.0
  - @rocketh/node@0.21.4

## 2.0.29

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [5605359]
- Updated dependencies [e06dd5d]
  - rocketh@0.22.1
  - @rocketh/node@0.21.3

## 2.0.28

### Patch Changes

- Updated dependencies [66fc44f]
  - rocketh@0.22.0
  - @rocketh/node@0.21.2

## 2.0.27

### Patch Changes

- 06d42b8: `hardhat-deploy init` now decides which template files to skip with a real gitignore matcher instead of a hand-rolled check.

  The old test was `fileName === pattern || fileName.endsWith(pattern.replace('*', ''))`, which compared BASENAMES and stripped only the FIRST `*`, with a second, differently-broken copy (`pattern.replace('/', '')`) deciding directories in `copyFolder`. Four consequences, each silent: `*.log.*` kept a stray `*` and matched nothing; `build*` was evaluated as a suffix, so it also skipped `mybuild`; `!` negations survived parsing and applied as positive skips, inverted; and anchored paths such as `src/generated` could never match a basename.

  Both copies are replaced by a documented subset of the gitignore spec (comments, `!` with last-match-wins, trailing-`/` directory rules, anchoring, `*`, `?`, `[...]`, `**`, escapes). `copyFolder` accumulates a relative path during the walk, which is what anchored patterns need, and `copyFile` no longer decides skipping at all.

  Behaviour of the shipped `templates/basic/.gitignore` is unchanged, verified end to end by scaffolding a project from the built CLI and pinned by a test, so a scaffolded project looks exactly as before. What changes is that a future edit to that template's `.gitignore` now does what it says.

- Updated dependencies [a20cad9]
- Updated dependencies [f1301be]
  - rocketh@0.21.1
  - @rocketh/node@0.21.1

## 2.0.26

### Patch Changes

- Updated dependencies [4a0525e]
- Updated dependencies [3716c63]
- Updated dependencies [589d910]
- Updated dependencies [2e06f01]
- Updated dependencies [dbd0b67]
  - rocketh@0.21.0
  - @rocketh/node@0.21.0

## 2.0.25

### Patch Changes

- f6f3049: A fork run no longer saves by default, so it cannot write into the deployment records of the network it simulates. A fork's environment NAME is the forked network's, because that is the folder it READS and reading those records is the point of forking, but the same name made saving default ON, so a rehearsal of mainnet wrote into `deployments/mainnet`. The rule now lives in core (`resolveExecutionParams`) rather than in each caller: hardhat-deploy paired its fork input with `saveDeployments: false` itself, so any second caller that forgot that argument corrupted production records silently, and that pairing has been removed now that core owns it. The term sits above BOTH default branches, including the no-provider short-circuit that answers before the environment name is looked at, since a fork driven without a provider is exactly the case a `--is-fork` flag will produce. An explicit `saveDeployments: true` still saves on a fork, because the explicit value is read before any default and "I know what I am doing, write it" has to stay expressible; there is deliberately no fork-saves-elsewhere destination. Non-fork runs are untouched, `memory`/`hardhat`/`default` and the no-provider case included, and the READ path is untouched: a fork still loads the forked network's folder and still skips the chain-identity check to do it.
- 52a8a8b: `--tags "a, b"` now selects `a` and `b`. The space a person types after a comma used to become part of the tag, producing `" b"`, which matches no script and then reports itself as "no scripts matched" rather than as a typo, so the flag appeared to work while running only half of what was asked for. Segments are now trimmed and empty ones dropped, so `a,,b` and `a,` behave sensibly too. A value that collapses to nothing (`""`, `" "`, `","`) still means NO filter rather than a filter that matches nothing, which is the case that would otherwise produce a silently do-nothing run. Both entry points parse `--tags` identically, since the rocketh CLI and the hardhat-deploy task must not disagree about what a tag is.
- Updated dependencies [f6f3049]
- Updated dependencies [ec0142f]
- Updated dependencies [359711a]
- Updated dependencies [a074103]
- Updated dependencies [6a274cb]
- Updated dependencies [d479e65]
- Updated dependencies [ef77a3d]
- Updated dependencies [54233e9]
- Updated dependencies [334b260]
- Updated dependencies [93e6ef5]
- Updated dependencies [4f7ea46]
- Updated dependencies [52a8a8b]
  - rocketh@0.20.0
  - @rocketh/node@0.20.0

## 2.0.24

### Patch Changes

- e6a3a2f: Remove the `postinstall` script. Installing this package no longer runs code in your project.

  The script existed to catch a v1 user who installed v2 by accident: it ran `hardhat --version`, read `hardhat.config.*` looking for `namedAccounts`, `require('hardhat-deploy')` and `module.exports`, printed a migration notice, and wrote a `.hardhat-deploy-v2-notice` marker file into the project root. The intent was good and the mechanism was the wrong one.

  **It executed a binary from the project's `PATH` at install time, and wrote a file into a repository, for a warning.** A dependency lifecycle script is the classic arbitrary-code-execution surface of an install, and this project's own guidance (and its own `pnpm-workspace.yaml`, which sets `strictDepBuilds` and denies every build script in the tree) is that they should be reviewed and refused by default. Shipping one meant every hardened consumer had to make a review decision about `hardhat-deploy`, and get nothing for it.

  **And for most users it never ran.** pnpm 10 does not run dependency lifecycle scripts unless the package is explicitly allowed, so the notice was silent for exactly the audience most likely to be doing a careful install. The trust cost was paid in full; the benefit was not.

  Nothing is lost that was not already covered:

  - `peerDependencies` declares `hardhat: ^3.6.0`, so installing v2 into a hardhat 2 project is reported by the package manager itself, at install time, with no code execution.
  - The CommonJS entry (`require('hardhat-deploy')`, which is what a v1 config does) still prints the migration message when it is loaded, and that check has the advantage of firing when the mistake is actually made rather than when a package is installed.
  - The migration guide is unchanged: <https://rocketh.dev/hardhat-deploy/documentation/how-to/migration-from-v1.html>

- Updated dependencies [753705b]
- Updated dependencies [7fdb319]
- Updated dependencies [400ece3]
- Updated dependencies [ad03283]
- Updated dependencies [8547e39]
  - rocketh@0.19.18
  - @rocketh/node@0.19.20

## 2.0.23

### Patch Changes

- 1fe61e3: Declare `rocketh` and `@rocketh/node` as peers only, not also as dependencies.

  `hardhat-deploy` listed both in `dependencies` AND `peerDependencies`. Because `workspace:*` publishes as an exact version, the dependency entries shipped as `rocketh@0.19.17` and `@rocketh/node@0.19.18`, and a regular dependency pinned exact is more binding than a peer: it forces that specific build regardless of what the project already has. Widening the peers to `^` therefore did not, on its own, take `hardhat-deploy` out of the lockstep upgrade it was contributing to.

  Worse, the exact dependency actively caused duplication. The documented install and the `init` template both give the user `rocketh` and `@rocketh/node` as their own direct dependencies at `^0.19.x`, so a project that had resolved to a newer patch got a SECOND, nested copy of each pinned to the older exact version, with `hardhat-deploy`'s helpers running against different module instances than the user's own deploy scripts and config.

  Peers are the correct declaration here. The user provides these: `npm install -D hardhat-deploy rocketh @rocketh/node …` is the documented install, the scaffolded template lists both, and the user's own `rocketh/config.ts`, `rocketh/deploy.ts` and `rocketh/environment.ts` import from them directly. They must resolve to one shared instance, which is exactly what a peer expresses and what a dependency does not. This also brings `hardhat-deploy` in line with the other seven packages that declare an internal peer, all of which already use devDependency plus peerDependency; `hardhat-deploy` was the only one using dependency plus peerDependency. They are now devDependencies here, so the package still builds and tests in the workspace.

  The `hardhat-deploy init` CLI and the postinstall notice are unaffected: both import only Node builtins and `commander`, so `npx hardhat-deploy init` still works standalone, before any project or peer exists.

  Anyone following the documented install or using the template already declares both and sees no change. A project that installed `hardhat-deploy` alone and relied on the transitive copy will have the peers auto-installed by npm 7+ and pnpm 8+, but package managers that do not auto-install peers (Yarn Berry) will now report them as missing and need them added explicitly.

- 5dedc2a: `hardhat-deploy init` now scaffolds `hardhat-deploy` as a `^` range rather than an exact pin.

  The `init` CLI substitutes the template's `"hardhat-deploy": "workspace:*"` sentinel for its own version when it copies the project, and it wrote that version bare. A project scaffolded by `2.0.22` therefore got `"hardhat-deploy": "2.0.22"`, pinned exactly and refusing every later patch, so it silently stayed on whichever CLI version happened to create it until someone edited the range by hand. It now writes `^2.0.22`, matching how the template already declares the rocketh packages.

  This affects newly scaffolded projects only. An existing project keeps whatever its `package.json` already says, and can widen the pin itself.

- 42d7ff6: Publish internal peer dependencies as `^` ranges instead of exact versions.

  Every internal peer was declared `workspace:*`, which pnpm replaces at publish time with the exact version of the peer as it stood at that moment. `@rocketh/export@0.19.19` therefore shipped `peerDependencies: {"@rocketh/node": "0.19.18", "rocketh": "0.19.17"}`, and upgrading that one package forced a consumer to move `@rocketh/node`, `rocketh`, and then everything else pinning the same pair (`hardhat-deploy`, the proxy, router and verifier packages) in a single lockstep step. They are now `workspace:^`, which publishes as `^0.19.18` / `^0.19.17`, meaning `>=0.19.17 <0.20.0`: patch drift inside the 0.19 line is allowed, 0.20.0 is still refused.

  The floor is unchanged, and that is the point. An exact pin and a caret share the same lower bound; they differ only in the ceiling, and a ceiling of "exactly the version that happened to be newest when this package was published" encodes publish timing rather than a compatibility fact. `updateInternalDependencies: "patch"` re-pins these on every release, so the pinned number moved even when the peer's API did not. The caret keeps the lower bound that actually carries meaning (a package needing a fix from its peer still refuses anything older) and drops the upper bound that never did.

  Nine entries across eight packages changed: `hardhat-deploy` (`@rocketh/node`, `rocketh`), `@rocketh/doc` (`@rocketh/node`), `@rocketh/export` (`@rocketh/node`, `rocketh`), `@rocketh/node` (`rocketh`), `@rocketh/playground` (`rocketh`), `@rocketh/test-utils` (`rocketh`), `@rocketh/verifier` (`@rocketh/node`), `@rocketh/web` (`rocketh`). Each consumes named function or type exports of its peer rather than subclassing it, checking `instanceof` against it, or sharing module-level state with it, so none of them requires a single exact peer build. `@rocketh/viem`'s `viem: ^2.45.0` is external and was already a range.

  **What this does NOT do.** Already-published versions keep the exact pins baked into their published `package.json`, and nothing can retroactively widen them. This only takes effect for versions published from this release onward. A project currently stuck on the cascade does not get unstuck by this change alone: it has to re-resolve onto releases that carry the new ranges, which in practice means upgrading the affected rocketh packages once more, after which single-package upgrades within the 0.19 line stop dragging the rest along.

  Two related exact pins are deliberately left alone here and reported separately, because both change installation rather than only the peer constraint. `hardhat-deploy` declares `@rocketh/node` and `rocketh` as regular `dependencies` as well as peers, and a regular dependency pinned exact still forces a specific build, so widening only its peer does not by itself remove `hardhat-deploy` from the cascade. `@rocketh/core` is a regular `workspace:*` dependency of nearly every package and likewise publishes exact, so packages of different vintages can pull in several copies of it.

- b7ffdbe: Point the `hardhat-deploy init` template at current package versions, and keep it there automatically.

  The template shipped inside `hardhat-deploy` (`templates/basic/package.json`, what `npx hardhat-deploy init` scaffolds) listed the rocketh packages at ranges nothing kept up to date, so they had drifted many patch releases behind: `rocketh` at `^0.19.4` against a published `0.19.17`, `@rocketh/proxy` at `^0.19.7` against `0.19.21`. They now name the current versions.

  Worth being precise about the impact, because it is smaller than it looks and the real risk is elsewhere. Inside one 0.x minor the drift was invisible: `^0.19.4` already resolves to the newest `0.19.x` on the registry, so scaffolded projects were getting up-to-date packages regardless. It would have stopped being invisible at the next MINOR. Once `0.20.0` or `1.0.0` ships, `^0.19.4` refuses it and every newly scaffolded project silently starts on the abandoned line, with `init` still appearing to work perfectly. That is the failure this prevents.

  `scripts/sync-template-versions.ts` now rewrites those ranges from the workspace, and it runs as part of `changeset:version`, which is the `version-script` the release workflow already invokes. The template is not a workspace member (`pnpm-workspace.yaml` covers `packages/*` and the template sits a level deeper), so neither pnpm nor changesets was maintaining it and an explicit step was needed. `pnpm sync:template:check` fails on drift if it is ever wanted as a gate.

  Ranges are written as `^<version>` rather than `latest` or `*` on purpose: the specifier ends up in the user's own `package.json` permanently, so a floating one would make their project re-resolve differently on every install forever. `^` of the just-released version gives the newest compatible package at scaffold time and a lockfile pins it after that, with no network call during `init` and a set of versions that were released together. `"hardhat-deploy": "workspace:*"` is left alone, since the `init` CLI substitutes that exact sentinel for its own version when copying the template.

- Updated dependencies [42d7ff6]
  - @rocketh/node@0.19.19

## 2.0.22

### Patch Changes

- Updated dependencies [5266a61]
- Updated dependencies [7f9819e]
- Updated dependencies [7f9819e]
  - rocketh@0.19.17
  - @rocketh/node@0.19.18

## 2.0.21

### Patch Changes

- Updated dependencies [6c7aee3]
  - rocketh@0.19.16
  - @rocketh/node@0.19.17

## 2.0.20

### Patch Changes

- Updated dependencies [d41ff21]
  - rocketh@0.19.15
  - @rocketh/node@0.19.16

## 2.0.19

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/node@0.19.15
  - rocketh@0.19.14

## 2.0.18

### Patch Changes

- Updated dependencies [6ea32f1]
- Updated dependencies [0397afa]
- Updated dependencies [9b46130]
- Updated dependencies [0692a33]
- Updated dependencies [1a583b2]
  - rocketh@0.19.13
  - @rocketh/node@0.19.14

## 2.0.17

### Patch Changes

- 9319520: Make the unknown-signer policy reachable from the shell and settable once for every chain.
  - **New CLI option on both CLIs:** `rocketh --on-unknown-signer <throw|ask|auto>` and `hardhat deploy --on-unknown-signer <throw|ask|auto>`. Previously the only run-level lever was the programmatic `ExecutionParams.onUnknownSigner`, so there was no way to say "not interactive, just this once" from a terminal. An invalid value is rejected by name rather than silently passed through, and omitting the flag leaves config in charge.
  - **Fix: `--skip-prompts` now also forces `throw`** on both CLIs. It is documented as "skip any prompts" but only ever silenced the reset and gas-price confirmations, which was harmless until the interactive resolver landed and made `'auto'` prompt by default on a TTY. It wins over an explicit `--on-unknown-signer ask`, since asking to be prompted and not prompted at once is a contradiction and not prompting is the safe half. (For hardhat-deploy this also covers an in-memory network, where `skipPrompts` is forced on and there is no Safe to execute anything on.)
  - **New top-level `onUnknownSigner` in `UserConfig`**, so a repo-wide default is one line instead of one per `chains[id]` entry. Full precedence is now run parameter (including the CLI flag) > chain config > top-level config > the built-in `'auto'`; a more specific setting always wins.

  Docs: `@rocketh/unknown-signer` is now documented primarily as an EXTENSION (spread it into `extensions` and call `catchUnknownSigner(() => …)` straight off the deploy-script environment, no `env` threading), with the curried `catchUnknownSigner(env)(…)` form shown for use outside a deploy script.

- Updated dependencies [11ab414]
- Updated dependencies [a5db88c]
- Updated dependencies [aac0ca1]
- Updated dependencies [ef4a3b0]
- Updated dependencies [9319520]
- Updated dependencies [2797550]
- Updated dependencies [43b9545]
- Updated dependencies [e20634b]
  - rocketh@0.19.12
  - @rocketh/node@0.19.13

## 2.0.16

### Patch Changes

- Updated dependencies [09ea46d]
  - rocketh@0.19.11
  - @rocketh/node@0.19.12

## 2.0.15

### Patch Changes

- ea8117b: fix export again

## 2.0.14

### Patch Changes

- aeb3389: fix export

## 2.0.13

### Patch Changes

- 7c6a434: provide hardhat-deploy v1 solidity utils

## 2.0.12

### Patch Changes

- Updated dependencies [6456996]
  - rocketh@0.19.10
  - @rocketh/node@0.19.11

## 2.0.11

### Patch Changes

- 5b5eb00: Regenerate the typed artifacts after every successful contracts build, not only after full builds. The generation was hooked on `onCleanUpArtifacts`, which hardhat only triggers when the build performs an artifact cleanup, i.e. for a full build. The `deploy` task builds with `noTests: true`, which is not a full build, so the hook never fired during a deployment: solidity was recompiled with the `production` profile and `artifacts/` was up to date, but the generated typed artifacts that the deployment scripts actually import kept the content of the last full build (typically the `default` profile, optimizer off). Deployments could therefore ship unoptimized or outright stale bytecode.

  Generation now runs from `processArtifactsAfterSuccessfulBuild`, and the deprecated `onCleanUpArtifacts` hook is no longer registered. That hook was introduced in hardhat `3.6.0`, so the `hardhat` peer dependency moves from `^3.4.5` to `^3.6.0`.

## 2.0.10

### Patch Changes

- rocketh@0.19.9
- @rocketh/node@0.19.10

## 2.0.9

### Patch Changes

- 02455dc: Move the `hardhat-deploy` package source into the rocketh monorepo (`packages/hardhat-deploy`). It is now built, versioned, and published from here via changesets, with `rocketh` and `@rocketh/node` consumed as workspace dependencies. No API changes for consumers.
- Updated dependencies [b624ef0]
  - @rocketh/node@0.19.9

## 2.0.8

### Patch Changes

- latest deps

## 2.0.7

### Patch Changes

- fix logs + latest rocketh

## 2.0.6

### Patch Changes

- add --reset + latest update

## 2.0.5

### Patch Changes

- fix template

## 2.0.4

### Patch Changes

- 19dc401: packagesWithLogsEnabled

## 2.0.3

### Patch Changes

- e6823ad: compile with build-profile = "production" by default

## 2.0.2

### Patch Changes

- fix: dash characters in generated export names

## 2.0.1

### Patch Changes

- use zod 3 to ensure compatibility with hardhat

## 2.0.0

### Patch Changes

- 5fa4f8c: template init
- f7879a5: latest deps
- 5640f60: force the type for artifact so typescript does not need to infer (which cause issue on large artifact files)
- 87d94b0: update deps
- 2f1b2dd: option to not default on test mnemonic
- 03ce716: ensure metadata source is inlined
- ca222c5: use latest rocketh breaking changes
- 11753ee: rocketh v 0.15.0
- ad30f52: fix
- 290af75: latest rocketh
- cdd83db: fix windows
- 806d571: fix
- 333a5b2: auto impersonate on edr node
- 0ad6026: We transform dash into underscore as dash are not supported everywhwre in env var names
- ac6ab32: dependencies cleanup
- 56722fc: use latest deps
- cd2723b: latest rocketh
- d93b262: latest deps
- 9726486: latest rocketh
- 3de1c5f: use rocketh 0.11.x
- 342e21a: use RPC set via env variable or secret
- 9b19170: change config + upgrade to latest hardhat
- 22cd6a9: use latest rocketh
- 6e3c40d: update README
- adbe641: generate types too if ts output is chosen
- cda6a68: use log level 3 by default
- 1836c0f: latest deps
- 92c058b: fix
- ca30ae5: update deps
- 0ec29c9: update to latest hardhat
- 347c4e0: hardhat@3.0.0-next.2
- 63e0d5b: latest rocketh
- 9a2286b: fix postinstall
- 2e59725: generate abi value too
- 07ceeb7: latest rocketh
- 0805d80: add --tags
- 415ea5f: latest rocketh
- b0988a4: update rocketh + fix peer deps
- 45f5339: allow to add non edr network
- af4e6b7: fix
- 51ba855: update latest hardhat v3
- 875a4ba: latest rocketh
- 5a2265d: latest deps
- 099ca58: latets rocketh
- 77fdd83: hardhat v2 detector
- fd69fb1: latest deps
- d787f74: better org for generated artifacts
- 7defe0a: ci fix
- 661de7c: fixes + docs
- 3a06352: fix
- 62c56e2: fix logger
- 36e44b4: update latest rocketh
- 3b81c82: use latest rocketh
- 874b01d: use hardhat 3.0.0
- d93918d: use latest rocketh
- 147005d: latest rocketh + hardhat
- 7ddad15: better type generator for artifact and Abi + allow to provide hre connection manually when using loadEnvironmentFromHardhat
- ad2ecb6: fix: update type gen
- 1dfe4a4: update deps
- 23186a8: fix + add polling-interval and report-gas-used option
- 617337e: detect op chains
- 50bbc8c: u[pdate rocketh
- 771fb4c: latest rocketh with network specific data
- 0cdaca5: do not generate artifacts with empty bytecode
- 64188cd: forgot to build?
- 3cfb3b8: fix postinstall
- 13e536b: update rocketh latest
- 8a8254d: latest hardhat
- 6eeaa97: fix
- e1b2f6d: update rocketh
- b811936: fix typing
- c0cb4a3: fix : was not reading generateTypedArtifacts config
- 0d13e39: fix
- d130dea: fix
- 6f2d245: use latest rocketh
- 099f263: use latest rocketh
- 6f10af7: hardhat-deploy-for-hardhat-v2

## 2.0.0-next.80

### Patch Changes

- fix + add polling-interval and report-gas-used option

## 2.0.0-next.79

### Patch Changes

- latets rocketh

## 2.0.0-next.78

### Patch Changes

- latest deps

## 2.0.0-next.77

### Patch Changes

- 0cdaca5: do not generate artifacts with empty bytecode
- b811936: fix typing

## 2.0.0-next.76

### Patch Changes

- use latest rocketh

## 2.0.0-next.75

### Patch Changes

- latest rocketh + hardhat

## 2.0.0-next.74

### Patch Changes

- generate abi value too

## 2.0.0-next.73

### Patch Changes

- latest deps

## 2.0.0-next.72

### Patch Changes

- auto impersonate on edr node

## 2.0.0-next.71

### Patch Changes

- ac6ab32: dependencies cleanup

## 2.0.0-next.70

### Patch Changes

- fix postinstall

## 2.0.0-next.69

### Patch Changes

- fix postinstall

## 2.0.0-next.68

### Patch Changes

- hardhat v2 detector

## 2.0.0-next.67

### Patch Changes

- latest deps

## 2.0.0-next.66

### Patch Changes

- ci fix

## 2.0.0-next.65

### Patch Changes

- fix

## 2.0.0-next.64

### Patch Changes

- update deps

## 2.0.0-next.63

### Patch Changes

- update README

## 2.0.0-next.62

### Patch Changes

- template init

## 2.0.0-next.61

### Patch Changes

- force the type for artifact so typescript does not need to infer (which cause issue on large artifact files)

## 2.0.0-next.60

### Patch Changes

- use log level 3 by default

## 2.0.0-next.59

### Patch Changes

- fix logger

## 2.0.0-next.58

### Patch Changes

- 56722fc: use latest deps

## 2.0.0-next.57

### Patch Changes

- fix : was not reading generateTypedArtifacts config

## 2.0.0-next.56

### Patch Changes

- update rocketh + fix peer deps

## 2.0.0-next.55

### Patch Changes

- latest rocketh

## 2.0.0-next.54

### Patch Changes

- update latest rocketh

## 2.0.0-next.53

### Patch Changes

- latest deps

## 2.0.0-next.52

### Patch Changes

- forgot to build?

## 2.0.0-next.52

### Patch Changes

- fixes + docs

## 2.0.0-next.51

### Patch Changes

- We transform dash into underscore as dash are not supported everywhwre in env var names

## 2.0.0-next.50

### Patch Changes

- detect op chains

## 2.0.0-next.49

### Patch Changes

- option to not default on test mnemonic

## 2.0.0-next.48

### Patch Changes

- fix

## 2.0.0-next.47

### Patch Changes

- use RPC set via env variable or secret

## 2.0.0-next.46

### Patch Changes

- rocketh v 0.15.0

## 2.0.0-next.45

### Patch Changes

- fix

## 2.0.0-next.44

### Patch Changes

- better org for generated artifacts

## 2.0.0-next.43

### Patch Changes

- fix

## 2.0.0-next.42

### Patch Changes

- better type generator for artifact and Abi + allow to provide hre connection manually when using loadEnvironmentFromHardhat

## 2.0.0-next.41

### Patch Changes

- allow to add non edr network

## 2.0.0-next.40

### Patch Changes

- latest rocketh

## 2.0.0-next.39

### Patch Changes

- fix

## 2.0.0-next.38

### Patch Changes

- latest deps

## 2.0.0-next.37

### Patch Changes

- use latest rocketh

## 2.0.0-next.36

### Patch Changes

- use latest rocketh

## 2.0.0-next.35

### Patch Changes

- use latest rocketh

## 2.0.0-next.34

### Patch Changes

- use latest rocketh breaking changes

## 2.0.0-next.33

### Patch Changes

- update deps

## 2.0.0-next.32

### Patch Changes

- use hardhat 3.0.0

## 2.0.0-next.31

### Patch Changes

- fix: update type gen

## 2.0.0-next.30

### Patch Changes

- latest hardhat

## 2.0.0-next.29

### Patch Changes

- update latest hardhat v3

## 2.0.0-next.28

### Patch Changes

- change config + upgrade to latest hardhat

## 2.0.0-next.27

### Patch Changes

- fix windows

## 2.0.0-next.26

### Patch Changes

- update to latest hardhat

## 2.0.0-next.25

### Patch Changes

- add --tags

## 2.0.0-next.24

### Patch Changes

- update deps

## 2.0.0-next.23

### Patch Changes

- hardhat-deploy-for-hardhat-v2

## 2.0.0-next.22

### Patch Changes

- latest rocketh

## 2.0.0-next.21

### Patch Changes

- latest rocketh

## 2.0.0-next.20

### Patch Changes

- fix

## 2.0.0-next.19

### Patch Changes

- latest rocketh with network specific data

## 2.0.0-next.18

### Patch Changes

- hardhat@3.0.0-next.2

## 2.0.0-next.17

### Patch Changes

- u[pdate rocketh

## 2.0.0-next.16

### Patch Changes

- fix

## 2.0.0-next.15

### Patch Changes

- latest rocketh

## 2.0.0-next.14

### Patch Changes

- adbe641: generate types too if ts output is chosen
- d93918d: use latest rocketh

## 2.0.0-next.13

### Patch Changes

- use rocketh 0.11.x

## 2.0.0-next.12

### Patch Changes

- latest rocketh

## 2.0.0-next.11

### Patch Changes

- latest rocketh

## 2.0.0-next.10

### Patch Changes

- ensure metadata source is inlined

## 2.0.0-next.9

### Patch Changes

- fix

## 2.0.0-next.8

### Patch Changes

- update rocketh

## 2.0.0-next.7

### Patch Changes

- update rocketh latest
