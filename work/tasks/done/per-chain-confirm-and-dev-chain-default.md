---
title: 'A per-chain confirm setting, and a dev chain that does not ask by default'
slug: per-chain-confirm-and-dev-chain-default
spec: export-inside-the-run
blockedBy: []
covers: [4, 5]
---

## What to build

rocketh asks for confirmation (the environment, the chain, the gas prices) before every run except one on Hardhat's in-memory network, and again before `--reset` deletes records. That includes a local dev node (`hardhat node`, anvil, on 31337, 1337 or a fresh id of the local dev range of ADR 0020), where the question protects nothing and where a developer deploys most often. v1 never asked. A project moving to v2 therefore tends to pass `--skip-prompts` on every deploy, which also removes the confirmation from live deploys, where it matters, and (since `--skip-prompts` forces `--on-unknown-signer throw`) turns a pause for a Safe into a throw.

This slice adds a per-chain `confirm` setting and makes a dev chain default to not asking. Fork runs are the next task (`verified-fork-run-does-not-ask`); here a fork run's behaviour is UNCHANGED (an `--is-fork` run asks unless `--skip-prompts`; a `HARDHAT_FORK` run does not ask today, because the hardhat task treats its `edr-simulated` network as in-memory and forces `skipPrompts`), and `chains[<forked id>].confirm` must NOT be applied to a fork run (it describes the live chain; the final rule reads only `whenForked.confirm` on a fork).

**The setting:** `confirm?: boolean | {run?: boolean, reset?: boolean}` on `ChainUserConfig` in `@rocketh/core` (so also available in `environments.<name>.whenForked`, which is `Omit<ChainUserConfig, 'info'>`, and in `environments.<name>.overrides`). `false` never asks, `true` always asks both, an object sets each question and a key it leaves out keeps its default. `run` is the one confirmation before the run (environment, chain, gas prices); `reset` the one before `--reset` deletes records. Off a fork, `confirm` is read from the run's resolved chain configuration (`chains[<id>]`, then `environments.<name>.overrides`). This core type change is required by the spec (its solution item 5 puts `confirm` on a chain, and chain configuration is typed in `@rocketh/core`).

**Defaults:**

