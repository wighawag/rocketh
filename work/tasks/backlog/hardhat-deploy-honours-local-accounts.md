---
title: 'hardhat-deploy honours localAccounts, with secrets from Hardhat''s keystore'
slug: hardhat-deploy-honours-local-accounts
spec: environment-accounts
blockedBy: [local-accounts-from-a-configuration-variable]
covers: [17, 18, 23]
---

## What to build

Under `hardhat deploy` and `loadEnvironmentFromHardhat`, an environment's `localAccounts` wins over the hardhat network's `accounts`, and with none declared the network's accounts keep working as today. A configuration variable in `localAccounts` is resolved through Hardhat's own hook (`configurationVariables` / `fetchValue`), so `npx hardhat keystore set DEPLOYER_MNEMONIC` is all a user does: Hardhat decides the precedence and asks for the password, and rocketh never reads the keystore file here.

`hardhat-keystore` caches the keystore's key, so using one variable for both the hardhat network and `localAccounts` should ask for the password once. The account error's advice for an index (`account-errors.ts`) names `localAccounts` when that is what is declared.

## Acceptance criteria

- [ ] A declared `localAccounts` wins over the hardhat network's `accounts`; with none declared, nothing changes.
- [ ] A variable set in a development keystore signs a deployment, in a test that points Hardhat's config folder at a temp directory and asserts the real one is untouched.
- [ ] The environment variable of that name wins over the keystore, as in Hardhat; one run asks for the password at most once.
- [ ] The unresolvable-account message gives the right advice whether the index came from `localAccounts` or from the hardhat network.
- [ ] `HARDHAT_FORK` runs inherit the forked environment's `localAccounts`, and `whenForked: {localAccounts: null}` returns to the fork network's accounts; a changeset.

## Blocked by

- `local-accounts-from-a-configuration-variable`

## Prompt

> Goal: make `localAccounts` work under Hardhat, secrets included. Read spec `environment-accounts`, `packages/hardhat-deploy/src/helpers.ts`, `tasks/deploy.ts` and `account-errors.ts`, and Hardhat's `internal/core/configuration-variables.ts` and the `configuration-variables.ts` hook handler of `hardhat-keystore`. Use only what the hardhat runtime environment exposes publicly; if the hook cannot be reached that way, stop and report it rather than import an internal path.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
