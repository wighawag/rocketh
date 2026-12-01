---
title: 'A dev reset moves the old records to `.previous` with a notice, on a chain id change as on a genesis change'
slug: a-dev-reset-moves-the-old-records-aside
spec: dev-chain-with-a-fresh-chain-id
blockedBy: [a-dev-run-follows-its-nodes-chain-id]
covers: [3, 4, 11, 12, 13]
---

## What to build

What happens to a dev environment's records when the node behind it changed.

**The rule** (record loading, `loadDeploymentsFromStore` and its caller): a recorded `.chain` whose chainId differs from the node's id RESETS only when all three hold: the run is a dev run (the predicate of `a-dev-run-follows-its-nodes-chain-id`), the RECORDED chainId is in the node set (`isLocalDevChainId`: 31337, 1337 or the range) and is NOT an in-range id the user described in `chains` (the predicate's own exception: such an id is a real network, and a real network's records are never moved), and the resolved `deleteDeploymentsIfDifferentGenesisHash` is on. Every other mismatch still throws today's error, plus a one-line hint naming the predicate (so a user who expected a reset knows which condition failed). The fork path's skip of the check is unchanged.

**What a reset does**, on a chain id change AND, from now on, on the existing genesis change too: it MOVES the old records aside instead of deleting them, to `deployments/<env>/.previous/` (inside the environment's own folder, which a template's `.gitignore` already covers and which the loader already skips because the name starts with a dot), REPLACING any earlier `.previous` so only the last reset is kept. It prints a console notice (ADR 0009: user-facing notices stay on `console`) naming the old and new chain ids or genesis hashes and where the records went. Today the genesis reset deletes silently.

**The store**: an optional `archive` method on `DeploymentStore` in `@rocketh/core` (approved by the human on 2026-11-30; the only core type change of the spec). The node store implements it with renames (the environment folder's contents, `solcInputs` included, end up in `.previous`; the old `.previous` is discarded, never nested). The browser store (`@rocketh/web`'s VFS store) implements it on its VFS; the no-op store that discards everything (`createEmptyDeploymentStore` in `@rocketh/web`) may leave it out. The test harness's default store (`createMapDeploymentStore` in `@rocketh/test-utils`, a real in-memory store) gets an `archive` too, so integration tests through `createTestEnvironment` exercise the move rather than the fallback. A store without `archive` falls back to today's `deleteAll`, and the notice then says nothing was kept. The fallback is safe because the rule above only ever resets dev records.

**Docs**: the environments page states the reset rule, `.previous`, and the opt-out that already exists (`deleteDeploymentsIfDifferentGenesisHash: false`).

## Acceptance criteria

- [ ] Records written for 31337, node now reporting an in-range id, under `localhost` declaring 31337: the records are in `.previous`, a notice names both ids and the path, and the run then sees an empty environment; a second reset replaces `.previous` (no nesting, the first set is gone)
- [ ] Genesis change with the same id on a dev environment: moved aside with a notice (no longer silent)
- [ ] THE SAFETY TEST: `localhost` (declared 31337) pointed at a node reporting an undescribed long-lived id X, records written for X, then the node switched back to 31337: the run throws (with the hint), and X's records are byte-for-byte untouched. Same with X described in `chains`, and in a runtime that does not prefill `chains`. And the in-range variant: X an in-range id the user described in `chains[X]`, records written for X, node switched back to 31337: throws, X's records untouched (story 11)
- [ ] Records for an in-range id under an environment that declares a non-dev id: throws, nothing moved
- [ ] `localhost` (declared 31337) against an in-range node id that the config describes in `chains`, with records for another dev id: throws, nothing moved
- [ ] With `deleteDeploymentsIfDifferentGenesisHash: false` on a dev run: throws, nothing moved
- [ ] The node store's `archive` carries `solcInputs` and the dotfiles (`.chain`, `.migrations.json`); tested on a temp folder. The VFS store's `archive` tested on its VFS. A store without `archive` deletes and the notice says nothing was kept
- [ ] Tests write only under a temp directory (the node store tests point `deployments` at a scratch folder) and never touch the repo's own folders
- [ ] Changesets for `@rocketh/core` (minor: optional `DeploymentStore.archive`), `rocketh` (the rule and the notice), `@rocketh/node`, `@rocketh/web` and `@rocketh/test-utils` (the implementations)
- [ ] `pnpm typecheck`, `pnpm build`, `pnpm format:check` and `pnpm test` pass

## Blocked by

