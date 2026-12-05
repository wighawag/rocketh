---
title: '--export-all <path> on rocketh and hardhat deploy'
slug: deploy-run-export-all-flag
spec: export-inside-the-run
blockedBy: [deploy-run-export-flag]
covers: [1]
---

## What to build

hardhat-deploy v1's `deploy --export-all <file>` (and the `export --export-all` task) wrote every network's deployments into one file at the end of the deploy run. This slice adds `--export-all <path>` to BOTH `rocketh` and `hardhat deploy`, running in the end-of-run export step that `deploy-run-export-flag` built, and writing the all-environment shape that `rocketh-export-all-environments` built: `{[chainId]: {[environmentName]: entry}}`, each `entry` equal to the single-environment export, covering every folder under the deployments folder except dotfiles and folders with no deployment.

Rules:

- Same format vocabulary as `--export` (extension picks the object form, comma-separated paths, unknown extension refused before the run starts).
- `--named-exports` is REFUSED with `--export-all`, before the run starts: named exports take the deployments' names, which collide across environments. The refusal holds whenever both flags are given, even if an `--export` path is also given in the same run (the spec states it as "`--named-exports` is refused with `--export-all`"; `--named-exports` is one run-wide switch).
- Same skip rules as `--export`: only after a successful run that saved its deployments, never on a fork run, never on an in-memory run, the previous file untouched and a message printed when skipped. An all-environment export over a folder with no deployment anywhere is skipped with a message, not fatal.
- `--export` and `--export-all` may both be given in one run; both are written.
- An all-environment write that FAILS in the step (a file-system error, for example) follows the same step-wide failure rule `deploy-run-export-flag` settled (answered: a failed export makes the run exit non-zero, after every export was attempted): reported with the path, the previous file untouched, the run's outcome as that rule says. Nothing new to decide here.

Refusing `--named-exports` whenever `--export-all` is given, even alongside `--export`, is a reading of the spec, not stated by it: record it in `## Decisions`.

On `rocketh`, `RockethCLIOptions` gains the `--export-all` key, as for `--export` (`cli-tags.test.ts` pins that set).

## Acceptance criteria

- [ ] `rocketh -e <env> --export-all all.ts` after a successful saving run writes the same file `rocketh-export --all --out all.ts` writes, including the environments the run did not touch.
- [ ] `hardhat deploy --export-all all.ts` maps to the same run parameters and so the same file.
- [ ] `--export-all` with `--named-exports` is refused before the run starts, on both commands; an unknown extension likewise.
- [ ] Skipped (message printed, previous file untouched) after a run that threw, on a fork run, on an in-memory run, with `--save-deployments false`.
- [ ] `--export` and `--export-all` together write both files.
- [ ] The migration capability map (`hardhat-deploy/migration/index.md`, the `--export-all` part of the `deploy --export` row and the `export --export-all` row) moves from "not supported" to `--export-all` (and `rocketh-export --all` for the standalone task); `documentation/exporting-and-verifying/`, `documentation/reference/cli/` and the `hardhat deploy` task page (`hardhat-deploy/deploy-task/`) document `--export-all`.
- [ ] Integration tests that serve as documentation.
- [ ] A `minor` changeset for `@rocketh/node` and `hardhat-deploy`; `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.
- [ ] Tests write only into temp folders.

## Blocked by

- `deploy-run-export-flag` (the end-of-run export step and the flag plumbing on both commands).

## Prompt

You are building a slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): `--export-all <path>` on both deploy commands. The end-of-run export step already exists in `@rocketh/node`'s `loadAndExecuteDeploymentsFromFiles` (from `deploy-run-export-flag`), and the all-environment writer exists in `@rocketh/node` (from `rocketh-export-all-environments`; it is what `rocketh-export --all` calls).

Add `--export-all` to the `rocketh` CLI options and the `hardhat deploy` task (`packages/hardhat-deploy/src/tasks/deploy.ts`, options declared in `packages/hardhat-deploy/src/index.ts`), refuse it with `--named-exports` before the run, and run it in the existing step under the existing skip rules. Update the migration capability map rows and the docs listed in the acceptance criteria.

Follow AGENTS.md and CONTEXT.md conventions (changeset by hand). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.
