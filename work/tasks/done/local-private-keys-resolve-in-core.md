---
title: 'A private key in a named account needs no registered protocol'
slug: local-private-keys-resolve-in-core
spec: environment-accounts
blockedBy: []
covers: [4, 5, 21]
---

## What to build

Core rocketh signs with a local private key itself. A bare 64-hex key and a `privateKey:<key>` string in a named account resolve with no `signerProtocols` entry, in every runtime; a `privateKey` protocol the user registered still wins. This is the first, smallest slice of local signing in core, and it lays the module the next task derives accounts with.

One internal module of the `rocketh` package holds the signing, with static imports of the two functions it needs from `viem/accounts`, and is itself imported DYNAMICALLY, only from the branches that need a key (never `import('viem/accounts')`, whose whole namespace a bundler keeps; measurements in the spec). It gives a `signerOnly` signer answering `eth_accounts` and `eth_signTransaction`, the contract the broadcast path already uses. `viem` becomes a declared dependency of `rocketh` (part of the spec; `@rocketh/core` already ships it). The failure reason `private-key-without-protocol` is retired with its remedy text.

## Acceptance criteria

- [ ] A bare key and a `privateKey:` string each resolve with no `signerProtocols`, and their transactions leave as `eth_sendRawTransaction`, for every transaction type rocketh sends today.
- [ ] A registered `privateKey` protocol is still the one called.
- [ ] An empty or malformed key is an unresolvable account, collected with the others, its value absent from the message and from the error's `cause`.
- [ ] A check fails if the entry chunk of a browser bundle of `rocketh` starts to carry the signing code.
- [ ] `@rocketh/signer`'s `package.json` description no longer claims a mnemonic signer; `privateKey` stays exported.
- [ ] Tests through `createTestEnvironment`; docs that say registration is required are corrected; a changeset.

## Blocked by

- None: can start immediately.

## Prompt

> Goal: move private-key signing into core rocketh, lazily loaded. Read spec `environment-accounts` (Implementation Decisions), ADR 0019 and ADR 0002, `getAccount` and `resolveThroughProtocol` in `packages/rocketh/src/environment/index.ts`, `unresolvableAccounts.ts`, and `@rocketh/signer`. Keep every rule there about never printing a definition. Test at the environment, through `createTestEnvironment`.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.

## Decisions

- The built-in signer also answers `personal_sign`, `eth_sign` and `eth_signTypedData_v4`, not only what the broadcast path asks: deploy scripts reach it as `env.namedSigners.<name>.signer`, and a project that drops the registered protocol must not lose them. It signs transaction types 0x0, 0x1 and 0x2 (rocketh sends 0x0 and 0x2) and refuses others by name.
- The bundle check walks the static import graph from rocketh's entry points, because the package has no bundler and a new dependency needs approval. A one-off vite build confirmed it: secp256k1 is only in the lazy `local-signer` chunk (18.7 KB gzipped).
- `@rocketh/test-utils` still registers `@rocketh/signer`'s protocol by default; tests of the built-in one pass `signerProtocols: {privateKey: undefined}`.
- A bad key keeps the reason `signer-protocol-failed` (protocol `privateKey`), rather than a new reason.
