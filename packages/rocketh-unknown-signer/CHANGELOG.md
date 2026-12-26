# @rocketh/unknown-signer

## 0.20.11

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0

## 0.20.10

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0

## 0.20.9

### Patch Changes

- Updated dependencies [0aece90]
  - @rocketh/core@0.32.0

## 0.20.8

### Patch Changes

- Updated dependencies [7b5aab4]
- Updated dependencies [da56dc9]
- Updated dependencies [b2e1e96]
- Updated dependencies [f4b0fd4]
- Updated dependencies [cca70fd]
- Updated dependencies [1c68659]
  - @rocketh/core@0.31.0

## 0.20.7

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/core@0.30.0

## 0.20.6

### Patch Changes

- Updated dependencies [76c7b51]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [04fb735]
  - @rocketh/core@0.29.0

## 0.20.5

### Patch Changes

- Updated dependencies [7bd5a02]
  - @rocketh/core@0.28.0

## 0.20.4

### Patch Changes

- Updated dependencies [f06c255]
  - @rocketh/core@0.27.0

## 0.20.3

### Patch Changes

- 2f7862c: Document `catchUnknownSigner` as the helper for scripts ported from hardhat-deploy v1, and lead the README with rocketh's own handling of unsignable accounts and `withUnknownSignerPolicy`. No behaviour change.
- 7beac19: The README links ADR 0016, the stability promise for the 0.x line: the surface it lists (`catchUnknownSigner`, `withUnknownSignerPolicy`, their types, `UnknownSignerError`, the policies and the CLI flags) is not removed, renamed or given a different meaning in any 0.x release.

## 0.20.2

### Patch Changes

- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- Updated dependencies [ff0181d]
- Updated dependencies [b575172]
  - @rocketh/core@0.26.1

## 0.20.1

### Patch Changes

- 2fbb55b: README corrections from a documentation audit against the code: `rocketh-doc --except-suffix` takes one comma-separated value; the Etherscan verifier uses Etherscan's V2 API for every chain, and Blockscout has default endpoints for common chains; `viem` is a property in a deploy script, not a function; `@rocketh/web`'s `setupEnvironment` takes a `deploymentStore` option, `loadDeploymentsFromIndexedDB` is deprecated and IndexedDB storage is not a stub; `@rocketh/proxy` forces `strictBytecodeMatch: false` on the proxy contract only; the unknown-signer policy precedence includes the top-level config; the playground's `docs:build` script and button label; and two dead links in the hardhat-deploy README. The root README, published as `rocketh`'s npm README, now lists `@rocketh/viem` and `@rocketh/playground` and requires Node.js 22 or later.

## 0.20.0

### Minor Changes

- 832b78c: Unknown-signer ergonomics for a Safe-owned call executed through the Safe app.

  - The called function's ABI is printed with an unsignable contract call, as one JSON line (`abi: [...]`) next to `contract:`, ready to paste into a Safe's Transaction Builder when it cannot fetch the target's ABI. `execute` takes it from the deployment it was given (for an overloaded function, the overload actually encoded) and passes it on the new optional `UnknownSignerContractCall.abi`. The thrown `UnknownSignerError`, the interactive pause and `catchUnknownSigner`'s printed block show it; `catchUnknownSigner`'s returned value is unchanged (v1's four keys) and captured transactions do not carry it.
  - The deployment named in the unknown-signer message is found without merging ABIs, so a proxy address (whose main and `_Proxy` records share functions such as `owner()`) no longer logs a "could not resolve a deployment name ... ABI conflict" warning. When several records share the address (`X` and `X_Proxy`, `X_DiamondProxy` or `X_Router`), the base name `X` is shown, deterministically whatever order the records were loaded in.
  - A pasted transaction sent to the account rocketh could not sign for is no longer accepted on that basis alone. A Safe `execTransaction` is decoded: one whose inner call is exactly the request (same `to`, `value`, `data`, operation CALL) is accepted as "the Safe executed exactly this call"; one that executed something else goes to the confirmation prompt, which says what the Safe executed instead. A transaction to the account that carries the requested calldata verbatim is still accepted (for a Safe, only inside a MultiSend DELEGATECALL or a call to the target itself; a Safe call to another contract that merely carries it, such as a timelock `schedule`, goes to confirmation); one that shows nothing of what it executed is now confirmed by the user rather than accepted silently.

