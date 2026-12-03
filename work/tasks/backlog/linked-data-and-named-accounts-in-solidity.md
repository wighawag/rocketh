---
title: 'Forge tests read a deployment''s linkedData and the named accounts'
slug: linked-data-and-named-accounts-in-solidity
needsAnswers: true
blockedBy: []
covers: []
---

<!-- open-questions -->

## Open questions

1. **Shape of the API.** `deployer.linkedData(name)` returning the record's `linkedData` as a JSON string (forge's `vm.parseJson*` does the rest), or typed getters; and `deployer.namedAccount("admin")` returning an `address`.
2. **Where do named accounts come from?** The fixture run knows them (it resolved them on chain 31337); for a live environment the records do not store them. Write them into the fixture (and into a per-environment file at deploy time?), or support the fixture only and refuse elsewhere with a clear message.

<!-- /open-questions -->

## What to build

Depends on PR #322 (`@rocketh/forge`) landing.

A forge test reads a deployment's address, code and constructor arguments through the generated `Deployer`, but not what the deploy script decided around it: its `linkedData` (in a forge spike of a template, the `admin` and the message `prefix` the script passed) and the named accounts (`admin` is account 1 on the fixture, another address on Sepolia). The spike's tests read `admin` from the record with `vm.readFile` and a path they had to know (`generated/solidity/fixture/deployments/...` for the fixture, `deployments/<environment>/...` on a fork), and hard-coded the prefix; before that, they hard-coded anvil's account 1 and failed on Sepolia. Give the `Deployer` both, as the open questions decide, so the same test passes on the fixture and against a live environment.

## Acceptance criteria

- [ ] The open questions are answered and recorded here.
- [ ] A forge test reads a deployment's `linkedData` through the `Deployer`, on the fixture and with `ROCKETH_ENVIRONMENT` on a fork, without knowing a record path.
- [ ] A forge test reads a named account's address on the fixture (and elsewhere, if decided), and gets a clear failure where it is not available.
- [ ] Covered by the package's Solidity generation tests and its end-to-end forge test; README updated; a changeset.

## Blocked by

- PR #322 (`@rocketh/forge`) must land first; the open questions need an answer. Related: spec `deployments-in-solidity` (story 10, named accounts in the fixture's run).

## Prompt

> Goal: forge tests should read what the deploy script recorded beyond addresses (`linkedData`) and who the named accounts are, through the generated `Deployer`, the same way on the fixture and on a live environment. Read `@rocketh/forge`'s solidity generator (how accessors read records with cheatcodes only, which keeps `vm.prank` / `vm.expectRevert` working: keep that property), the fixture writer, and spec `deployments-in-solidity`. Answer the open questions first.
>
> Source of the friction: a forge spike of a template, whose deployment tests needed the proxy's `admin`.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
