---
title: 'A verified fork run does not ask for confirmation; whenForked.confirm overrides'
slug: verified-fork-run-does-not-ask
spec: export-inside-the-run
blockedBy: [per-chain-confirm-and-dev-chain-default]
covers: [4, 5]
---

## Answered questions (maintainer)

1. **An unverified fork always asks (option A),** unless `--skip-prompts`, whatever `whenForked.confirm` says: the setting only tunes VERIFIED forks, because an unverified fork is exactly the case where the user may be wrong about which node the run talks to.

## What to build

A rehearsal on a fork sends nothing to a live chain and saves nothing (ADR 0023), yet every `rocketh --is-fork` run asks for confirmation, and a project tends to pass `--skip-prompts` to get its loop back (losing the confirmation on live deploys and turning a Safe pause into a throw). This slice gives fork runs their own confirmation rule, on top of the `confirm` setting added by `per-chain-confirm-and-dev-chain-default`.

**A fork run is decided by the fork, not by the live chain's setting.**

- On a VERIFIED fork run the default is never to ask (neither before the run nor before a reset), whatever id the node reports (anvil reports the forked chain's real id). `--reset` is already refused on a fork (`rocketh`'s `environment/index.ts`), so the reset question is moot there, but the resolved decision should still say "do not ask".
- `chains[<forked id>].confirm` describes the LIVE chain and does NOT apply, even though a fork's chain configuration merges `chains[<forked id>]`, then `overrides`, then `whenForked` (in `rocketh`'s executor): the gate reads `environments.<name>.whenForked.confirm` DIRECTLY, not the merged value. `whenForked.confirm` overrides the fork default (`true` asks, an object sets each question).
- **Verification.** Core cannot tell `HARDHAT_FORK` from `--is-fork` (both arrive as `{fork: <name>}`), so it verifies every fork run the same way, by asking the node, at the confirmation gate where the provider is available: `anvil_nodeInfo` (anvil reports its fork configuration) or `hardhat_metadata` (a Hardhat node, and Hardhat's in-process engine behind `HARDHAT_FORK`, report `forkedNetwork`). Verify both methods and the exact fields against current anvil and Hardhat (their source or docs; cite what you checked in `## Decisions`), and treat an error or a missing method as "not confirmed".
- **A node that confirms neither is not trusted as a fork,** since `whenForked.rpcUrl` can point at a live RPC by mistake: the run then asks as the live chain would (see the reading of that phrase below), with a line saying `--is-fork` was given and the node did not confirm a fork.
- **On `hardhat deploy`:** the task stops forcing `skipPrompts` for a `HARDHAT_FORK` network (it builds it as `edr-simulated`, which it otherwise treats as in-memory: see `generateForkConfig` in the plugin's `helpers.ts` and the `isMemoryNetwork` check in `tasks/deploy.ts`), so core's fork rule, including `whenForked.confirm`, decides there. It KEEPS forcing it for a plain in-memory network. Note this also stops forcing `--on-unknown-signer throw` on `HARDHAT_FORK` runs (the policy then resolves as it does for any run); that is intended (`confirm` never changes the unknown-signer policy, and a fork that does not ask still pauses for a Safe when a terminal is attached), and the changeset must say so.
- `--skip-prompts` is unchanged: it skips every question and forces `throw`.

The unverified-fork case: the spec says the run "asks as the live chain would". The fork default (never ask) does not apply, so the run asks both questions; whether `whenForked.confirm: false` can turn them off is answered above (it does not); `chains[<forked id>].confirm` still does not apply (the gate never reads the merged value on a fork). If, on reading the code, a different reading is clearly better, record it in `## Decisions`.

**Core types.** The fork decision is only partly known in `resolveExecutionParams` (which makes no RPC call): the verification happens at the gate. Extending the two-decision shape that `per-chain-confirm-and-dev-chain-default` put on `ResolvedExecutionParams` (for example so it can say 'fork: do not ask if the node confirms a fork, else ask') is allowed as part of the same spec-required change; touch no other core type, and record the shape in `## Decisions`.

The dev-node RPC methods are untyped in rocketh today (see the backlog task `type-the-dev-node-methods`); follow whatever pattern the code already uses for `evm_mine` / `hardhat_impersonateAccount`, or the typed groups if that task has landed.

**Breaking change:** a fork run no longer asks by default; the changeset says so, with `whenForked.confirm: true` to restore it, flagged as breaking for the maintainer to confirm the bump.

## Acceptance criteria

- [ ] `HARDHAT_FORK` does not ask; it asks with `whenForked.confirm: true` (the task no longer forces `skipPrompts` there, and still forces it for a plain in-memory network).
- [ ] `--is-fork` against a node that confirms a fork via `anvil_nodeInfo` does not ask, whatever chain id it reports; likewise via `hardhat_metadata` (`forkedNetwork`).
- [ ] `--is-fork` against a node that confirms neither asks, and prints the line saying `--is-fork` was given and the node did not confirm a fork.
- [ ] `whenForked.confirm: true` asks on a verified fork; an object sets each question.
- [ ] An unverified fork with `whenForked.confirm: false` asks or not as answered above; a test pins it.
- [ ] `chains[<forked id>].confirm` does not change a fork run's decision, verified or not.
- [ ] `--skip-prompts` still skips every question and forces `throw` on a fork.
- [ ] The method names and fields relied on are checked against current anvil and Hardhat, and tests use a mock provider answering them in that shape.
- [ ] `documentation/fork-runs/` documents the fork default, the verification and `whenForked.confirm`; the CLI reference's confirmation section and the `hardhat deploy` task page (`hardhat-deploy/deploy-task/`) reflect that a `HARDHAT_FORK` run no longer forces `--skip-prompts`.
- [ ] Integration tests that serve as documentation, written through `createExecutor(store, recordingPrompt).executeDeployScriptModules` with a prompt executor that records which questions were asked, and a mock provider answering (or not) `anvil_nodeInfo` / `hardhat_metadata`, as `packages/rocketh/test/executor-ask-report.test.ts` does. (`createTestEnvironment` cannot reach the gate: it calls `createEnvironment` directly, the gate is in `executeDeployScriptModules` and prompts through the executor's own `promptExecutor`, and `rocketh` cannot import `@rocketh/test-utils`.)
- [ ] A changeset marked breaking in its summary (bump flagged for the maintainer) for `rocketh` and `hardhat-deploy` (and `@rocketh/core` if `ResolvedExecutionParams` or another core type changes); `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.

## Blocked by

- `per-chain-confirm-and-dev-chain-default` (the `confirm` setting and the two-question gate).

## Prompt

You are building a slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): fork runs' confirmation rule. The `confirm` chain setting and the split gate (ask before the run, ask before a reset) already exist (`per-chain-confirm-and-dev-chain-default`), resolved in `rocketh`'s `resolveExecutionParams` and used in its executor; fork runs were left unchanged there.

Make a VERIFIED fork run default to not asking, verify a fork by asking the node (`anvil_nodeInfo`, `hardhat_metadata`'s `forkedNetwork`) at the gate, read only `whenForked.confirm` on a fork (never the merged chain config), print the line when `--is-fork` was given but the node does not confirm a fork, and stop `hardhat deploy` forcing `skipPrompts` for `HARDHAT_FORK` (keep it for plain in-memory). Read ADR 0014 and ADR 0023 (`docs/adr/`), `documentation/fork-runs/`, and how `getEnvironmentName` / the fork descriptor work in `rocketh`'s executor.

Do not change the unknown-signer policy resolution; read `CONTEXT.md` before touching anything near `onUnknownSigner`.

Follow AGENTS.md (verify claims about the code AND about anvil / Hardhat before building on them; tests through `createExecutor` with a recording prompt executor, as `executor-ask-report.test.ts` does) and CONTEXT.md conventions (changeset by hand, breaking flagged). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.

## Decisions

- **Shape of the resolved decision.** `ResolvedExecutionParams.askBeforeRun` / `askBeforeReset` changed from `boolean` to a new exported type, `ConfirmationDecision = boolean | 'unless-verified-fork'`. Each question says on its own field whether it depends on the node, so the gate needs no extra field. The alternative was a separate `verifyFork` flag next to the booleans, but then a reader of `askBeforeRun` alone would wrongly see "do not ask" on an unverified fork. This touches `@rocketh/core` types only. The two fields come from the still-unreleased changeset of `per-chain-confirm-and-dev-chain-default`, so no published API changes type.
- **Unverified fork (option A, as you answered).** Every fork question not explicitly set to `true` becomes `'unless-verified-fork'`. That covers `false` and keys left out. So an unverified fork asks both questions whatever `whenForked.confirm` says, and a test pins `whenForked.confirm: false` still asking.
- **The node is asked only when a question depends on it.** With `--skip-prompts`, or with `whenForked.confirm: true` on both questions, no `anvil_nodeInfo` / `hardhat_metadata` call is sent and no line is printed. The alternative was to always ask on a fork, so the "not confirmed" line would also warn a user who asked to be asked anyway. I kept the line's purpose to "why rocketh is asking now".
- **Order and acceptance rule.** `anvil_nodeInfo` is tried first, then `hardhat_metadata`. A fork counts as confirmed by a non-empty string `forkConfig.forkUrl`, or by a non-null object `forkedNetwork`. These are the fields measured above. The provider's `request` is widened locally, like the existing `evm_mine` / `hardhat_impersonateAccount` calls (`type-the-dev-node-methods` is still in backlog).
- **Wording of the line.** Core cannot tell `--is-fork` from `HARDHAT_FORK`, so the line names both and points at `environments.<name>.whenForked.rpcUrl`. It is printed with `console.log`, as user notices are (ADR 0009).
- **`overrides.confirm` is ignored on a fork,** not only `chains[<forked id>].confirm`, because the task says to read `whenForked.confirm` alone. `chains[31337].confirm` (the local dev node's entry) is ignored too, and tests pin all three.
