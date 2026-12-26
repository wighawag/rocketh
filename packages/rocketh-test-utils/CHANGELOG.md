# @rocketh/test-utils

## 0.5.11

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0
  - rocketh@0.37.0

## 0.5.10

### Patch Changes

- Updated dependencies [dd85b7d]
  - rocketh@0.36.0

## 0.5.9

### Patch Changes

- Updated dependencies [28f9518]
  - rocketh@0.35.0

## 0.5.8

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0
  - rocketh@0.34.0

## 0.5.7

### Patch Changes

- Updated dependencies [0aece90]
  - @rocketh/core@0.32.0
  - rocketh@0.33.0

## 0.5.6

### Patch Changes

- Updated dependencies [44c511f]
  - rocketh@0.32.0

## 0.5.5

### Patch Changes

- Updated dependencies [8f2906b]
  - rocketh@0.31.0

## 0.5.4

### Patch Changes

- b2e1e96: **Behaviour change: a fork run no longer signs with the keys rocketh holds.** A fork node such as anvil reports the chain id of the network it forks, so whoever runs it could broadcast the signed transactions of a rehearsal on the live network. A transaction from an account rocketh signs for (`localAccounts`, a private key, a signer protocol) is now sent by the fork node, which impersonates the account, on `--is-fork`, `HARDHAT_FORK` and `{fork}` runs alike. The address, nonce, gas and fees are the same as before, `autoImpersonate` has no say in it, and nothing changes off a fork or for the node's own accounts. When the node cannot impersonate, the run stops.

  With hardhat-deploy, a `fork` network of type `http` (written by hand, `addForkConfiguration` makes an in-process one) now needs `accounts: 'remote'` to send from such an account: with `accounts` of its own, Hardhat would sign the transaction itself, so the run stops and says so. The execution parameter `providerSigns` tells rocketh the same of any other provider.

  `environments.<name>.whenForked.signTransactions` makes rocketh sign on a fork: `{onRealChainId: 'refuse'}` refuses a fork whose chain id is not a dev one, before any secret is read, and `{onRealChainId: 'allow'}` signs whatever the id and prints a notice when it is a real one. The default is `false`, and any other value is refused (`ForkSigningRefusedError`).

  A script that sends from such an account through the provider (`@rocketh/viem`'s `getWritableContract(name, {account})`, `env.network.provider`) is refused on a fork that does not sign, even when the fork node lists the account, since it would fail on the live network. Send with `execute` or `tx`.

  In a test with `createTestEnvironment`, a fork run with an account given by key now reaches the mock node as `eth_sendTransaction` instead of `eth_sendRawTransaction`, and fails with `impersonation: 'fail'`. To keep testing what is signed, set `whenForked: {signTransactions: {onRealChainId: 'allow'}}`.

- f4b0fd4: **Breaking: a fork run is refused when its node does not confirm that it is a fork.** A run started with `--is-fork`, `HARDHAT_FORK` or a `{fork}` environment acts as the accounts of the network it simulates, so with `whenForked.rpcUrl` pointing at a live endpoint by mistake it could send real transactions. The node is now always asked (`anvil_nodeInfo`, `hardhat_metadata`), before any account is resolved or any keystore password asked for, and nothing overrides a "no": not `--skip-prompts`, not `whenForked.confirm`, and there is no question left to answer. Before, such a run asked for confirmation, and with `--skip-prompts` it went ahead. anvil and Hardhat confirm their forks, so nothing changes with them.

  A fork service whose node answers neither method can no longer be used with `--is-fork`. Declare it as an environment of its own and deploy to it as an ordinary run: it then has its own records, and impersonates only with `autoImpersonate: true`.

  The refusal is an `UnconfirmedForkError`, which `rocketh` exports with `formatUnconfirmedForkMessage`. The `rocketh` command and Hardhat print it without a stack trace. In `@rocketh/core`, the type `ConfirmationDecision` is gone: `askBeforeRun` and `askBeforeReset` are booleans. The mock node of `createTestEnvironment` confirms the fork of a fork run.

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

## 0.5.3

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/core@0.30.0
  - rocketh@0.29.1

## 0.5.2

### Patch Changes

- 1701c57: `createTestEnvironment` no longer defaults `saveDeployments` to `true` for a fork run (an `executionParams.environment` given as `{fork: ...}`): a fork run asked to save is now an error in `rocketh`, so the harness leaves a fork to core's default, which is not saving. Every other test environment still saves by default.
- Updated dependencies [1701c57]
- Updated dependencies [76c7b51]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [04fb735]
  - rocketh@0.29.0
  - @rocketh/core@0.29.0

## 0.5.1

### Patch Changes

- Updated dependencies [7bd5a02]
- Updated dependencies [9600d49]
  - rocketh@0.28.0
  - @rocketh/core@0.28.0

## 0.5.0

### Minor Changes

- f06c255: A dev reset moves the old records aside instead of deleting them (ADR 0020). When a chain's genesis changed (with `deleteDeploymentsIfDifferentGenesisHash` on), and now also when a dev run finds records made on another dev chain id (a dev node restarted with a fresh id), the records are moved to `deployments/<environment>/.previous/` (replaced on every reset) with a console notice naming the old and new ids or genesis hashes. The genesis reset used to delete them silently. A chain id change resets only when the run is a dev run, the recorded id is 31337, 1337 or an undescribed id in the local dev range, and `deleteDeploymentsIfDifferentGenesisHash` is on; every other mismatch still throws, now with a hint naming that rule.

  `DeploymentStore` gains an optional `archive(deploymentsFolder, environmentName, archiveName)` method, implemented by the `@rocketh/node` filesystem store, the `@rocketh/web` VFS store and `@rocketh/test-utils`' `createMapDeploymentStore`. A store without it falls back to deleting, and the notice says nothing was kept. `rocketh` exports `isDevNodeChainId` and `PREVIOUS_RECORDS_FOLDER`.

- 0c45f26: A dev run follows its node's chain id (ADR 0020). An environment declaring 31337 or 1337 whose node reports the other dev id, or an id in the local dev range (a dev node started with `DEV_CHAIN_ID=fresh`), now adopts the node's id without a warning and keeps the dev configuration: `chains[31337]` for an in-range id, else the declared id's entry, with `info.id` set to the node's id, whatever the runtime prefilled in `chains`. That includes the reset default: `deleteDeploymentsIfDifferentGenesisHash` is on for a dev run against an in-range id, as for 31337. An in-range id described in `chains` is a real network, and every other combination behaves as before. `rocketh` exports the predicate `isDevRun(config, declaredChainId, nodeChainId)` and `devRunConfigurationChainId`.

  `createTestEnvironment` gains `describedChainId`, the id under which it injects its default `chains` entry (defaults to `chainId`), to model a node reporting an id the config does not describe.

### Patch Changes

- Updated dependencies [f06c255]
- Updated dependencies [8e8c7e4]
- Updated dependencies [0c45f26]
- Updated dependencies [1d90278]
  - @rocketh/core@0.27.0
  - rocketh@0.27.0

## 0.4.4

### Patch Changes

- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- Updated dependencies [ff0181d]
- Updated dependencies [b575172]
  - @rocketh/core@0.26.1
  - rocketh@0.26.2

## 0.4.3

### Patch Changes

- Updated dependencies [6e2762e]
- Updated dependencies [832b78c]
  - rocketh@0.26.0
  - @rocketh/core@0.26.0

## 0.4.2

### Patch Changes

- Updated dependencies [2f05095]
  - rocketh@0.25.1
  - @rocketh/core@0.25.1

## 0.4.1

### Patch Changes

- Updated dependencies [626ff54]
  - @rocketh/core@0.25.0
  - rocketh@0.25.0

## 0.4.0

### Minor Changes

- 77d4f02: Require `eip-1193@^0.7.1`, a breaking release of the EIP-1193 types, and move to the renamed helpers `@eip-1193/jsonrpc-provider@^0.5.0` (was `eip-1193-jsonrpc-provider`) and `@eip-1193/signer@^0.4.0` (was `eip-1193-signer`).

  Provider types: every slot that takes a provider (`ExecutionParams.provider`, a chain config's `provider`, a `remote` signer, `BaseProvider`) and `env.network.provider` are now `EIP1193CoreProvider` instead of `EIP1193ProviderWithoutEvents`. Since eip-1193 0.7.0 the latter means the browser-wallet surface, so it rejected a provider typed as `EIP1193NodeProvider` or `EIP1193HttpNodeProvider` although rocketh never calls a wallet-only method. `EIP1193CoreProvider` is the set every provider serves, so a wallet, a node and an HTTP node provider are all accepted. In exchange, `env.network.provider` no longer advertises `wallet_*` methods or `eth_subscribe`: rocketh may be running against a node or over plain HTTP, where neither exists.

  What can break in your own code: the provider types rocketh exposes (such as `env.network.provider`) come from `eip-1193`, and 0.7.0 removed the `request()` catch-all overload. A call to a method that is not in the provider's method table, such as `evm_mine` or `hardhat_impersonateAccount`, used to compile silently and is now a type error; type the call against an extended table (`RequestRPC<CoreMethods & {evm_mine: {params: []; result: string}}>`), or for a genuinely dynamic call cast with `provider as unknown as EIP1193GenericRequestProvider`. `EIP1193FeeHistory.reward` is now optional and `gasUsedRatio` is `number[]`.

  Fixed: the gas-price estimate no longer crashes when `eth_feeHistory` omits `reward`, which a node does for an empty `rewardPercentiles` list. It now returns no estimates for no percentiles, and names the missing field otherwise.

### Patch Changes

- Updated dependencies [77d4f02]
- Updated dependencies [73cb641]
- Updated dependencies [5cc0bbd]
  - rocketh@0.24.0
  - @rocketh/core@0.24.0

## 0.3.4

### Patch Changes

- Updated dependencies [f001ace]
- Updated dependencies [daa5edc]
  - rocketh@0.23.0

## 0.3.3

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [5605359]
- Updated dependencies [e06dd5d]
  - rocketh@0.22.1
  - @rocketh/core@0.23.1

## 0.3.2

### Patch Changes

- Updated dependencies [66fc44f]
  - @rocketh/core@0.23.0
  - rocketh@0.22.0

## 0.3.1

### Patch Changes

- Updated dependencies [a20cad9]
- Updated dependencies [f1301be]
  - rocketh@0.21.1
  - @rocketh/core@0.22.0

## 0.3.0

### Minor Changes

- 2e06f01: A transaction hash pasted at the interactive unknown-signer prompt that this node has never heard of no longer ends the run: the question is asked again with that hash offered back as the starting value, so a truncated paste, a dropped character or an RPC that had not caught up costs an edit rather than a re-run. Pressing enter on the offered value looks for the same hash again. The re-asking is bounded and shares ONE budget of three questions per pause with the existing malformed-paste re-ask, so alternating the two cannot loop; when it runs out the transaction defers exactly as `cannot sign` does, saving nothing. `PromptExecutor.promptText` requests gain an optional `initial` (the new `TextPromptRequest` type), honoured by `@rocketh/node` through the prompt library's own initial-value support, recorded by the `@rocketh/test-utils` double, and safely ignorable elsewhere; `@rocketh/web` still supplies no text ability.

### Patch Changes

- Updated dependencies [4a0525e]
- Updated dependencies [3716c63]
- Updated dependencies [589d910]
- Updated dependencies [2e06f01]
  - @rocketh/core@0.21.0
  - rocketh@0.21.0

## 0.2.18

### Patch Changes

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

## 0.2.17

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

## 0.2.16

### Patch Changes

- Updated dependencies [916507d]
  - @rocketh/core@0.19.12
  - rocketh@0.19.19

## 0.2.15

### Patch Changes

- Updated dependencies [753705b]
- Updated dependencies [7fdb319]
- Updated dependencies [400ece3]
- Updated dependencies [ad03283]
- Updated dependencies [8547e39]
  - rocketh@0.19.18
  - @rocketh/core@0.19.11

## 0.2.14

### Patch Changes

- 42d7ff6: Publish internal peer dependencies as `^` ranges instead of exact versions.

  Every internal peer was declared `workspace:*`, which pnpm replaces at publish time with the exact version of the peer as it stood at that moment. `@rocketh/export@0.19.19` therefore shipped `peerDependencies: {"@rocketh/node": "0.19.18", "rocketh": "0.19.17"}`, and upgrading that one package forced a consumer to move `@rocketh/node`, `rocketh`, and then everything else pinning the same pair (`hardhat-deploy`, the proxy, router and verifier packages) in a single lockstep step. They are now `workspace:^`, which publishes as `^0.19.18` / `^0.19.17`, meaning `>=0.19.17 <0.20.0`: patch drift inside the 0.19 line is allowed, 0.20.0 is still refused.

  The floor is unchanged, and that is the point. An exact pin and a caret share the same lower bound; they differ only in the ceiling, and a ceiling of "exactly the version that happened to be newest when this package was published" encodes publish timing rather than a compatibility fact. `updateInternalDependencies: "patch"` re-pins these on every release, so the pinned number moved even when the peer's API did not. The caret keeps the lower bound that actually carries meaning (a package needing a fix from its peer still refuses anything older) and drops the upper bound that never did.

  Nine entries across eight packages changed: `hardhat-deploy` (`@rocketh/node`, `rocketh`), `@rocketh/doc` (`@rocketh/node`), `@rocketh/export` (`@rocketh/node`, `rocketh`), `@rocketh/node` (`rocketh`), `@rocketh/playground` (`rocketh`), `@rocketh/test-utils` (`rocketh`), `@rocketh/verifier` (`@rocketh/node`), `@rocketh/web` (`rocketh`). Each consumes named function or type exports of its peer rather than subclassing it, checking `instanceof` against it, or sharing module-level state with it, so none of them requires a single exact peer build. `@rocketh/viem`'s `viem: ^2.45.0` is external and was already a range.

  **What this does NOT do.** Already-published versions keep the exact pins baked into their published `package.json`, and nothing can retroactively widen them. This only takes effect for versions published from this release onward. A project currently stuck on the cascade does not get unstuck by this change alone: it has to re-resolve onto releases that carry the new ranges, which in practice means upgrading the affected rocketh packages once more, after which single-package upgrades within the 0.19 line stop dragging the rest along.

  Two related exact pins are deliberately left alone here and reported separately, because both change installation rather than only the peer constraint. `hardhat-deploy` declares `@rocketh/node` and `rocketh` as regular `dependencies` as well as peers, and a regular dependency pinned exact still forces a specific build, so widening only its peer does not by itself remove `hardhat-deploy` from the cascade. `@rocketh/core` is a regular `workspace:*` dependency of nearly every package and likewise publishes exact, so packages of different vintages can pull in several copies of it.

## 0.2.13

### Patch Changes

- Updated dependencies [5266a61]
  - rocketh@0.19.17

## 0.2.12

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

- Updated dependencies [6c7aee3]
  - rocketh@0.19.16

## 0.2.11

### Patch Changes

- Updated dependencies [d41ff21]
  - rocketh@0.19.15

## 0.2.10

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/core@0.19.10
  - rocketh@0.19.14

## 0.2.9

### Patch Changes

- 4904d9a: `createExampleArtifact` now varies the BYTECODE per template, not just the ABI. Templates that differed only in their ABI produced identical bytecode, so every deterministic (create2) deployment of them resolved to the SAME address: the multi-facet diamond example documented a diamond whose three differently-named facets were one contract, with three cuts pointing at one address and every assertion still green. Each template now carries a distinct `bytecode` and `deployedBytecode`. Note this CHANGES the addresses these example artifacts deploy to, so a test asserting a hard-coded create2 address for one of them will need updating.
- e34ac95: Export `createNodeHeldEnvironment`, plus `STANDARD_NAMED_ACCOUNTS` and `NODE_HELD_ACCOUNTS`: the commonest test setup there is (three named accounts declared as bare addresses, all held by the node, so everything is signable). The same fixture triple was being redeclared verbatim in `@rocketh/deploy`'s, `@rocketh/proxy`'s and `@rocketh/diamond`'s suites. It is a PRESET, not a second builder: it takes no options and returns exactly what `createTestEnvironment` returns, so anything further from the default should keep calling `createTestEnvironment` directly and say so.
- Updated dependencies [6ea32f1]
- Updated dependencies [1a583b2]
- Updated dependencies [c833bda]
  - rocketh@0.19.13
  - @rocketh/core@0.19.9

## 0.2.8

### Patch Changes

- 6b60aad: Export `createMockPromptExecutor`, a fake prompt so extension-package tests can drive the INTERACTIVE unknown-signer path (`onUnknownSigner: 'ask'`) with no TTY. It answers scripted text prompts in order — a canned transaction hash to continue the run, `'cannot sign'` to defer, `{cancelled: true}` for an aborted prompt, an `Error` for a prompt with no terminal behind it — and RECORDS every request it received (`requests`, `textRequests`), so a test can assert what the human was asked, or that nobody was asked at all. OMITTING `textAnswers` entirely returns the CAPABILITY-ABSENT shape (no `promptText` method), which is what makes `'ask'` degrade to `'throw'` (ADR 0007); passing an EMPTY array is different, giving a text-capable prompt whose script is already exhausted.

  It is injected through `createTestEnvironment`'s existing run-parameter pass-through (`executionParams.promptExecutor`); no harness option was added, and no environment is fabricated — this is a prompt double only.

- 4813523: **Breaking:** remove the legacy `createMockEnvironment` (and its `MockEnvironmentOptions` / `MockEnvironmentResult` types), a fabricated `Environment` literal that reimplemented `broadcastExecution` / `broadcastDeployment` and therefore never executed the real environment module. Migration: use `createTestEnvironment` instead, and `await` it (it is async and returns a REAL rocketh environment wired to a mock provider). `createMockProvider`, `createMockArtifact`, `createMockArtifactWithLibrary` and `createExampleArtifact` are unchanged.
- 78d9966: Add `createTestEnvironment`, an async harness that constructs a REAL rocketh environment against a mock EIP-1193 provider — so tests exercise the actual `broadcastTransaction`, account-resolution, and impersonation paths instead of a parallel fake. Also exports a Map-backed `createMapDeploymentStore` and gives the default mock receipt a per-transaction `contractAddress`.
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
- Updated dependencies [ef4a3b0]
- Updated dependencies [9319520]
- Updated dependencies [2797550]
- Updated dependencies [43b9545]
- Updated dependencies [e20634b]
- Updated dependencies [d800333]
- Updated dependencies [01d5bfb]
  - rocketh@0.19.12
  - @rocketh/core@0.19.8

## 0.2.7

### Patch Changes

- 09ea46d: Fix "cannot get signer" for named accounts declared with a private key, a signer protocol, or a checksummed address. `addressSigners` is now keyed by a lowercased address at both write sites and at the leftover-account filter, matching every reader (which already lowercased). `resolveAccountOrUndefined` now normalises like `resolveAccount`, so both resolvers agree. Address values exposed by `namedAccounts`/`unnamedAccounts` are unchanged.
- Updated dependencies [09ea46d]
  - @rocketh/core@0.19.7

## 0.2.6

### Patch Changes

- Updated dependencies [6456996]
  - @rocketh/core@0.19.6

## 0.2.5

### Patch Changes

- Updated dependencies [7249888]
  - @rocketh/core@0.19.5

## 0.2.4

### Patch Changes

- Updated dependencies [b2987d7]
  - @rocketh/core@0.19.4

## 0.2.3

### Patch Changes

- 034b3a7: retry config + read-execute use it for AbiDecodingZeroDataError errors on existing deployments
- Updated dependencies [034b3a7]
  - @rocketh/core@0.19.3

## 0.2.2

### Patch Changes

- Updated dependencies [c6fa24e]
  - @rocketh/core@0.19.2

## 0.2.1

### Patch Changes

- packagesWithLogsEnabled + latest deps
- Updated dependencies
  - @rocketh/core@0.19.1

## 0.2.0

### Minor Changes

- autoMine

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.19.0

## 0.1.4

### Patch Changes

- environment refactor for simpler extensions
- Updated dependencies
  - @rocketh/core@0.18.4

## 0.1.3

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.3

## 0.1.2

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.2

## 0.1.1

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.1

## 0.1.0

### Minor Changes

- inject default chains instead of getting it at runtime

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.0

## 0.0.10

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.17

## 0.0.9

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.16

## 0.0.8

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.15

## 0.0.7

### Patch Changes

- latest deps
- Updated dependencies
  - @rocketh/core@0.17.14

## 0.0.6

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.13

## 0.0.5

### Patch Changes

- add metadata to packages
- Updated dependencies
  - @rocketh/core@0.17.12

## 0.0.4

### Patch Changes

- add licenses
- Updated dependencies
  - @rocketh/core@0.17.11

## 0.0.3

### Patch Changes

- update deps
- Updated dependencies
  - @rocketh/core@0.17.10

## 0.0.2

### Patch Changes

- ef83a74: update deps
- ce1e98f: readme
- e01378e: publish src too
- Updated dependencies [8ef1407]
- Updated dependencies [ef83a74]
- Updated dependencies [ce1e98f]
- Updated dependencies [e01378e]
  - @rocketh/core@0.17.9
