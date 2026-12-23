---
title: 'An environment declares its local accounts, and an index means one of them'
slug: environment-declares-its-local-accounts
spec: environment-accounts
blockedBy: [local-private-keys-resolve-in-core]
covers: [1, 2, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 22]
---

## What to build

`localAccounts` on `ChainUserConfig` (`@rocketh/core`; the type change is part of the spec): a mnemonic with optional `count`, `path` and `initialIndex`, a list of private keys, or `null`. When the run's configuration declares it, index `i` is local account `i`, signed by rocketh; otherwise an index is the node's account, exactly as today.

It layers as a chain setting: `chains[<id>]`, then `overrides`, then `whenForked` on a fork, the most specific layer winning whole. On a FORK it is read from the SIMULATED network (the semantics half of `resolveExecutionParams`, not the connection half); on a dev run, from the dev run's bucket. `null` undoes a broader layer; an explicit `undefined` does not, which a plain object spread gets wrong. Secrets are typed `string | undefined` here, since `process.env.X` is; an undefined or empty one is an error, never a fallback to the node's accounts. The values must not become readable from `env`, a deployment record or an export.

## Acceptance criteria

- [ ] `deployer: 0` with the test mnemonic is `0xf39f...2266`, and `initialIndex`, `count` and `path` match Hardhat's meaning; a key list works too.
- [ ] Layering, `null`, `undefined`, a fork inheriting and `whenForked: {localAccounts: null}` opting out each have a test, including a fork whose node reports 31337.
- [ ] An index beyond the list, and an undefined, empty or invalid mnemonic or key, are collected `UnresolvableAccountsError` reasons naming the environment and the layer; no value is ever printed.
- [ ] One console notice (ADR 0009) when the node lists accounts that differ from the declared ones.
- [ ] Such accounts are recorded as `signerOnly` in captured transactions and count as signable without the node.
- [ ] With nothing declared, existing tests pass unchanged; a type test refuses a wrong shape and accepts `process.env.X` under `strict`; a changeset.

## Blocked by

- `local-private-keys-resolve-in-core`

## Prompt

> Goal: let an environment declare the accounts rocketh signs with. Read spec `environment-accounts` in full, ADRs 0014, 0019 and 0020, `CONTEXT.md` (signer, signability), `resolveExecutionParams` in `packages/rocketh/src/executor/index.ts`, `environment/chains.ts`, and `getAccount`. Derive in the lazily imported module of task `local-private-keys-resolve-in-core`. Enumerate the unresolvable-account reasons from their definition before adding to them.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
