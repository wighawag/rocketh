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

## Decisions

- **The opt-out advice depends on the declaring layer**: only `whenForked` gets its own wording. For `chains` and `overrides`, `null` in `overrides` works for live and fork runs, and the message still mentions `whenForked` for fork runs only.
- **Every key of a list is checked** as soon as one account needs an index, even keys no account uses, because an unset one is a mistake in the environment file. If no account is given by index, nothing is derived or checked.
- **Mnemonic validity follows Hardhat**: outer whitespace is trimmed and the word count is checked, but the BIP-39 word list and checksum are not. A misspelt word therefore gives other addresses, as it does in Hardhat. The configuration reference now says so.
- **`count` defaults to 10**, as the spec says. The spec calls that Hardhat's default too, but the installed Hardhat 3 declares 20, so indexes 10 to 19 need an explicit `count`.
- **"Differ" in the notice is compared index by index over the length both lists share.** The same mnemonic with another account count, or a node that also lists impersonated addresses, prints nothing. The notice appears only when an index was actually resolved to a local account.
- **Layering is its own function**, not read from the merged chain settings, because an object spread lets an explicit `undefined` erase a broader layer.
- **An address written out next to an index that names it** (`owner: '0xf39F...'` beside `deployer: 0`) no longer replaces rocketh's signer for that address. This applies to `localAccounts` only. The same order-dependent replacement still exists for `privateKey:` accounts and was left alone, since an environment without this setting must not change.
- **New reasons**: `index-beyond-local-accounts`, `empty-local-account-secret`, `invalid-local-accounts`. Their fix text comes from core, separately from `nodeAccountsFix`, so hardhat-deploy's advice about the hardhat network is not shown for them.
- **An invalid `path` is not quoted** in the error, since a phrase may have been pasted there.
- **`env.unnamedAccounts` is unchanged**: it still lists the node's accounts, and declared local accounts that no name uses are not added.
- No new ADR: ADR 0019 already covers the design.
