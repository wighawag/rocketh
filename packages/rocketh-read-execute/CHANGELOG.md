# @rocketh/deploy

## 0.25.0

### Minor Changes

- d2935e6: A call that fails on the in-process chain says where in the Solidity source, in a project compiled with forge that has `@rocketh/forge` installed: the error's stack starts with the Solidity functions the call went through, each with its file and line, and the same lines are its `solidityTrace`. When the contract gave no reason, the message ends with one (`Reason: 0x... was called and has no code`). It works for transactions, reads and gas estimates. `ast = true` in `foundry.toml` adds the names of internal functions.

  It is on by default. A call that succeeds costs nothing more, and one that fails is run twice. `createInProcessChain({solidityTrace: false})` turns it off. It needs a webevm and an evm2-wasm that have it; with older ones, and in a Hardhat project, errors are what they were.

  What finds the lines is `@rocketh/core/solidity-trace`, which no other module imports, and what reads forge's output is `@rocketh/forge/solidity-build`. `@rocketh/forge/webevm-node` gives the same to webevm-node: `webevm-node --hook @rocketh/forge/webevm-node`.

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0

## 0.24.0

### Minor Changes

- 00019c0: A `read` that reverts now says what was read and names the error, as a transaction does: `ownerOf on Registry reverted with NoSuchToken(3)`, where the node's `execution reverted` used to be all there was. An error of another contract further down the call is named too, when a deployment record declares it. It is a new `ReadRevertedError`, from `@rocketh/read-execute/errors`, with `revertReason`, the revert `data`, and what the node threw as `cause`. The error of an `execute` guard whose read reverts quotes the same words, or the node's own message where that is what `read` throws, which used to show as `[object Object]` on a node reached over HTTP.

  Code that read the `code` or the `message` of the node's error, or a test that expects `execution reverted`, now finds that error under `cause`. An error with no revert data (a bare `revert()`) is thrown unchanged, and so is the error of Hardhat's network when it already names the reason (`reverted with custom error 'NoSuchToken(3)'`), so tests of Hardhat projects see what they saw.

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0

## 0.23.7

### Patch Changes

- Updated dependencies [0aece90]
  - @rocketh/core@0.32.0

## 0.23.6

### Patch Changes

- Updated dependencies [7b5aab4]
- Updated dependencies [da56dc9]
- Updated dependencies [b2e1e96]
- Updated dependencies [f4b0fd4]
- Updated dependencies [cca70fd]
- Updated dependencies [1c68659]
  - @rocketh/core@0.31.0

## 0.23.5

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/core@0.30.0

## 0.23.4

### Patch Changes

- Updated dependencies [76c7b51]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [04fb735]
  - @rocketh/core@0.29.0

## 0.23.3

### Patch Changes

- 7bd5a02: A transaction that is mined but reverts (status 0, as on anvil or a live network) now reports its revert reason: rocketh replays it with `eth_call` at the receipt's block and decodes the revert data (a custom error with its arguments, `Error(string)`, or `Panic(uint256)` with its meaning) into the `UnsuccessfulTransactionError` message and its new `revertReason` field. When the replay cannot tell, the message says so in one line. A transaction that succeeds makes no extra request, and the replay is abandoned after 5 seconds, so a node that hangs on it cannot delay the error. `@rocketh/core` exports the `decodeRevertData` and `extractRevertData` helpers it uses, and `broadcastExecution` accepts an optional `abi`, the ABI to decode such a revert with: its errors are tried first, then those of the deployment records at the called address, then `Error(string)` and `Panic(uint256)`. `@rocketh/read-execute`'s `execute` passes the contract's ABI, so a call to a contract the environment has no record of reports its custom error too.
- Updated dependencies [7bd5a02]
  - @rocketh/core@0.28.0

## 0.23.2

### Patch Changes

- Updated dependencies [f06c255]
  - @rocketh/core@0.27.0

## 0.23.1

### Patch Changes

- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- Updated dependencies [ff0181d]
- Updated dependencies [b575172]
  - @rocketh/core@0.26.1

