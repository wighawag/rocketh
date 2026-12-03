---
title: 'Document forge coverage without the generated Solidity'
slug: document-forge-coverage-without-generated-files
blockedBy: []
covers: []
reason: 'superseded: delivered by PR #322 (commit 892acda7 on its branch, the docs(forge) commit adding the coverage exclusion and the forge script gas note)'
cancelledOn: 2026-12-03
---

> **CANCELLED, and the work is delivered by PR #322 (commit 892acda7 on its branch), not abandoned.** Until that PR merges, the `@rocketh/forge` package and those docs are not on `main`. The `@rocketh/forge` docs there show how to leave the generated Solidity out of `forge coverage`.

## What to build

Depends on PR #322 (`@rocketh/forge`) landing.

`forge coverage` in a project using `rocketh-forge solidity` lists `generated/solidity/Deployments.g.sol` (and the other generated files) in its table, which lowers the totals with code the user did not write. A forge spike of a template confirmed that `forge coverage --no-match-coverage generated` leaves them out. The `@rocketh/forge` README already explains how the stale-fixture check behaves under `forge coverage`; add the exclusion next to it, and to the forge testing docs if spec `foundry-reading-path` has written them. If a `foundry.toml` setting does the same (check forge's current docs, and say which version), prefer showing that, since it applies to every invocation.

## Acceptance criteria

- [ ] The README's `forge coverage` paragraph shows how to leave the generated files out, with the exact flag or setting, checked against a run of `forge coverage` on the package's demo project.
- [ ] The CLI or getting-started docs that mention `forge coverage` say the same.

## Blocked by

- PR #322 (`@rocketh/forge`) must land first. Could fold into spec `foundry-reading-path` when it is tasked.

## Prompt

> Goal: a forge user's coverage numbers should not count rocketh's generated Solidity. Document the exclusion next to the existing `forge coverage` note in the `@rocketh/forge` README. Run `forge coverage` on the package's demo (with and without the flag) to confirm before writing it.
>
> Source of the friction: a forge spike of a template.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
