---
title: 'Offer anvilFixtureChain as a chain for TypeScript tests and scripts, not only for the fixture'
slug: anvil-chain-for-typescript-tests
needsAnswers: true
blockedBy: []
covers: []
---

<!-- open-questions -->

## Open questions

1. **A neutral name, or documentation only?** Re-export the helper under a name that says what it is (for example `startAnvil`), keeping `anvilFixtureChain` for `rocketh-forge solidity`; or keep the one name and document the second use.

<!-- /open-questions -->

## What to build

Depends on PR #322 (`@rocketh/forge`) landing: the helper lives there.

Without Hardhat, a TypeScript test of deploy scripts needs a chain. Spec `in-process-chain` covers an EVM in the process; until then (and for users who want anvil's exact behaviour), `anvilFixtureChain()` from `@rocketh/forge` already does the hard part: a free port, a `close()` that cannot hang, cleanup on exit and on SIGINT / SIGTERM. A forge spike of a template used it for its TS tests and it worked, but its name and documentation say it makes the fixture, so a reader does not find it for this. Make it findable for that use, as the open question decides, with a short example: start anvil, `loadAndExecuteDeploymentsFromFiles({provider})`, run the tests, `close()`.

## Acceptance criteria

- [ ] The open question is answered and recorded here.
- [ ] The `@rocketh/forge` README (and the forge testing docs, if spec `foundry-reading-path` has written them) shows the helper used for TypeScript tests, with cleanup.
- [ ] If a new name is exported, it is the same function, covered by a test that starts and stops anvil (gated the way the package's end-to-end anvil test is).
- [ ] A changeset if the export surface changes.

## Blocked by

- PR #322 (`@rocketh/forge`) must land first. Related: spec `in-process-chain` (the in-process alternative).

## Prompt

> Goal: make `@rocketh/forge`'s anvil helper discoverable as the chain a TypeScript test or script of a forge project runs against. Read the helper (`fixture-chain` in `@rocketh/forge`'s solidity sources) and its README section; answer the open question; document (and possibly re-export) accordingly.
>
> Source of the friction: a forge spike of a template, whose TS tests start anvil with `anvilFixtureChain()` because nothing else did it as well.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
