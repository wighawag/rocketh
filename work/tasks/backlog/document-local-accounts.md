---
title: 'Document localAccounts as the way to configure live-network accounts'
slug: document-local-accounts
blockedBy: [hardhat-deploy-honours-local-accounts]
covers: []
---

## What to build

The docs present one way to give a live network its accounts: `localAccounts`, with the secret as a configuration variable, and an index. Per-account `privateKey:` strings and signer protocols become the special case (a hardware wallet, a KMS).

Pages: named accounts (first paragraph: named `accounts` against `localAccounts`), environments, fork runs (a rehearsal signs with the production keys unless it opts out, and may ask for the keystore password), the configuration reference, the Foundry page (its keystore limit stays until task `foundry-keystore-signer-protocol`), hardhat-deploy's networks and migration pages, the `rocketh-deploy` skill, and the `index` sense in `CONTEXT.md`.

## Acceptance criteria

- [ ] Each page above is updated, with every example's config type-checked under `strict`.
- [ ] The docs say which runtime reads a configuration variable from where, and do not claim the `rocketh` CLI reads a keystore unless task `rocketh-cli-reads-hardhats-keystore` has landed.
- [ ] Error messages quoted in the docs match what the code prints; `pnpm docs:build` passes.

## Blocked by

- `hardhat-deploy-honours-local-accounts`

## Prompt

> Goal: document `localAccounts` once the code has landed. Read spec `environment-accounts` (Further Notes lists the pages), the tasks this follows, and the current named-accounts page. Quote real output, produced by running it.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