## 0.23.0

### Minor Changes

- 832b78c: Unknown-signer ergonomics for a Safe-owned call executed through the Safe app.

  - The called function's ABI is printed with an unsignable contract call, as one JSON line (`abi: [...]`) next to `contract:`, ready to paste into a Safe's Transaction Builder when it cannot fetch the target's ABI. `execute` takes it from the deployment it was given (for an overloaded function, the overload actually encoded) and passes it on the new optional `UnknownSignerContractCall.abi`. The thrown `UnknownSignerError`, the interactive pause and `catchUnknownSigner`'s printed block show it; `catchUnknownSigner`'s returned value is unchanged (v1's four keys) and captured transactions do not carry it.
  - The deployment named in the unknown-signer message is found without merging ABIs, so a proxy address (whose main and `_Proxy` records share functions such as `owner()`) no longer logs a "could not resolve a deployment name ... ABI conflict" warning. When several records share the address (`X` and `X_Proxy`, `X_DiamondProxy` or `X_Router`), the base name `X` is shown, deterministically whatever order the records were loaded in.
  - A pasted transaction sent to the account rocketh could not sign for is no longer accepted on that basis alone. A Safe `execTransaction` is decoded: one whose inner call is exactly the request (same `to`, `value`, `data`, operation CALL) is accepted as "the Safe executed exactly this call"; one that executed something else goes to the confirmation prompt, which says what the Safe executed instead. A transaction to the account that carries the requested calldata verbatim is still accepted (for a Safe, only inside a MultiSend DELEGATECALL or a call to the target itself; a Safe call to another contract that merely carries it, such as a timelock `schedule`, goes to confirmation); one that shows nothing of what it executed is now confirmed by the user rather than accepted silently.

### Patch Changes

- Updated dependencies [832b78c]
  - @rocketh/core@0.26.0

## 0.22.2

### Patch Changes

- Updated dependencies [2f05095]
  - @rocketh/core@0.25.1

## 0.22.1

### Patch Changes

- Updated dependencies [626ff54]
  - @rocketh/core@0.25.0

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
  - @rocketh/core@0.24.0

## 0.21.1

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [e06dd5d]
  - @rocketh/core@0.23.1

## 0.21.0

### Minor Changes

- 66fc44f: Support chains that reject EIP-1559 transactions. A chain declared with `transactionType: 'legacy'` (default `'eip1559'`) gets legacy (type 0) transactions from `deploy`, `execute` and `tx`, deterministic-deployment bootstrapping included, and any call can pass `gasPrice` or `type: 'legacy'` to send a legacy transaction. `gasPrice` combined with `maxFeePerGas` / `maxPriorityFeePerGas` is refused with a message naming both. Chains left at the default send exactly what they sent before.

### Patch Changes

- Updated dependencies [66fc44f]
  - @rocketh/core@0.23.0

## 0.20.3

### Patch Changes

- a20cad9: `execute` no longer silently drops a transaction option its type accepts. `dataSuffix` is now appended to the calldata, as viem's `writeContract` does. Options the EIP-1559 transaction rocketh sends cannot carry are refused at the call with a message saying what to do instead: the EIP-4844 blob fields (`blobs`, `blobVersionedHashes`, `kzg`, `sidecars`, `maxFeePerBlobGas`), the EIP-7702 `authorizationList`, and any `type` other than `'eip1559'`. The refusal happens before a guard is evaluated, so it does not depend on chain state. `gasPrice` is unchanged, pending support for chains without EIP-1559.
- Updated dependencies [f1301be]
  - @rocketh/core@0.22.0

## 0.20.2

### Patch Changes