### Patch Changes

- 6f2dd28: The README states the stability promise: the unknown-signer surface (`catchUnknownSigner` and its return value, `withUnknownSignerPolicy`, `UnknownSignerError` and its data, the policies and the CLI flags) is frozen for the whole 0.x line, as recorded in ADR 0016.
- Updated dependencies [832b78c]
  - @rocketh/core@0.26.0

## 0.19.14

### Patch Changes

- Updated dependencies [2f05095]
  - @rocketh/core@0.25.1

## 0.19.13

### Patch Changes

- Updated dependencies [626ff54]
  - @rocketh/core@0.25.0

## 0.19.12

### Patch Changes

- Updated dependencies [77d4f02]
- Updated dependencies [73cb641]
- Updated dependencies [5cc0bbd]
  - @rocketh/core@0.24.0

## 0.19.11

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [e06dd5d]
  - @rocketh/core@0.23.1

## 0.19.10

### Patch Changes

- Updated dependencies [66fc44f]
  - @rocketh/core@0.23.0

## 0.19.9

### Patch Changes

- Updated dependencies [f1301be]
  - @rocketh/core@0.22.0

## 0.19.8

### Patch Changes

- Updated dependencies [4a0525e]
- Updated dependencies [2e06f01]
  - @rocketh/core@0.21.0

## 0.19.7

### Patch Changes

- Updated dependencies [6a274cb]
- Updated dependencies [d479e65]
- Updated dependencies [ef77a3d]
  - @rocketh/core@0.20.0

## 0.19.6

### Patch Changes

- 28426fe: Rewrite the npm-facing metadata so the packages are discoverable by the terms people actually search, rather than by a name they have to already know.

  Every package carried the same four keywords (`rocketh`, `ethereum`, `deployment`, `test`), which meant the scope was findable only by someone who had already heard of it. Keywords are now per-package and include the terms a search starts from: `hardhat-deploy`, `solidity`, `smart-contracts`, `evm`, `viem`, plus the specifics each package is the answer to (`create2`/`create3`, `uups`/`erc1967`/`erc173`, `eip-2535`, `etherscan`/`sourcify`, `safe`/`multisig`).

  Descriptions defined each package in terms of rocketh itself ("provide deploy function for rocketh"), which is the one thing a first-time reader on npm cannot yet resolve. They now lead with the capability and anchor it to known concepts. Also fixes a typo in `@rocketh/read-execute` ("read abd execute").

  `rocketh`'s `homepage` now points at https://rocketh.dev rather than the monorepo README.

- Updated dependencies [ef2a3f6]
- Updated dependencies [28426fe]
- Updated dependencies [e7ce24b]
  - @rocketh/core@0.19.13

## 0.19.5

### Patch Changes

- Updated dependencies [916507d]
  - @rocketh/core@0.19.12

## 0.19.4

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

- Updated dependencies [8547e39]
  - @rocketh/core@0.19.11

## 0.19.3

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/core@0.19.10

## 0.19.2

### Patch Changes

- Updated dependencies [c833bda]
  - @rocketh/core@0.19.9

## 0.19.1

### Patch Changes

