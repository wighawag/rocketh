---
title: '--export <path> on rocketh and hardhat deploy: the end-of-run export step and its skip rules'
slug: deploy-run-export-flag
spec: export-inside-the-run
blockedBy: [rocketh-export-all-environments, per-chain-confirm-and-dev-chain-default, verified-fork-run-does-not-ask]
covers: [1]
---

## Answered questions (maintainer)

1. **A failed export makes the run exit non-zero (option B).** Every export request and the `--write-transactions` sink are still attempted first; the message says which request and path failed and that the deployment itself succeeded and was saved; the previous file is left untouched; on `hardhat deploy` the failure surfaces as a `HardhatPluginError`. This is ONE rule for the whole step (built-in formats, `--export-all`, config entries and formatters). Skips are not failures and never change the outcome.

## What to build

hardhat-deploy v1's `deploy --export <file>` wrote the network's deployments at the end of the deploy run. rocketh dropped it (the migration capability map lists it as "not supported"), so a project wraps the deploy task and runs an exporter afterwards. This slice adds `--export <path>` to BOTH `rocketh` and `hardhat deploy`, and builds the end-of-run export STEP that the later slices (`--export-all`, config exports) plug into.

**The step lives in `@rocketh/node`,** in `loadAndExecuteDeploymentsFromFiles` (the function both CLIs go through, in `@rocketh/node`'s executor), after the scripts return, next to the `--write-transactions` sink, which is already written once, at the end, only on success. NOT in `rocketh`'s executor, which may not touch a filesystem (ADR 0002), and NOT as a hook: spec `deploy-and-upgrade-hooks` covers hooks around a deploy or an upgrade and puts export out of its scope. It calls the shared writer in `@rocketh/node` (from `rocketh-export-out-and-named-exports`). The run's parameters carry the export request (for example an `export` list on `NodeExecutionParams`); keep it a Node-only parameter, not a core `ExecutionParams` field.

**Format:** the same vocabulary as `rocketh-export --out`: the extension picks the object form (`.ts`, `.js`, `.json`), several comma-separated paths, and `--named-exports` switches `.ts` / `.js` to one named export per deployment and is refused with `.json`. A path with another extension, or `--named-exports` with `.json`, is refused BEFORE the run starts (before compiling, on `hardhat deploy`), using the writer's validation function.

**When an export runs, and when it is skipped:**

- Only after a run that SUCCEEDED. A run that threw (a step deferred under the `throw` policy included) does not publish the addresses of an unfinished deployment: the previous file is left untouched, and the output says the export was skipped and why. A run in which `catchUnknownSigner` caught a deferral returned normally, so it counts as succeeded and exports what is recorded (which describes the chain as it is, the proxy still on its old implementation for example); each deferral is already printed where it is caught.
- Only when the run SAVED its deployments: not an in-memory run, not `hardhat deploy --save-deployments false`. Skipped with a message otherwise.
- NEVER on a fork run: a fork's records are a rehearsal; the output says the export was skipped on a fork. ADR 0023 (a fork run does not save) makes a saving fork impossible, so the rule needs no exception. This departs from v1, which exported an in-memory run's unsaved deployments (what `hardhat node --export` relied on).
- When the environment's folder holds NO deployment after the run (the condition `rocketh-export` reports as `NoDeploymentsError`: a run whose scripts deployed nothing into an environment that had nothing), the export is skipped, not fatal: the deploy still succeeds and the output says the export was skipped and why. This is about what the folder HOLDS, not about what this run deployed: a re-run that deploys nothing new over existing records still exports them (that is how a project adding `--export` to an already-deployed environment gets its file).
- An export that FAILS inside the step (as opposed to being skipped) follows the rule answered above (the run exits non-zero), reported with the request and path, the previous file left untouched.
- No on-chain verification inside a run. Right after a deployment a load-balanced RPC can still answer from a node that has not seen the new blocks, so checking `eth_chainId` and the code at every address would fail good deployments. Verification stays opt-in from `rocketh-export --verify`, run later. The run passes no provider to the writer.

The skip messages are user-facing notices and go to the console as ADR 0009 says.

**On `hardhat deploy`:** the task (`packages/hardhat-deploy/src/tasks/deploy.ts`, whose `RunActionArguments` has a `// TODO? export?: string;` placeholder; options declared in `packages/hardhat-deploy/src/index.ts`) gains `--export` and `--named-exports`, passed through to `loadAndExecuteDeploymentsFromFiles`. Note that the `per-chain-confirm-and-dev-chain-default` and `verified-fork-run-does-not-ask` tasks also edit this task file (the `skipPrompts` handling); keep your change to the options and the parameters passed to the run.

**On `rocketh`:** `@rocketh/node`'s CLI options (`cli-options.ts`, `toExecutionParams`) gain `--export` and `--named-exports`, and `RockethCLIOptions` gains the keys (`cli-tags.test.ts` pins that set).

## Acceptance criteria

- [ ] `rocketh -e <env> --export out.ts` after a successful saving run writes the same file `rocketh-export -e <env> --out out.ts` writes for the same records; likewise `.js` and `.json`, and `--named-exports` on `.ts` / `.js`.
- [ ] `hardhat deploy --export out.ts` writes the same file as `rocketh --export out.ts` for the same records (an integration test through `loadAndExecuteDeploymentsFromFiles` with the parameters each CLI builds is enough; the point is that both CLIs map their flags to the same parameters).
- [ ] An unknown extension, or `--named-exports` with `.json`, is refused before the run starts, on both commands.
- [ ] The export is skipped, the previous file left untouched and a message printed, after: a run that threw; a fork run; an in-memory run; `--save-deployments false`; a run after which the environment holds no deployment. A re-run that deploys nothing new over existing records still exports them. The deploy's own result (success or the original error) is unchanged in each case.
- [ ] A run in which `catchUnknownSigner` caught a deferral exports what is recorded.
- [ ] An export that fails in the step (for example `--named-exports` over a deployment name that is not a valid identifier) is reported with its path, leaves the previous file untouched, and affects the run's outcome as answered above; a test pins it.
- [ ] No provider is passed to the writer from a run (no on-chain verification).
- [ ] The migration capability map (`hardhat-deploy/migration/index.md`, the `deploy --export` row) moves from "not supported" to the new flag (the `--export-all` rows are `deploy-run-export-all-flag`'s); `documentation/exporting-and-verifying/` documents `--export`, `--named-exports` and the skip rules (including the fork skip); `documentation/reference/cli/` and the `hardhat deploy` task page (`hardhat-deploy/deploy-task/`) list the new flags.
- [ ] Integration tests that serve as documentation, under `createTestEnvironment` where the executor is involved.
- [ ] A `minor` changeset for `@rocketh/node` and `hardhat-deploy`; `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.
- [ ] Tests write only into temp folders and assert the previous file is untouched where the export is skipped.

## Blocked by

- `rocketh-export-all-environments` (the writer and its validation live in `@rocketh/node`; serialized because both edit the writer).
- `per-chain-confirm-and-dev-chain-default` (serialized only to avoid conflicts: both edit the CLI reference page near the `rocketh` options and the confirmation section).
- `verified-fork-run-does-not-ask` (serialized only to avoid conflicts: both edit `packages/hardhat-deploy/src/tasks/deploy.ts`, the deploy-task page and the CLI reference's confirmation section).

## Prompt

You are building a slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): `--export <path>` on both deploy commands. The export writer lives in `@rocketh/node` (moved there by `rocketh-export-out-and-named-exports`, extended by `rocketh-export-all-environments`), with a path-validation function for the format rule.

Add the end-of-run export step in `@rocketh/node`'s `loadAndExecuteDeploymentsFromFiles`, next to the `--write-transactions` sink (read its comment: it is written once, at the end, only on success, and the same reasoning applies). Add `--export` and `--named-exports` to the `rocketh` CLI options and to the `hardhat deploy` task, validate paths before the run, and implement the skip rules in "What to build" (failed run, fork, in-memory, not saving, the environment holding no deployment after the run) and the failure rule the answered question above (exit non-zero) settled, each with a console message and the previous file untouched. No on-chain verification in a run.

Verify, do not assume, how a run knows it saved (the resolved `saveDeployments`), that it is a fork (`environment.fork`) and that it is in-memory, by reading the code before relying on it (AGENTS.md: "Verify a claim about the code before you build on it"). Do not add `--export-all` (that is `deploy-run-export-all-flag`) nor config exports (`exports-declared-in-config`), but shape the step so a list of export requests (single-environment and all-environment, from flags and later from config) runs in it.

Follow AGENTS.md (no `any`, ESM, tests as documentation with `createTestEnvironment`) and CONTEXT.md conventions (changeset by hand). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.

## Decisions

- **The request shape is `RunExportRequest = {out: string[]; namedExports?: boolean}`, on `NodeExecutionParams.export`.** It is a list so `--export-all` and config exports can add entries later (for example an `all: true` flag or a `format` function) and run in the same step. The alternative was a discriminated union now; I left that out because there is only one kind of request so far and the later slices can add the discriminant. This touches `deploy-run-export-all-flag` and `exports-declared-in-config`.
- **One shared flag parser, `parseExportOption`, exported from `@rocketh/node` and called by both commands.** This is what makes the two commands hand the run identical parameters. It follows the `parseFeeOption` precedent, not the duplicated-`--tags` one. It adds three new refusals, all raised before the run:
  - `--named-exports` without `--export`, with a message that names `--export` (the writer's own message talks about `--out`);
  - an `--export` value that names no path;
  - (programmatic callers only) a request with an empty path list, as a plain `Error`.
- **"Saved" means the run's resolved `env.context.saveDeployments`.** An in-memory run is skipped because it resolves to not saving. One consequence: `hardhat deploy --save-deployments true` on an in-memory network does save, so it exports. The alternative was to detect "in-memory" separately, but core has no such field and the rule as written is about saving. Fork is checked first only so its message names the fork. There is one shared message for in-memory and `--save-deployments false`.
- **New error `RunExportError`, a plain `Error`, not an `ExportError`.** It describes the run's outcome, not a writer refusal, and it carries each failed request with its error. The `rocketh` bin prints it without a stack trace; `hardhat deploy` wraps it in a `HardhatPluginError`. Export failures are attempted after the `--write-transactions` file, so a failed export never costs the run that file.
- **The run's tests go through the real `loadAndExecuteDeploymentsFromFiles` with a mock node, not `createTestEnvironment`.** `createTestEnvironment` builds an environment directly and never reaches this Node entry point. This is the same approach `write-transactions.test.ts` uses, and it avoids adding `@rocketh/test-utils` as a dev dependency of `@rocketh/node` (AGENTS.md says to ask first for new dependencies). For the same reason, the `catchUnknownSigner` test imports `packages/rocketh-unknown-signer/src/index.ts` by absolute path from its generated `.ts` script rather than declaring the package as a dependency.
- **The skip notices go to `console.warn` (ADR 0009). A successful export prints nothing**, matching the `--write-transactions` file, which also prints nothing on success.