- A DEV CHAIN never asks (`{run: false, reset: false}`). A dev chain is the chain id the node reports when `isDevNodeChainId(config, chainIdTheNodeReports)` (in `rocketh`'s `environment/dev-run.ts`) holds: 31337, 1337 and the local dev range of ADR 0020 (`313370000000000` to `313379999999999`), an id of that range the user describes in `chains` being a real network (so it asks). A dev run (`isDevRun`) whose node reports an id of the range reads its configuration from `chains[31337]` (`devRunConfigurationChainId`, ADR 0020), so `chains[31337].confirm` also governs fresh dev ids there; outside a dev run, the override is read from the declared chain's configuration as for any chain.
- An in-memory run never asks, as today (the `hardhat deploy` task keeps forcing `skipPrompts` for a plain `edr-simulated` network).
- Every other chain asks both, as today.
- Each default is overridden by `confirm` on the chain's bucket.

**`--skip-prompts` is unchanged:** it skips every confirmation for that run and forces `--on-unknown-signer throw`. `confirm` NEVER changes the unknown-signer policy, so a dev chain that does not ask still pauses for a Safe when a terminal is attached.

The gate is in `rocketh`'s executor (the `askBeforeProceeding` block that prints the environment and asks the reset and gas-price questions). Today it is one boolean; it becomes two decisions (ask before the run, ask before the reset), resolved where the run's parameters and chain configuration are resolved (`resolveExecutionParams`, which today copies `askBeforeProceeding` into `ResolvedExecutionParams.askBeforeProceeding: boolean`, a core type in `packages/rocketh-core/src/types.ts`), from `askBeforeProceeding` (false under `--skip-prompts`), the chain's `confirm`, and the defaults above. With `confirm: {reset: true}` on a dev chain, `--reset` asks only the reset question. Verify that the node-reported chain id is available where you resolve this (it is, for the dev-run logic; confirm by reading the code).

**Carrying the two decisions means changing `ResolvedExecutionParams` in `@rocketh/core`** (replacing `askBeforeProceeding: boolean` with the two decisions, or keeping it and adding the reset one): that change is part of the same spec-required change and is allowed here. Choose the shape, update every place that builds a `ResolvedExecutionParams` or reads `askBeforeProceeding` (grep for it: `rocketh`'s executor, `@rocketh/forge`'s `solidity/index.ts`, `@rocketh/node`'s `environment/prompt.ts` comment, the existing `packages/rocketh/test/executor-ask-report.test.ts`, which asks on the mock chain and will need a non-dev chain or `confirm: true` to keep testing the prompt), and record the choice in `## Decisions`. `ExecutionParams.askBeforeProceeding` keeps its meaning (false under `--skip-prompts` = ask nothing).

**This is a breaking change** for anyone who answers the prompt on a dev node today; `confirm: true` restores it. The changeset says so and is flagged as breaking for the maintainer to confirm the bump (CONTEXT.md, Conventions; the previous breaking change in this 0.x line, `.changeset/a-saving-fork-run-is-an-error.md`, is the model).

Note: the resolved `ChainConfig` (`packages/rocketh/src/environment/chains.ts`) does not carry `confirm`, so the gate reads `config.chains[...]` (and `overrides`) directly, or `ChainConfig` gains the field; record which in `## Decisions`.

## Acceptance criteria

- [ ] `ChainUserConfig` has `confirm?: boolean | {run?: boolean; reset?: boolean}` with JSDoc stating the semantics and defaults.
- [ ] A node reporting 31337, 1337 or an id of the local dev range does not ask, before a run or before `--reset`.
- [ ] `chains[31337].confirm: true` restores both questions on such a node (including a fresh dev id of the range during a dev run); `{reset: true}` restores only the reset question.
- [ ] An id of the range described in `chains` asks; a live chain asks both, as today; `confirm: false` on a live chain asks nothing.
- [ ] An in-memory `hardhat deploy` run does not ask, as today.
- [ ] A fork run behaves exactly as before this task (`--is-fork` asks unless `--skip-prompts`, `HARDHAT_FORK` does not ask), and `chains[<forked id>].confirm` does not change it.
- [ ] `--skip-prompts` still skips every question and forces `throw`; `confirm: false` leaves the resolved unknown-signer policy unchanged (a test pins both).
- [ ] The CLI reference's confirmation section (`documentation/reference/cli/`, "Before the run: the confirmation") states the new defaults and `confirm: true` to restore the prompt; `documentation/environments/` (chains) documents `confirm`.
- [ ] Integration tests that serve as documentation, written through `createExecutor(store, recordingPrompt).executeDeployScriptModules` with a prompt executor that records which questions were asked, as `packages/rocketh/test/executor-ask-report.test.ts` does. (`createTestEnvironment` cannot reach the gate: it calls `createEnvironment` directly, the gate is in `executeDeployScriptModules` and prompts through the executor's own `promptExecutor`, and `rocketh` cannot import `@rocketh/test-utils`.)
- [ ] A changeset marked breaking in its summary, with the bump flagged for the maintainer; `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.

## Blocked by

None, can start immediately.

## Prompt

You are building a slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): a per-chain `confirm` setting, with a dev chain not asking by default. The confirmation is asked in `packages/rocketh/src/executor/index.ts` (the `askBeforeProceeding` block before `loadDeployments`), set by `askBeforeProceeding` from `@rocketh/node`'s `cli-options.ts` (`toExecutionParams`) and from `packages/hardhat-deploy/src/tasks/deploy.ts` (which forces `skipPrompts` for an `edr-simulated` network). The dev-chain predicates are in `packages/rocketh/src/environment/dev-run.ts` (`isDevNodeChainId`, `isDevRun`, `devRunConfigurationChainId`); read ADR 0020 (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).

Add `confirm` to `ChainUserConfig` in `packages/rocketh-core/src/types.ts` (required by the spec; the only other core type you may change is `ResolvedExecutionParams`, to carry the two decisions, see "What to build"), resolve it into two decisions (before the run, before a reset) in `resolveExecutionParams`, and use them in the gate. Defaults and precedence are in "What to build". Leave fork runs exactly as they are; the next task, `verified-fork-run-does-not-ask`, gives them their own rule.

Read `CONTEXT.md` (`signer` / `signability`, the unknown-signer policy) before touching anything near `onUnknownSigner`: `confirm` must not change it.

Follow AGENTS.md (verify claims about the code before building on them; tests through `createExecutor` with a recording prompt executor, as `executor-ask-report.test.ts` does) and CONTEXT.md conventions (changeset by hand, breaking flagged). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.

## Decisions

- **Shape of `ResolvedExecutionParams`:** I replaced `askBeforeProceeding: boolean` with `askBeforeRun: boolean` and `askBeforeReset: boolean`. Why: any reader left on the old field now fails to compile instead of quietly meaning only "run". The alternative was to keep `askBeforeProceeding` as the run question and add a reset one, which would have left a misleading name. This affects code that builds or reads `ResolvedExecutionParams` by hand (a breaking type change, noted in the changeset). `ExecutionParams.askBeforeProceeding` is unchanged.
- **Where `confirm` is read:** I read `config.chains[connectedChainId].confirm` and `environments.<name>.overrides.confirm` directly, and did not add `confirm` to the resolved `ChainConfig`. Why: only the gate needs it, and it avoids widening a second core type. On a dev run `connectedChainId` is the dev bucket (`chains[31337]` for an in-range id); otherwise it is the node's id. The alternative was a new `ChainConfig.confirm` field. This touches no other task. The next task (`verified-fork-run-does-not-ask`) will read `whenForked.confirm` in the same function.
- **How `overrides.confirm` layers over `chains[...].confirm`:** the `overrides` value replaces the chain's whole value; the two objects are not merged key by key. Keys left out of the winning value fall back to the default. Why: this is how every other chain key layers except `properties`. The alternative was a key-by-key merge across the two layers.
- **The default follows the node's id, even outside a dev run:** an environment that declares no chain (`memory`) on a node reporting 31337 also asks nothing, because `isDevNodeChainId(config, nodeChainId)` holds. This follows the task's definition of a dev chain. Outside a dev run, `confirm` is read from that id's own bucket.
- **The environment summary prints before either question:** the summary line (environment, chain, tags) prints whenever either question is asked, so a reset-only confirmation (`{reset: true}`) still shows which environment it is about. The alternative was to print it only with the run question.