- `a-dev-run-follows-its-nodes-chain-id` (the predicate).

## Prompt

> Goal: a user whose dev node restarted with a new chain id (or a new genesis) never deletes `deployments/localhost` by hand, can undo an unexpected reset from `.previous`, and a misdirected run can never lose a long-lived chain's records. Spec: `work/specs/tasked/dev-chain-with-a-fresh-chain-id.md` (stories 3, 4, 11, 12, 13); rationale and the truth table; in `docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`.
>
> FIRST, check this task against current reality: in `rocketh`'s environment module, confirm `loadDeploymentsFromStore` throws on any chainId mismatch BEFORE the genesis check and that the genesis reset calls `deleteAll` silently; confirm `DeploymentStore` in `@rocketh/core`'s types has no move/rename; confirm how `@rocketh/node`'s and `@rocketh/web`'s stores implement `deleteAll`; confirm the predicate landed as the previous task's Decisions say. If not, route to needs-attention.
>
> AGENTS.md lists modifying `@rocketh/core` types as "ask first": this one change (optional `archive`) is already approved (2026-11-30, recorded in the spec); make no other core type change. The explicit `reset` execution parameter's `deleteAll` is a different path (a user-requested reset) and stays as it is.
>
> Moving a folder into a subfolder of itself needs care: build `.previous` from the folder's entries other than `.previous`, discard the old `.previous` first. Prefer renames to copies on the node store.
>
> RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT (the `archive` signature, the notice's wording, what the in-memory store does). Emphasis with underscores. Do not write the done record, the commit message or the PR body, and do not edit this task file.

## Decisions

- _`archive(deploymentsFolder, environmentName, archiveName)`_: the CALLER names the folder (`PREVIOUS_RECORDS_FOLDER = '.previous'`, exported from `rocketh`), so the location is decided once in core and a store only knows how to move entries. It moves every entry into the archive, replacing an earlier one (no nesting), and does nothing for an environment with no folder. The node store does two whole-folder renames (the folder, minus its old archive, to a sibling `<env>.archiving`, then back as the archive inside a fresh folder), so a failure part way leaves one clearly named folder rather than records split between the archive and the root; it refuses, naming it, when such a sibling already exists. The VFS store rewrites each file path under the archive and drops the emptied subfolders.
- _The rule lives in the loader as one injected predicate_, `expectedChain.mayMoveAsideRecordsOfChainId(recordedChainId)`, computed by the environment as `isDevRun(config, declared, node) && isDevNodeChainId(config, recorded)`. The loader stays config-agnostic, and a caller that passes nothing (the export, `@rocketh/web`'s loader, older callers) keeps today's throw. `isDevNodeChainId` (31337, 1337, or an in-range id the config does not describe) was factored out of `isDevRun` and is exported, since the recorded id needs exactly the node half, including the story 11 exception.
- _The notice is a `console.warn`_ (ADR 0009), one line, naming the environment, the old and new chain ids or genesis hashes, and `<deploymentsFolder>/<env>/.previous`; with a store lacking `archive` it says the records were deleted because the store cannot keep a copy. The throw on every other chain id mismatch keeps its old first sentence and appends one sentence naming the rule.
- _The genesis reset keeps its old condition_ (the flag alone, on any chain), only replacing the silent delete with the move and the notice; the new safety conditions apply to the chain id change, which is the new reset.
- _The in-memory stores_: `createMapDeploymentStore` in `@rocketh/test-utils` implements `archive` (so integration tests through `createTestEnvironment` exercise the move); `@rocketh/web`'s `createEmptyDeploymentStore`, which discards everything, has none and falls back to its no-op delete.
- _The explicit `reset` execution parameter_ still calls `deleteAll`: a reset the user asked for is not the automatic one this task covers.
- _The move compares chain ids as numbers_: a `.chain` that records the same chain differently (a numeric `chainId`, a v1 `.chainId` with whitespace) never triggers a move.
- _Follow-up, not fixed here_: the identity check runs only when the folder holds a non-dot file, so a folder holding only `.chain` and `.pending_transactions.json` (a run killed after broadcasting) skips it, and the next run writes its records under the stale `.chain`. Before this task the run after that threw; now it would move those records aside (recoverable from `.previous`). Running the check whenever `.chain` exists would close it; it predates this task and widens its scope.
- _Docs and messages that said "deleted"_ (the deployment records, configuration reference, errors reference and fork runs pages, the flag's JSDoc, the genesis error text) now say "moved aside".