- 5882523: An explicit zero `gas`, fee, `nonce` or `value` is now encoded as the 0x quantity `0x0` instead of being leaked as a bigint or silently dropped.

  These fields were guarded on truthiness, which splits badly on `0n`. `gas` used `&&`, and `&&` returns its LEFT operand when that operand is falsy, so `gas: 0n` reached the provider as the bigint `0n` on a field typed `` `0x${string}` ``: a type violation on the wire, and one a JSON-RPC transport cannot serialise. The `?:` spelling used on the other fields did not leak a type but silently DROPPED the zero, which matters most for `nonce`, where 0 is the first transaction of any fresh account, so "nonce 0" and "no nonce" are different instructions that had become indistinguishable.

  Every numeric transaction field in both packages is now guarded on `!== undefined`, which is the spelling `@rocketh/deploy` already used for `value`. An absent field is still omitted exactly as before, so only an explicit zero changes behaviour.

## 0.20.1

### Patch Changes

- Updated dependencies [4a0525e]
- Updated dependencies [2e06f01]
  - @rocketh/core@0.21.0

## 0.20.0

### Minor Changes

- 8ea2a76: `execute` guards gain `equals`, sugar over `satisfied` that compares the value the way its ABI type says the value means (`address` and `bytesN` fold case, `string` does not, a bigint never coerces against a number, arrays and tuples compare elementwise), plus `output` to select one of the read function's declared outputs by name or position. The evaluation record now reports the whole value read, the selected value and the expected one.
- 3e56ae0: A skipped guarded step now says so, on one line, through the environment's user-message channel (`env.showMessage`, the channel `catchUnknownSigner` already prints through): which step was skipped, which contract was read and how (a view function plus its arguments, or a slot plus the interpretation the word was decoded under), the value that came back, the selected output where one was selected, and the expected value where one was given. A skip is otherwise the only outcome with no trace at all, so a run whose guard is subtly wrong looked exactly like one where the work was already done. Everything reported is read off the evaluation record, so the line and the returned record cannot disagree. The path that sends stays silent: it already leaves a transaction behind.
- 468db2f: A guard that cannot produce a verdict now fails the run instead of being mistaken for "not satisfied": a read that reverts, a target that returns no data once the inherited retry is exhausted, a slot that cannot be read or decoded, and a `satisfied` predicate that throws all abort before the transaction is built, so nothing is broadcast. The failure surfaces as a `GuardEvaluationError` (new, on the `@rocketh/read-execute/errors` subpath) naming the guard, the function or slot it reads and the target it reads it on, and keeping the underlying failure whole on `cause`.
- 2bc550a: `execute` and `executeByName` accept an optional `guard`, a declared read that answers whether the call is still needed. `kind: 'call'` reads a view function on a target (another contract by default, since that is where the effect is usually observable) and judges the decoded value with `satisfied`. A satisfied guard skips the call: no transaction is built and nothing is broadcast. The evaluation record is returned on both paths, and `evaluateGuard(env)` evaluates a guard standalone without executing anything. Unguarded calls keep their exact previous signature. One type-level correction ships with this: the exported aliases `ExecuteFunction`, `ExecuteFunctionByName` and `TxFunction` said they resolved to `Promise<EIP1193DATA>`, while the implementations have always returned a receipt. They now say `Promise<EIP1193TransactionReceipt>`. Runtime behaviour is unchanged, but code annotated with those aliases rather than with `ReturnType<typeof execute>` will need updating.
- e5e14bd: Add the `storage` guard kind to `execute`: read a slot on any contract (`kind: 'storage'`, `on`, `slot`, `as`), decode the word under a declared interpretation from a closed set (`address`, `bytes32`, `uint256`, `bool`), and compare it under the same ABI-type rule a getter's return goes through. This is what expresses the commonest upgrade topology there is, where the proxy exposes no getter and the effect is observable only in its EIP-1967 implementation slot.

### Patch Changes

- Updated dependencies [6a274cb]
- Updated dependencies [d479e65]
- Updated dependencies [ef77a3d]
  - @rocketh/core@0.20.0

## 0.19.13

### Patch Changes

