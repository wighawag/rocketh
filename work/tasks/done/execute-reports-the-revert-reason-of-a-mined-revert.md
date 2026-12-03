---
title: 'A mined revert reports its revert reason, not only status 0'
slug: execute-reports-the-revert-reason-of-a-mined-revert
blockedBy: []
covers: []
---

## What to build

When a transaction rocketh sent is mined and its receipt reports status 0, rocketh throws `UnsuccessfulTransactionError` (`packages/rocketh/src/environment/index.ts`), whose message says the transaction "did not succeed" and guesses "ran out of gas, or the call itself reverted". It never says WHY. Under Hardhat (EDR with `throwOnTransactionFailures`) the same `env.execute(...)` rejected before mining with the decoded custom error (`InvalidMessage("")`), so a test could assert it; on anvil the transaction is mined and reverts, and the reason is lost. A forge spike of a template saw it with and without a `gas` value:

```ts
await env.execute(GreetingsRegistry, {functionName: 'setMessage', args: [''], account: user});
// transaction 0x... did not succeed: its receipt reports status 0x0. ... usually means it ran out of gas, or the call itself reverted
```

Its workaround was a second call through viem's `simulate`. Build: when a receipt reports status 0 for a transaction rocketh sent (an `execute`, and a deployment), replay the call with `eth_call` at the receipt's block (`blockNumber`, same `from`, `to`, `data`, `value`, `gas`) and decode the revert data with the ABI the caller gave (custom errors included, `Error(string)` and `Panic(uint256)` always), then put the decoded reason in the error, keeping what the error is today (its class, `hash`, `receipt`, and the rule that nothing is recorded). When the replay does not revert (it ran out of gas, or the state differs) or the node cannot replay at that block, say so in one line and keep today's message. The replay is a diagnostic: its own failure must never replace or hide the original error.

## Acceptance criteria

- [ ] A mined `execute` that reverts with a custom error throws an error naming the error and its arguments (for example `InvalidMessage("")`), still an `UnsuccessfulTransactionError` with the same `hash` and `receipt`.
- [ ] `require(false, "msg")` gives the string, and a `Panic` gives its code and meaning.
- [ ] A deployment whose constructor reverts reports the reason the same way.
- [ ] A replay that succeeds, or that the node refuses (no historical state), leaves today's message plus one line saying the reason could not be found, and never throws something else.
- [ ] Tests through `createTestEnvironment` with the mock provider answering `eth_call` with revert data, and a test where `eth_call` fails.
- [ ] A changeset.

## Blocked by

- Nothing: can start now.

## Prompt

> Goal: when a transaction rocketh sent is mined but reverted (receipt status 0), tell the user the decoded revert reason. Today `UnsuccessfulTransactionError` in the `rocketh` package's environment module carries only the status. Find where it is thrown for executions (`broadcastExecution` and the receipt wait) and for deployments, and where the ABI of the call is available (`@rocketh/read-execute` builds the call from the ABI; the deployment path has the artifact's ABI).
>
> Replay with `eth_call` at the receipt's `blockNumber` and decode with viem's error decoding (`decodeErrorResult` or equivalent, already a dependency of `@rocketh/read-execute` and `@rocketh/deploy`; the `rocketh` package itself has no viem dependency, so decide where the decoding lives without adding one there unless the maintainer agrees). Keep the error's class and fields: transaction recovery depends on telling `UnsuccessfulTransactionError` apart from other failures.
>
> Source of the friction: a forge spike of a template, on anvil, where a TypeScript test of a reverting `setMessage("")` could only assert the status.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.

## Done

Landed in PR #325 (merge commit `a188863f`).
