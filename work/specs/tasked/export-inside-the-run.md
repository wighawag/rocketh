---
title: 'Export inside the run (--export, --export-all, a formatter), and a per-chain confirm setting'
slug: export-inside-the-run
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) + the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked: this spec settles to its durable framing: Problem / Solution / User Stories / Out of Scope.)

## Problem Statement

A project whose frontend reads its contracts from a generated file needs that file to be fresh after every deployment, for every chain the frontend supports. hardhat-deploy v1 did that inside the deploy run: `deploy --export <file>` wrote the network's deployments, `deploy --export-all <file>` (and the `export --export-all` task) wrote every network into one file. rocketh dropped both: the migration capability map (`hardhat-deploy/migration/`) lists `deploy --export`, `--export-all` and `export --export-all` as "not supported", and the replacement is running `rocketh-export -e <environment>` after the deploy, one environment per export, in one of its fixed formats.

So a project that wants the v1 behaviour has to build it: wrap the deploy task (Hardhat's `overrideTask("deploy")`) to run an exporter afterwards, and write that exporter itself, scraping `deployments/` by hand because `rocketh-export` neither combines environments nor accepts another output shape. Such scrapers then depend on rocketh's folder layout, which is an internal detail (a run-once script's `.migrations.json` in the same folder breaks one that takes every `.json` file for a contract). The wrapper also does not run under the `rocketh` command, so the two ways of deploying give different results.

Separately, rocketh asks for confirmation (the environment, the chain, the gas prices) before every run except one on Hardhat's in-memory network, and again before `--reset` deletes records. That includes a local dev node (`hardhat node`, anvil, on 31337, 1337 or a fresh id of the local dev range of ADR 0020), which is where a developer deploys most often, and where the question protects nothing. v1 never asked. A project moving to v2 therefore tends to pass `--skip-prompts` on every deploy to get its local loop back, which also removes the confirmation from live deploys, where it matters, and (since `--skip-prompts` forces `--on-unknown-signer throw`) turns a pause for a Safe into a throw. The same holds for a rehearsal on a fork, which sends nothing to a live chain and saves nothing, yet every `rocketh --is-fork` run asks.

## Solution

1. **`--export <path>` and `--export-all <path>` on both `hardhat deploy` and `rocketh`.** After a successful run that saves its deployments, `--export` writes this environment's deployments, `--export-all` every environment's.
2. **One format vocabulary for both commands.** The path's extension picks the object form (`.ts`, `.js`, `.json`), and `--named-exports` switches a `.ts` / `.js` output to one named export per deployment. `rocketh-export` gains `--out <path>` (the same rule), `--all` (every environment; `-e` is then not required) and `--named-exports`, and keeps `--ts`, `--js`, `--json`, `--tsm` and `--jsm` as they are.
3. **Exports in config.** An `export` list in `rocketh/config.ts`, whose entries run after every successful run that saves its deployments, under either command, so a project's frontend file is regenerated with no wrapper and no task override.
4. **A formatter.** A config entry may give a `format` function, which receives the documented export data and returns the file's contents. A project keeps only the code for its own schema, and never reads `deployments/` itself. The data handed to a formatter becomes a documented, versioned shape: that is the commitment, instead of exposing `loadDeploymentsFromFiles` or the export's internal verify helper.
5. **A per-chain `confirm` setting, with defaults that need no `--skip-prompts` locally.** `confirm: boolean | {run?: boolean, reset?: boolean}` on a chain says whether rocketh asks before a run and before `--reset`. A dev chain and a verified fork run default to never asking; every other chain keeps asking, as today. This is a breaking change for anyone who answers the prompt on a dev node today; `confirm: true` restores it.
6. **Documentation.** The migration capability map (`hardhat-deploy/migration/index.md`, the rows for `deploy --export`, `--export-all` and `export --export-all`) moves from "not supported" to the new flags; `documentation/exporting-and-verifying/` documents `--export`, `--export-all`, `--named-exports`, `rocketh-export --out` / `--all`, the config entry and the formatter's data; `documentation/reference/cli/` and the `hardhat deploy` task page list the new flags; the CLI reference's confirmation section and `documentation/environments/` (chains) document `confirm` and its defaults; `documentation/fork-runs/` documents the fork default and `whenForked.confirm`.

> Tasked. The implementation and testing detail moved to the tasks in `work/tasks/` whose `spec:` is `export-inside-the-run` (`rocketh-export-out-and-named-exports`, `rocketh-export-all-environments`, `deploy-run-export-flag`, `deploy-run-export-all-flag`, `exports-declared-in-config`, `export-formatter-in-config`, `per-chain-confirm-and-dev-chain-default`, `verified-fork-run-does-not-ask`); the durable rationale for the all-environment shape and the formatter data lands in ADRs written by those tasks.

## User Stories

1. As a developer whose frontend imports a generated contracts file, I want `--export` / `--export-all` on the deploy command, as in v1, so the file is regenerated by the deployment that changed it.
2. As a project maintainer, I want the export declared once in config, so `hardhat deploy` and `rocketh` produce the same file and no task override is needed.
3. As a project with its own frontend schema, I want to give rocketh a formatter and receive documented data, so I do not maintain a scraper of rocketh's folder layout.
4. As a developer deploying to a local node or rehearsing on a fork, I want no confirmation there by default, so I never need `--skip-prompts` and keep the confirmation on live networks; and as one who wants it back on a long-running node, I want `confirm: true` on that chain.
5. As an agent deploying for a user, I want projects to have no reason to pass `--skip-prompts` on every deploy, so a live deploy without a terminal stops and names `--skip-prompts` (as it already does) instead of proceeding silently.

## Out of Scope

- An encrypted keystore for the deployer key. Under Hardhat, Hardhat 3's own keystore (`configVariable` with `hardhat-keystore`) already gives rocketh the account through Hardhat's provider; a keystore for the `rocketh` command without Hardhat is not specified anywhere yet and is unrelated to export.
- Any output shape specific to one project: those are formatters, written by the project.
- v1's `--watch` and the `node` task override.
- Making a saving fork run an error: that is ADR 0023 and its own task, which this spec relies on.
- A granular `--skip-prompts`: the per-chain `confirm` setting gives the granularity; a run-wide flag means "ask nothing".

## Further Notes

- The motivating pattern is public: a frontend-plus-contracts starter kit on hardhat-deploy v2 wraps the deploy task to run its own exporter after every deploy, scrapes `deployments/`, and passes `--skip-prompts` on every deploy (scaffold-eth-2 at `875d3512576b04cb1a2debaba6530181ceafbd98`: `templates/solidity-frameworks/hardhat/packages/hardhat/hardhat.config.ts.template.mjs`, `scripts/generateTsAbis.ts`, `scripts/runHardhatDeployWithPK.ts`). This spec is what rocketh offers any project of that shape.
- The confirmation is set by `askBeforeProceeding` (`packages/rocketh-node/src/cli-options.ts`, `packages/hardhat-deploy/src/tasks/deploy.ts`, the latter forcing `skipPrompts` only for `edr-simulated`) and asked in `packages/rocketh/src/executor/index.ts`.
