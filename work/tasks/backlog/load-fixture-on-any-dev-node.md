---
title: 'A loadFixture that works on any dev node, without Hardhat'
slug: load-fixture-on-any-dev-node
needsAnswers: true
blockedBy: []
covers: []
---

<!-- open-questions -->

## Open questions

1. **Which package ships it?** `@rocketh/node` (next to `loadAndExecuteDeploymentsFromFiles`, which a fixture usually calls), or a new public test-helpers package. `@rocketh/test-utils` is the repository's internal test kit and is not the place.
2. **Does it wait for `type-the-dev-node-methods`?** That task types `evm_*` calls through eip-1193's dev-node groups; this helper calls `evm_snapshot` / `evm_revert` and could use the same types, or ship with a narrow local type first.

<!-- /open-questions -->

## What to build

hardhat-network-helpers' `loadFixture` (run a fixture once, snapshot, revert to the snapshot before each later use) goes away with Hardhat, and TypeScript tests of deploy scripts lose it. A forge spike of a template had to write its own 20-line version on `evm_snapshot` / `evm_revert` against anvil, and hit two traps: the provider's typed `request` does not accept `evm_snapshot` / `evm_revert` (a cast is needed, see `type-the-dev-node-methods`), and detaching `provider.request` from its provider breaks `JSONRPCHTTPProvider` (`Cannot read properties of undefined (reading 'promiseThrottle')`).

Build a `loadFixture(fixture)` that takes an EIP-1193 provider (or reads it from what the fixture returns) and works on any node answering `evm_snapshot` / `evm_revert` (anvil, Hardhat, the in-process chain of spec `in-process-chain` once it serves them): first call runs the fixture and snapshots; later calls revert and re-snapshot (a snapshot id is consumed by `evm_revert` on these nodes), and return the fixture's cached result. A node that refuses `evm_snapshot` gets an error naming the method and the node.

## Acceptance criteria

- [ ] The open questions are answered and recorded here.
- [ ] Calling the same fixture twice runs it once; state changed between the calls is reverted.
- [ ] Two different fixtures in one suite each keep their own snapshot, as hardhat-network-helpers does.
- [ ] It calls `provider.request(...)` as a method (never a detached function), and a test proves it with a provider whose `request` uses `this`.
- [ ] A node without `evm_snapshot` gives a clear error.
- [ ] Documented next to the testing docs, with the TypeScript-test-on-anvil example; a changeset.

## Blocked by

- Nothing to start, but the open questions need an answer. Related: `type-the-dev-node-methods` (backlog).

## Prompt

> Goal: a provider-agnostic `loadFixture` for TypeScript tests of rocketh deployments, replacing hardhat-network-helpers' for projects without Hardhat (forge projects testing their deploy scripts on anvil, and later the in-process chain of spec `in-process-chain`).
>
> Mirror hardhat-network-helpers' semantics (snapshot per fixture function, re-snapshot after each revert, the fixture's return value cached). Answer the open questions first. The `promiseThrottle` failure seen in the spike is in `@eip-1193/jsonrpc-provider` (its `request` reads `this`); if it is a bug there rather than a usage error, capture it as an observation for that package rather than working around it silently.
>
> Source of the friction: a forge spike of a template, whose TS tests replaced Hardhat's `loadFixture` with a hand-written one on an anvil started by `anvilFixtureChain()` from `@rocketh/forge`.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
