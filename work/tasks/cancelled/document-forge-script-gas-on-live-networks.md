---
title: 'Document that forge script can under-estimate gas on a live network'
slug: document-forge-script-gas-on-live-networks
blockedBy: []
covers: []
reason: 'superseded: delivered by PR #322 (commit 892acda7 on its branch, the docs(forge) commit adding the coverage exclusion and the forge script gas note)'
cancelledOn: 2026-12-03
---

> **CANCELLED, and the work is delivered by PR #322 (commit 892acda7 on its branch), not abandoned.** Until that PR merges, the `@rocketh/forge` package and those docs are not on `main`. The `@rocketh/forge` docs there say that `forge script`'s local gas estimate can be too low on a live network, and how to avoid it.

## What to build

Depends on PR #322 (`@rocketh/forge`) landing, which documents forge scripts reading deployments through `getDeployer()`.

`forge script --broadcast` sets each transaction's gas limit from its own local simulation. A forge spike of a template, on Sepolia, saw a `setMessage` use 579,901 gas on chain against 179,388 in forge's local execution (`cast call --trace`) and 766,077 from the node's `eth_estimateGas`; forge set a 247,778 limit, and the transaction was mined and failed out of gas, costing a transaction. With `--skip-simulation` (forge then asks the node to estimate) it succeeded. The cause was not identified (probably a repricing in a later hardfork than forge's local EVM). It is forge's behaviour, not rocketh's: rocketh's own `execute` asks the node to estimate. The rocketh side is documentation: where the docs show a forge script broadcasting to a network, say that forge's local gas estimate can be too low there, and that `--skip-simulation` (or forge's `--gas-estimate-multiplier`) avoids it. Check both flags against forge's current docs before writing them.

## Acceptance criteria

- [ ] The `@rocketh/forge` README's forge-script section (and the forge docs of spec `foundry-reading-path`, if written) carries the note, with the flags checked against forge's current documentation.
- [ ] The note says the numbers are from one observation on Sepolia, not a general ratio.

## Blocked by

- PR #322 (`@rocketh/forge`) must land first. Could fold into spec `foundry-reading-path` when it is tasked.

## Prompt

> Goal: warn forge users, where rocketh documents forge scripts, that `forge script --broadcast` may set a gas limit too low on a live network, and how to avoid it. Documentation only.
>
> Source of the friction: a forge spike of a template, a failed Sepolia transaction from `forge script`.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