- a5db88c: Add the `'ask'` unknown-signer policy and the interactive resolver at the broadcast seam.

  `onUnknownSigner` is now `'throw' | 'ask' | 'auto'`, and `'auto'` (still the default) is CAPABILITY-AWARE: it resolves to `'ask'` where the run can ask a human for text (`env.canPromptForText()`, i.e. a `PromptExecutor` implementing `promptText`) and to `'throw'` where it cannot. Capability is a CEILING, so an explicit `'ask'` also degrades to `'throw'` without a prompt. `@rocketh/node` now supplies its `promptText` ONLY when stdin is a terminal, so a CI run (whose stdin is not) simply has no text capability and takes the throw path: it never prompts and never hangs. The gate lives in the runtime rather than in `canPromptForText()`, which stays pure method presence (ADR 0007), because `prompts` asked a question with no terminal behind it never settles and never rejects (measured in `docs/spikes/ask-policy-interactive-resolver/prompts-non-tty-behaviour.md`).

  Under `'ask'`, a transaction whose `from` is unsignable PAUSES: rocketh presents the exact transaction (the undegraded `UnknownSignerError` message), the user executes it out-of-band on their Safe and pastes the resulting transaction hash, and the run CONTINUES through the same pending-transaction pipeline a normal broadcast uses, returning a real receipt with no send RPC attempted. Because the resolver resolves instead of throwing, a multi-step governed action pauses at each unsignable step and completes in ONE run. The pasted hash is registered with the transaction-hash tracker, so gas reporting does not omit an externally-executed transaction. A hash this node has never heard of is looked up for a bounded number of rounds and then reported as NOT FOUND rather than polled for ever, and a receipt without a successful status fails loudly, naming both the transaction and the pasted hash; neither saves anything. The receipt fetched to check that is handed to the pipeline, so one pasted transaction is waited for once.

  Answering "cannot sign" (or pressing enter, aborting the prompt, or failing to paste a valid hash) degrades to the existing defer workflow: the full transaction is printed and the same `UnknownSignerError` is thrown, still caught by `catchUnknownSigner`. Signable accounts are entirely unaffected — the policy is still consulted only inside the `unsignable` branch, so `local`, `node` and `impersonated` accounts broadcast exactly as before, and a pre-signed `raw` transaction never reaches the seam. `@rocketh/unknown-signer` only gains doc-comment corrections now that `'ask'` exists.

- 82ef614: Add `withUnknownSignerPolicy`, a PER-CALL override of the unknown-signer policy.

  `withUnknownSignerPolicy(env)('ask', () => execute(...))` runs one action under the policy you name, overriding the run-level `onUnknownSigner` (itself resolved as run parameter > chain config > the default `'auto'`). It is the SAME policy frame `catchUnknownSigner` pushes, so precedence stays one rule — innermost override, then the run parameter, then the chain config, then the default — and the frame is popped in a `finally`, so an action that throws (the deferral itself does) cannot strand it on the stack. The action is a thunk for the same reason `catchUnknownSigner`'s is: a promise has already started before the frame could be pushed, so the override would silently not apply. It returns whatever the action returned and propagates whatever it threw, so wrapping it in `catchUnknownSigner` still defers.

  CAPABILITY IS A CEILING, NOT A DEFAULT: an overridden `'ask'` degrades to `'throw'` wherever the run cannot ask a human for text (CI, a non-TTY shell, the browser), so a script that hardcodes the override still runs un-hangable in CI. And since it is the same frame, it is read only inside the seam's `unsignable` branch: a `local`, `node` or `impersonated` account broadcasts identically inside the scope, and a pre-signed `raw` transaction never reaches the seam at all.

  `catchUnknownSigner` is unchanged in behaviour (it now shares the one push/pop site) and its deferral guarantee is finally ASSERTABLE: under an ambient `'ask'` with a working prompt, a wrapped action takes the throw path without the prompt being consulted at all, and the printed deferral message is byte-for-byte the one an ambient `'throw'` produces. The core slice could not test this, because both of its policy values resolved to `'throw'`.

- 4383bb6: New package `@rocketh/unknown-signer`, providing the hardhat-deploy v1 `catchUnknownSigner` helper as a curried rocketh extension: `catchUnknownSigner(env)(action, options?)` runs the action with a `{policy: 'throw'}` unknown-signer frame pushed for its duration, catches the `UnknownSignerError` the broadcast seam throws for an unsignable `from`, prints the transaction to execute out-of-band, and returns `{from, to, value, data}` (or `null` when the action succeeded). Return parity with v1 is exact: every key is present even when `undefined`, `value` is a string, and `contract` is never returned. Nothing is persisted — idempotency is on-chain-state-driven, as in v1.

  One deliberate divergence from v1: the action is a THUNK only (`() => execute(...)`), not `Promise | thunk`. A promise has already started executing before the wrapper can establish its policy scope, so accepting one would silently do nothing. The v1 promise form is a compile error, and a JavaScript caller gets a runtime error naming the fix.

  The pushed frame forces `throw` over the interactive `ask` policy that ships later; it NEVER overrides impersonation. An account the node can sign for, including an impersonated one, still broadcasts inside a `catchUnknownSigner` block (ADR 0006).

  `UnknownSignerError` is re-exported from the `@rocketh/unknown-signer/errors` subpath rather than the package root, because every runtime export of an extension package is called as `value(env)` when the package is spread into `extensions`.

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
