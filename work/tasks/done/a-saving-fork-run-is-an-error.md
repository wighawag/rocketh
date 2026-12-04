---
title: 'A fork run asked to save is an error'
slug: a-saving-fork-run-is-an-error
blockedBy: []
---

## What to build

Implement ADR 0023 (`docs/adr/0023-a-fork-run-does-not-save.md`): an explicit `saveDeployments: true` together with a fork run is an error, raised before any script runs, with a message that names the fix (declare a separate environment for a long-lived fork, deployed to without `--is-fork`).

Today an explicit value wins over the fork default in core (`packages/rocketh/src/executor/index.ts`, where `saveDeployments` is resolved: "An explicit `executionParameters.saveDeployments` is still read first, so 'I know what I am doing, write it' stays expressible on a fork"); the `rocketh` CLI exposes it as `--is-fork --save-deployments` (`packages/rocketh-node/src/cli-options.ts`); and `hardhat deploy` silently forces `false` on a fork (`packages/hardhat-deploy/src/tasks/deploy.ts`, `saveDeployments: isFork ? false : saveDeployments`), so `--save-deployments true` with `HARDHAT_FORK` is ignored without a word.

## Acceptance criteria

- [ ] Core refuses an explicit `saveDeployments: true` with a fork (any way the fork is declared), before any script runs, with an error naming the separate-environment fix. The fork default (`false`) and an explicit `false` are unchanged.
- [ ] `rocketh -e <network> --is-fork --save-deployments` fails with that error and exit code 1.
- [ ] `hardhat deploy --save-deployments true` with `HARDHAT_FORK` fails with the same error instead of being ignored. Only an explicit `--save-deployments true` counts: the task starts from its own `saveDeployments = true`, so on a fork it passes `undefined` unless the flag was given, and core's fork default applies; otherwise every `HARDHAT_FORK` run would raise the error. The `isFork ? false : saveDeployments` guard and its comment are updated to match.
- [ ] Tests cover the three paths (core, the `rocketh` CLI, the hardhat task), written as integration tests that document the behaviour, using `createTestEnvironment` where the executor is involved.
- [ ] Documentation: `documentation/fork-runs/` ("A fork does not SAVE", the escape-hatch paragraphs) states the error and the separate-environment pattern instead of the hatch; `documentation/reference/cli/` and `hardhat-deploy/deploy-task/` describe `--save-deployments` on a fork as an error; any other page that presents the hatch (`grep` for `--save-deployments` and `saveDeployments: true` in `documentation/` and `hardhat-deploy/`) is corrected; `documentation/reference/errors/` documents the new error if that page lists run errors of its kind; the `fork run` entry of `CONTEXT.md` (which says an explicit `saveDeployments` still wins) is updated.
- [ ] A changeset for `rocketh`, `@rocketh/node` and `hardhat-deploy` saying this is a breaking change (a previously accepted combination now fails), flagged for the maintainer to confirm the bump (`CONTEXT.md`, Conventions).
- [ ] `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass; `pnpm docs:build` passes when a rocketh-website checkout is available.

## Blocked by

- None, can start immediately.

## Prompt

Goal: a fork run can never write its rehearsal into the live network's deployment records. Read ADR 0014 and ADR 0023 first, then `AGENTS.md` and `CONTEXT.md`. The repository is public: no names of people, employers or funders. Never write em dashes; write Markdown paragraphs as single lines. Bound every exploratory shell command with `timeout` and cap its output; never grep recursively over node_modules, dist, .git or the hardhat-deploy-v1-artifacts folders.

FIRST, check this task against current reality: if the explicit-save path on a fork has already changed, route the task to needs-attention with the discrepancy as the reason.

RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT. Do not write the done record, commit message or PR body yourself.

## Decisions

- **A plain `Error` plus an exported check, not a new error class.** `refuseSavingAForkRun` throws a plain `Error`, like the "Refusing to reset on a fork run" error next to it. It is exported from `rocketh` so the CLI and the hardhat task can refuse at their own boundary with the same message, the way `resolveRunFeeDefaults` is used. Alternative: an exported class (like `UnresolvableAccountsError`) that `runFromCLI` and hardhat-deploy would catch. I didn't do that because nothing needs to tell this error apart programmatically. Touches: `rocketh`'s public exports, `@rocketh/node` `toExecutionParams`, the hardhat `deploy` task.
- **The CLI refuses at its option boundary as well as in core.** Without that, the run would call the fork node before core refuses, so a fork node that isn't running would show a different error first. It also avoids an uncaught stack trace. To make exit code 1 testable I moved the bin's try/catch into `executionParamsFromCLI` in `cli-run.ts`; behaviour is unchanged. Alternative: let core's error escape `runFromCLI`, which exits 1 with a stack trace.
- **The hardhat task refuses before compiling.** `refuseSavingAForkRun` is wrapped in a `HardhatPluginError`, the same pattern as the fee options. The message is core's, with Hardhat's usual plugin prefix in front.
- **`createTestEnvironment` no longer defaults `saveDeployments: true` on a fork.** Needed because the harness was itself building the combination that is now refused, which broke 5 fork tests in `@rocketh/read-execute` and `@rocketh/unknown-signer`. Alternative: change each of those tests. Touches `@rocketh/test-utils`, which got a patch changeset.
- **The message names both ways of declaring a fork.** It says "no --is-fork, no HARDHAT_FORK" so one message serves every entry point. The example environment name it suggests is `<network>-fork`, following ADR 0023.