- ef2a3f6: Point the playground README at the documentation's new URL, and replace the six-line stub READMEs with real package documentation: what the package is for, how to wire it into `rocketh/config.ts`, a worked example, an option reference, and the gotchas that are easy to get wrong (proxy initializers running through `execute`, a diamond's facet set being declarative so a removed entry removes selectors on chain, `@rocketh/viem` writes bypassing the managed broadcast path, an empty export being an error rather than a no-op).
- 28426fe: Rewrite the npm-facing metadata so the packages are discoverable by the terms people actually search, rather than by a name they have to already know.

  Every package carried the same four keywords (`rocketh`, `ethereum`, `deployment`, `test`), which meant the scope was findable only by someone who had already heard of it. Keywords are now per-package and include the terms a search starts from: `hardhat-deploy`, `solidity`, `smart-contracts`, `evm`, `viem`, plus the specifics each package is the answer to (`create2`/`create3`, `uups`/`erc1967`/`erc173`, `eip-2535`, `etherscan`/`sourcify`, `safe`/`multisig`).

  Descriptions defined each package in terms of rocketh itself ("provide deploy function for rocketh"), which is the one thing a first-time reader on npm cannot yet resolve. They now lead with the capability and anchor it to known concepts. Also fixes a typo in `@rocketh/read-execute` ("read abd execute").

  `rocketh`'s `homepage` now points at https://rocketh.dev rather than the monorepo README.

- Updated dependencies [ef2a3f6]
- Updated dependencies [28426fe]
- Updated dependencies [e7ce24b]
  - @rocketh/core@0.19.13

## 0.19.12

### Patch Changes

- Updated dependencies [916507d]
  - @rocketh/core@0.19.12

## 0.19.11

### Patch Changes

- Updated dependencies [8547e39]
  - @rocketh/core@0.19.11

## 0.19.10

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/core@0.19.10

## 0.19.9

### Patch Changes

- 68fede3: `read`'s retry path no longer lets an ABI-conflict throw mask the decode error it is handling. `fromAddressToNamedABIOrNull` returns `null` for "no match" but THROWS `ABI conflict: ...` when two deployments registered at one address share a function selector, and the retry path calls it from inside the `AbiDecodingZeroDataError` catch. A caller reading such an address now sees the decode failure they need, not a bookkeeping complaint about ABI registration. A conflict is treated exactly like no match: the original error is rethrown.
- Updated dependencies [c833bda]
  - @rocketh/core@0.19.9

## 0.19.8

### Patch Changes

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

## 0.19.7

### Patch Changes

- Updated dependencies [09ea46d]
  - @rocketh/core@0.19.7

## 0.19.6

### Patch Changes

- Updated dependencies [6456996]
  - @rocketh/core@0.19.6

## 0.19.5

### Patch Changes

- Updated dependencies [7249888]
  - @rocketh/core@0.19.5

## 0.19.4

### Patch Changes

- Updated dependencies [b2987d7]
  - @rocketh/core@0.19.4

## 0.19.3

### Patch Changes

- 034b3a7: retry config + read-execute use it for AbiDecodingZeroDataError errors on existing deployments
- Updated dependencies [034b3a7]
  - @rocketh/core@0.19.3

## 0.19.2

### Patch Changes

- Updated dependencies [c6fa24e]
  - @rocketh/core@0.19.2

## 0.19.1

### Patch Changes

- packagesWithLogsEnabled + latest deps
- Updated dependencies
  - @rocketh/core@0.19.1

## 0.19.0

### Minor Changes

- autoMine

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.19.0

## 0.18.5

### Patch Changes

- environment refactor for simpler extensions
- Updated dependencies
  - @rocketh/core@0.18.4

## 0.18.4

### Patch Changes

- add confirmationsRequired option
- Updated dependencies
  - @rocketh/core@0.18.3

## 0.18.3

### Patch Changes

- fix(read-execute): add missing block tag to eth_call

## 0.18.2

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.2

## 0.18.1

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.1

## 0.18.0

### Minor Changes

- inject default chains instead of getting it at runtime

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.0

## 0.17.17

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.17

## 0.17.16

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.16

## 0.17.15

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.15

## 0.17.14

