---
title: 'Checksummed addresses in the deploy log line and, if decided, in deployment records'
slug: checksum-addresses-in-deploy-logs-and-records
blockedBy: []
covers: []
reason: 'out-of-scope: lowercase addresses are valid everywhere; checksumming the `=>` line needs a keccak dependency in rocketh, and changing stored records risks breaking string comparisons. Revisit only if rocketh gains keccak for another reason'
cancelledOn: 2026-12-03
---

> **CANCELLED, out of scope.** Lowercase addresses are valid everywhere. Checksumming the `=>` log line needs a keccak dependency in the `rocketh` package (open question 1), and checksumming stored records changes a published format that users may compare as strings (open question 2). The cost outweighs the benefit; revisit only if `rocketh` gains keccak for another reason. The `reusing` log of `@rocketh/deploy` is already checksummed (commit "fix(deploy): print the reused address checksummed in the reusing log").

<!-- open-questions -->

## Open questions

1. **May the `rocketh` package take a keccak dependency to checksum?** It has none today (its dependencies are `@rocketh/core`, `abitype`, `change-case`, `eip-1193`, `@eip-1193/jsonrpc-provider`, `ldenv`, `named-logs`); `@rocketh/core` depends on `viem` but exports no checksum helper. Options: add `viem` to `rocketh` (already in every rocketh bundle through `@rocketh/core`; spec `environment-accounts` plans the same for its signing), export a checksum helper from `@rocketh/core`, or leave the log line as the node reports it.
2. **Do records change?** The record format is public: `@rocketh/export` ships `address` to frontends, and users' code compares it. Writing new records checksummed changes the exported string on the next save of each record; an app comparing strings exactly (or keying a map by address) could break. Options: keep records as they are (only logs change), checksum new and rewritten records with a changeset that says so, or checksum only in `@rocketh/export`'s output.

<!-- /open-questions -->

## What to build

A forge spike of a template saw the deploy log print the create2-deployed implementation checksummed (`0xc7e5727816279E6D4c3Ef78fEe15D3E9Eb4b82E6`, computed by viem's `getCreate2Address`) and the proxy lowercase (`0x13b81d3912c9bdbbc0c4e34e52c8142ba92ed8cd`, the receipt's `contractAddress`), and the same lowercase address in the `GreetingsRegistry` and `GreetingsRegistry_Proxy` records. Grepping a record for an address copied from Etherscan then misses. The log line is `    => <address>` in the `rocketh` environment module (where the receipt's `contractAddress` or the expected address is shown and saved); the record's `address` is the same value.

Already done (commit "fix(deploy): print the reused address checksummed in the reusing log"): `@rocketh/deploy`'s `reusing "<name>" at <address>` log prints the address checksummed. Left for this task, as the open questions decide: the `=>` line, and the records.

## Acceptance criteria

- [ ] The open questions are answered and recorded here.
- [ ] The `=>` log line prints EIP-55 addresses for both an ordinary and a deterministic deployment (if decided), with a test.
- [ ] Records: the decided behaviour, tested, with a changeset that states any change to stored or exported addresses; nothing in rocketh compares record addresses case-sensitively (check every comparison).

## Blocked by

- Nothing to start, but the open questions need an answer (a dependency, and a public format).

## Prompt

> Goal: addresses rocketh prints and (if decided) stores are EIP-55 checksummed, consistently. Answer the open questions first: the dependency question is an AGENTS.md "ask first", the record question touches a public format (ADR 0015, "the deployment record is a published format", and `documentation/deployment-records/`).
>
> Source of the friction: a forge spike of a template, its Sepolia deploy log and records.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
