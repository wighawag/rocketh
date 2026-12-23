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

## Decisions

- **The two error messages the docs quote now recommend `localAccounts`.** The one of the `rocketh` command and the one of hardhat-deploy suggested a `privateKey:` string or the accounts of the Hardhat network first, which the new pages would have contradicted. This is why `rocketh` and `hardhat-deploy` have a patch bump.
- **Under Hardhat, the accounts of the Hardhat network are still named, as the other way.** When that network has accounts but too few, correcting them comes first and `localAccounts` second, since declaring it would replace the ones already there.
- **`docs-accounts.test.ts` keeps the pages true.** It type-checks every config example of the pages about accounts under `strict`, and compares each quoted message, and the notice of a rehearsal, with what the code prints.
- **An existing project has nothing to change.** The hardhat-deploy pages recommend `localAccounts` for a new project and say that `MNEMONIC_<network>` keeps working; the skill tells an agent to keep a project's current setup unless the user asks.
- **`privateKey:` strings and signer protocols moved to a section of their own**, "One account with a signer of its own", with a relayer and a hardware wallet as the examples instead of the deployer.
- **`hardhat test` not reading the production keystore is documented and tested**, because a test on a fork inherits the production `localAccounts` and is stopped there. The pages give both ways out: an environment variable, or `whenForked: {localAccounts: null}`.
- **Pages the task did not list were corrected too**, where they said an index is always the node's account or quoted the old `cannot get account for <name>`: the browser, getting started, CLI and errors pages, two other skills and the `@rocketh/signer` README.
- No new ADR: ADR 0019 and ADR 0027 already record the design.