### Patch Changes

- latest deps
- Updated dependencies
  - @rocketh/core@0.17.14

## 0.17.13

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.13

## 0.17.12

### Patch Changes

- add metadata to packages
- Updated dependencies
  - @rocketh/core@0.17.12

## 0.17.11

### Patch Changes

- add licenses
- Updated dependencies
  - @rocketh/core@0.17.11

## 0.17.10

### Patch Changes

- update deps
- Updated dependencies
  - @rocketh/core@0.17.10

## 0.17.9

### Patch Changes

- 8ef1407: fix typos + improvements
- ef83a74: update deps
- 7c42de1: fixes types
- ce1e98f: readme
- e01378e: publish src too
- Updated dependencies [8ef1407]
- Updated dependencies [ef83a74]
- Updated dependencies [ce1e98f]
- Updated dependencies [e01378e]
  - @rocketh/core@0.17.9

## 0.17.8

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.8

## 0.17.7

### Patch Changes

- export type so viem is not needed for inference

## 0.17.6

### Patch Changes

- Updated dependencies [f7a81d8]
  - @rocketh/core@0.17.7

## 0.17.5

### Patch Changes

- Fixed typo in readByName function

## 0.17.4

### Patch Changes

- Updated dependencies [f4431ed]
  - @rocketh/core@0.17.6

## 0.17.3

### Patch Changes

- update deps and dev deps
- Updated dependencies
  - @rocketh/core@0.17.5

## 0.17.2

### Patch Changes

- b03146f: fix message + allow it everywhere

## 0.17.1

### Patch Changes

- 6642ece: reorg using @rocketh/core for utility functions and types (still reexported from rocketh)

## 0.17.0

### Minor Changes

- d67b01f: reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

## 0.17.0-next.0

### Minor Changes

- reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

## 0.16.0

### Minor Changes

- add @roceth/core

## 0.15.3

### Patch Changes

- auto-mine + faster import by caching

## 0.15.2

### Patch Changes

- latest deps

## 0.15.1

### Patch Changes

- detect no sigenr

## 0.15.0

### Patch Changes

- 691d296: fixes
- 68151ae: rname target to environment
- e2dbd6f: revamp of types and resolution
- e260c6d: fix

## 0.15.0-testing.3

### Patch Changes

- fixes

## 0.15.0-testing.2

### Patch Changes

- rname target to environment

## 0.15.0-testing.1

### Patch Changes

- fix

## 0.15.0-testing.0

### Patch Changes

- revamp of types and resolution

## 0.14.3

### Patch Changes

- fix

## 0.14.2

### Patch Changes

- latest deps + fix eth_feeHistory

## 0.14.1

### Patch Changes

- return receipt rather than txHash for execute function

## 0.14.0

### Minor Changes

- setup for both deployScript and loadAndExecuteDeployments

## 0.13.0

### Minor Changes

- use env function for extended functions

## 0.12.0

### Minor Changes

- switch to setup function

## 0.11.23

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

## 0.11.23-testing.8

### Patch Changes

- fix

## 0.11.23-testing.7

### Patch Changes

- Extra type generic

## 0.11.23-testing.6

### Patch Changes

- fix

## 0.11.23-testing.5

### Patch Changes

- allow to pass Extra date to environment

## 0.11.23-testing.4

### Patch Changes

- fix

## 0.11.23-testing.3

### Patch Changes

- signer protocols are specified via config

## 0.11.23-testing.2

### Patch Changes

- use hard deps

## 0.11.23-testing.1

### Patch Changes

- fixes

## 0.11.23-testing.0

### Patch Changes

- remove use of global, breakinmg change

## 0.11.22

### Patch Changes

- allow minimal deployment info for read/execute
- Updated dependencies
  - rocketh@0.11.21

## 0.11.21

### Patch Changes

- Updated dependencies
  - rocketh@0.11.20

## 0.11.20

### Patch Changes

- Updated dependencies
  - rocketh@0.11.19

## 0.11.19

### Patch Changes

