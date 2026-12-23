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

## Decisions

- **Lookups are queued per Hardhat instance.** hardhat-keystore remembers the password only once it has been given, so two environments loaded at the same time asked twice. Hardhat queues its own lookups the same way, but that queue is not public. One of Hardhat's own lookups running at the same moment as one of ours could therefore still ask twice; within one run they follow each other.
- **The environment variable is checked before the plugins are asked.** Hardhat 3.12 does this outside the hook, so calling the hook alone would let a plugin that ignores the environment win.
- **"Not found" is told apart from "could not be read".** Only our own last handler means not found. Any other failure (a wrong password, a key missing from the development keystore during `hardhat test`) is reported with Hardhat's message.
- **Two small wording options on `formatUnresolvableAccountsMessage`** (`nodeAccountsName`, `configurationVariableSource`) instead of a full replacement of the text, so core keeps choosing the fix by reason and the layer where `null` takes effect.
- **The advice for an index from the Hardhat network is unchanged.** Recommending `localAccounts` there belongs with task `document-local-accounts`, since the docs quote that message.
- **`loadAndExecuteDeploymentsFromFiles` called directly from a Hardhat test still reads only the environment variable.** It receives a connection, not Hardhat itself. The reference says so.
- **`@nomicfoundation/hardhat-keystore` is treated as a dependency the task names.** It is a devDependency only, and the lockfile gained just the importer entry.
- **The tests check the user's real keystore files by date and size only.** They are never opened. The tests also unset the CI variables, because the keystore plugin does nothing on CI, and allow 30 s per test because its key derivation is slow on a busy machine.
- No new ADR: ADR 0019 already records that Hardhat's hook resolves the variable.
