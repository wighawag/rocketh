---
title: 'An unset signer key is an unresolvable account, named with its environment, not a stack trace'
slug: unset-signer-key-is-an-unresolvable-account
blockedBy: []
covers: []
---

## What to build

The documented way to give a live network a deployer is a signer string, `sepolia: \`privateKey:${process.env.DEPLOYER_PRIVATE_KEY}\``. When the variable is unset, the string is `privateKey:undefined`, and the run dies with a Node stack trace from inside the protocol:

```
Error: Private key must start with 0x (got a value of 9 characters that does not; it is not shown).
    at privateKey (.../@rocketh/signer/src/index.ts:10:9)
    at getAccount (.../rocketh/dist/environment/index.js:610:47)
```

It names neither the account (`deployer`), nor the environment, nor the likely cause, unlike every other unresolvable account, which `UnresolvableAccountsError` (`packages/rocketh/src/environment/unresolvableAccounts.ts`) collects with a remedy. The cause is in the account resolution of the `rocketh` environment module: `await protocol(accountDef)` for a `<protocol>:<value>` definition is not wrapped, so any protocol's throw escapes as is.

Build: a signer protocol that throws while resolving a named account becomes an `AccountResolutionFailure` with a new reason (for example `signer-protocol-failed`), carrying the account, the protocol, the environment and the protocol's own message, so it is collected and reported like the others, before any script runs. Recognise the empty case before calling the protocol (`<protocol>:` with nothing after it, or the literal `undefined` / `null` a template string makes of an unset variable) and say "the value for `deployer` on `sepolia` is empty, probably an unset environment variable". Never print the value (the existing rule in that module, and `@rocketh/signer`'s).

## Acceptance criteria

- [ ] `privateKey:undefined`, `privateKey:` and `privateKey:null` for a named account fail the run through `UnresolvableAccountsError`, naming the account, the environment and the empty value as the likely cause, without a stack trace from the protocol.
- [ ] A protocol that throws for another reason is reported the same way with its message, and the value is never printed.
- [ ] Several failing accounts are collected into one error, as today.
- [ ] An account only declared for another environment is unaffected.
- [ ] Tests through `createTestEnvironment`, including a check that a key-like value does not appear in the message; the named-accounts docs list the new reason; a changeset.

## Blocked by

- Nothing: can start now. Coordinate with spec `environment-accounts` (proposed): its story 14 asks the same of an unset mnemonic or key list, and it makes `privateKey:` resolve in core without the protocol. Whichever lands second must keep one message for the empty-key case.

## Prompt

> Goal: an unset environment variable inside a signer string must fail like every other unresolvable account: collected, named, with a remedy, no stack trace, no secret printed. Read `unresolvableAccounts.ts` (the reasons, the remedies, the never-print rule) and the account resolution in the `rocketh` environment module where the protocol is called. The `CONTEXT.md` entries on `signer` / `signability` pin the vocabulary.
>
> Source of the friction: a forge spike of a template, deploying to a network whose `DEPLOYER_PRIVATE_KEY` was not set. The mnemonic and keystore needs of the same spike are spec `environment-accounts` and task `foundry-keystore-signer-protocol`, not this task.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.

## Done

Landed in PR #324 (merge commit `def5fdfb`).
