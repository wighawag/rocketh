---
title: 'rocketh-forge solidity: generated code that does not depend on git-ignored dev records'
slug: forge-solidity-and-git-ignored-dev-records
needsAnswers: true
blockedBy: []
covers: []
---

<!-- open-questions -->

## Open questions

1. **Which environments count by default?** Every folder of `deployments/` (today), or every one except those recorded on a local dev chain (31337, 1337, the local dev chain id range of `localDevChainId()`), which are usually git-ignored (`deployments/localhost`) and differ between machines. `-e, --environments <list>` already restricts the set explicitly.
2. **What to do with an ABI that differs between environments** (a network deployed from an older version of the contract): today a warning says the accessor returns the first; should the accessor's type follow the fixture (the code being tested), and the other environment's difference be reported only when a test selects it?

<!-- /open-questions -->

## What to build

Depends on PR #322 (`@rocketh/forge`) landing.

`rocketh-forge solidity` reads every environment's records under `deployments/` to decide which accessors to generate and their types. That includes `deployments/localhost`, which projects git-ignore, so `Deployments.g.sol` can differ between machines (an accessor exists, or has another type, only where a stale local folder exists), and a `localhost` folder left from a previous anvil is read as if current. A forge spike of a template also got a warning it could not act on: `deployment "GreetingsRegistry" is a ...GreetingsRegistry in fixture but a contract with another ABI in sepolia; its accessor returns the first`, because its Sepolia records came from an older version of the contract. (Since PR #322, each environment's chain is read at test time, so the chain-to-environment lookup no longer differs between machines; the accessor set and types still do.)

Make the generated code a function of what is committed (the build and the committed records) by default, as the open questions decide, and make the ABI-mismatch message say what the user can do.

## Acceptance criteria

- [ ] The open questions are answered and recorded here.
- [ ] With and without a `deployments/localhost` folder, the default generation produces the same `Deployments.g.sol` (a test proves it), or the README says why not and how to pin it.
- [ ] The ABI-mismatch message names what to do (or is gone, as decided).
- [ ] The README states which records generation reads; a changeset.

## Blocked by

- PR #322 (`@rocketh/forge`) must land first; the open questions need an answer.

## Prompt

> Goal: `generated/solidity` should not change with git-ignored local records. Read `@rocketh/forge`'s solidity generator (how it lists environments and merges their deployment names and ABIs into accessors), the `-e, --environments` option, and the local dev chain id helpers in `@rocketh/node` (`localDevChainId`, the dev range). Answer the open questions first.
>
> Source of the friction: a forge spike of a template (its `deployments/localhost` and its Hardhat-made `deployments/sepolia`).
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