- Updated dependencies
  - rocketh@0.11.18

## 0.11.18

### Patch Changes

- Updated dependencies
  - rocketh@0.11.17

## 0.11.17

### Patch Changes

- Updated dependencies
  - rocketh@0.11.16

## 0.11.16

### Patch Changes

- add tx function to read-execute

## 0.11.15

### Patch Changes

- Updated dependencies
  - rocketh@0.11.15

## 0.11.14

### Patch Changes

- Updated dependencies
  - rocketh@0.11.14

## 0.11.13

### Patch Changes

- Updated dependencies
  - rocketh@0.11.13

## 0.11.12

### Patch Changes

- Updated dependencies
  - rocketh@0.11.12

## 0.11.11

### Patch Changes

- Updated dependencies
  - rocketh@0.11.11

## 0.11.10

### Patch Changes

- Updated dependencies
  - rocketh@0.11.10

## 0.11.9

### Patch Changes

- Updated dependencies [6d4e756]
- Updated dependencies [82f6787]
- Updated dependencies [37e6a46]
  - rocketh@0.11.9

## 0.11.8

### Patch Changes

- Updated dependencies
  - rocketh@0.11.8

## 0.11.7

### Patch Changes

- Updated dependencies
  - rocketh@0.11.7

## 0.11.6

### Patch Changes

- fixes
- Updated dependencies
  - rocketh@0.11.6

## 0.11.5

### Patch Changes

- Updated dependencies [4426c7d]
  - rocketh@0.11.5

## 0.11.4

### Patch Changes

- Updated dependencies
  - rocketh@0.11.4

## 0.11.3

### Patch Changes

- Updated dependencies [2431e8f]
  - rocketh@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies [f2959f3]
- Updated dependencies [169b618]
- Updated dependencies [aaba9cb]
- Updated dependencies [fee5656]
  - rocketh@0.11.2

## 0.11.1

### Patch Changes

- release as v0.11.1
- Updated dependencies
  - rocketh@0.11.1

## invalid-next.2

### Patch Changes

- Updated dependencies [9a9b3c4]
  - rocketh@invalid-next.5

## invalid-next.1

### Patch Changes

- add @rocketh/read-execute
- Updated dependencies
  - rocketh@invalid-next.4

## invalid-next.3

### Patch Changes

- fix dist path
- Updated dependencies
  - rocketh@invalid-next.3

## invalid-next.2

### Patch Changes

- update deps
- Updated dependencies
  - rocketh@invalid-next.2

## invalid-next.1

### Patch Changes

- Updated dependencies
  - rocketh@invalid-next.1

## 0.17.0-next.0

### Major Changes

- first alpha release

### Patch Changes

- Updated dependencies
  - rocketh@0.17.0-next.0

## 0.10.12

### Patch Changes

- fix chains import, no default export
- Updated dependencies
  - rocketh@0.10.18

## 0.10.11

### Patch Changes

- hardhat3-rocketh
- Updated dependencies
  - rocketh@0.10.17

## 0.10.10

### Patch Changes

- export dist

## 0.10.9

### Patch Changes

- use tsx
- Updated dependencies
  - rocketh@0.10.16

## 0.10.8

### Patch Changes

- Updated dependencies
  - rocketh@0.10.15

## 0.10.7

### Patch Changes

- latest dependencies
- Updated dependencies
  - rocketh@0.10.14

## 0.10.6

### Patch Changes

- rocketh-deploy: add libraries support

## 0.10.5

### Patch Changes

- Updated dependencies
  - rocketh@0.10.13

## 0.10.4

### Patch Changes

- Updated dependencies
  - rocketh@0.10.12

## 0.10.3

### Patch Changes

- Updated dependencies
  - rocketh@0.10.11

## 0.10.2

### Patch Changes

- unnamedAccounts
- Updated dependencies
  - rocketh@0.10.10

## 0.10.1

### Patch Changes

- use pkgroll and @rocketh namespace
- Updated dependencies
  - rocketh@0.10.9
