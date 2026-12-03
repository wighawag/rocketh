---
title: 'forge test compiles on a fresh clone, before rocketh-forge solidity has run'
slug: forge-test-compiles-before-the-first-fixture
needsAnswers: true
blockedBy: []
covers: []
---

<!-- open-questions -->

## Open questions

1. **Stubs or a library?** (a) A cheap command (`rocketh-forge solidity --no-fixture`, or `rocketh-forge stub`) that writes the generated files without anvil and without running deploy scripts, fast enough for a `prepare` / `postinstall` script, the accessors coming from the records already on disk (or none); or (b) ship the non-generated part (`Deployer`, `getDeployer()`, the record reading) as Solidity in the npm package, so only the accessors are generated and a test that uses no accessor compiles without generation.
2. **Does this amend ADR 0022?** Its consequences accept that `forge test` on a fresh clone needs the three generation steps first.

<!-- /open-questions -->

## What to build

Depends on PR #322 (`@rocketh/forge`) landing.

Every forge test file is one compilation, so a single test importing `generated/solidity/Deployments.g.sol` breaks the whole `forge test` until `rocketh-forge solidity` has run, unit tests that use no deployment included:

```
Error (6275): Source "generated/solidity/DeploymentInterfaces.g.sol" not found
```

It is documented (ADR 0022, the CLI reference), but it is the first command a forge user types after cloning, and `forge build` without `--skip`, and forge's LSP in an editor, fail the same way. A template can hide it behind `pnpm install` running the generation, which costs an anvil and a deploy-script run. Make a fresh clone compile with a step cheap enough to run on install, as the open question decides, and keep the fixture (the real state) a separate, explicit step.

## Acceptance criteria

- [ ] The open questions are answered and recorded here (and ADR 0022 amended if the consequence changes).
- [ ] On a fresh clone of the package's demo project, the cheap step alone makes `forge build` and `forge test` compile; tests that read deployments fail at run time with the message that names the command making the fixture, and tests that do not, pass.
- [ ] The cheap step starts no anvil and runs no deploy script; a test proves it.
- [ ] The getting-started page and the `@rocketh/forge` README say which step to put in `prepare` / `postinstall`; a changeset.

## Blocked by

- PR #322 (`@rocketh/forge`) must land first; the open questions need an answer.

## Prompt

> Goal: a forge project using rocketh compiles from a fresh clone with one cheap step, so `forge test`, `forge build` and editor tooling work before the fixture exists. Read ADR 0022, `@rocketh/forge`'s solidity generator (what `Deployments.g.sol` and `DeploymentInterfaces.g.sol` contain, what depends on the fixture and what only on names and ABIs), and the stale-fixture check in the generated code. Answer the open questions first.
>
> Source of the friction: a forge spike of a template (frictions "plain forge test fails on a fresh clone").
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
