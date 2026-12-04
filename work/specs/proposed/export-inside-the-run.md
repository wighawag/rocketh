---
title: 'Export inside the run: --export, --export-all, a formatter, and no confirmation on a dev chain'
slug: export-inside-the-run
humanOnly: true
needsAnswers: true
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) + the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked: this spec settles to its durable framing: Problem / Solution / User Stories / Out of Scope.)

<!-- open-questions -->

## Open questions

1. **What `--export-all` writes when two environments share a chain id.** A staging and a production environment can both be on Sepolia. v1's `--export-all` wrote, per chain id, a LIST of networks (`{[chainId]: [{name, chainId, contracts}]}`), which is honest but awkward to read; keying by environment name is simpler but not what a frontend looks up by. Leaning: key by chain id, then environment name (`{[chainId]: {[name]: {...}}}`), and let a formatter flatten it.
2. **Which environments `--export-all` covers.** Every folder under `deployments/`, or every environment the config declares that has records? Folders include ones no config declares any more (a renamed environment). Leaning: the folders, as v1 did, skipping dotfiles and empty ones, and naming in a warning any folder the config does not declare.
3. **How a CLI flag picks a format.** By the file extension (`.ts`, `.js`, `.json`, as `rocketh-export` writes today), plus `--export-format <module>` naming a module whose default export is the formatter? Or the formatter only through config, and the flags only the built-in formats? Leaning: extension for the built-ins; a custom formatter only through config, since a formatter is code and config is where code lives.
4. **What runs when.** Export only after a run that SUCCEEDED, so a run that threw (a deferred step included) does not publish addresses of an unfinished deployment? Leaning yes, with the existing export left untouched, and a line in the output saying the export was skipped and why. And never on a fork run, which saves nothing and must not overwrite the frontend's file with a rehearsal's addresses, nor on an in-memory run, unless the user asks for it explicitly (`--export` given on the command line counts as asking).
5. **Whether an in-run export verifies by default.** Inside a run the provider is already connected, so the `--verify` check (`eth_chainId`, `eth_getCode` at every address) costs little. Leaning: on by default for `--export` (this environment), off for the other environments of `--export-all` (they may have no reachable RPC), with a flag to turn each way.
6. **Config shape and precedence.** `export: [{file, all?: true, format?: (data) => string}]` in `rocketh/config.ts`, alongside flags on the command line. Do flags ADD to the configured exports or REPLACE them? Leaning: add, since a project's configured export (its frontend file) should not silently stop because someone also asked for a one-off file.
7. **The dev-chain confirmation rule.** Skip the confirmation when the CONNECTED chain reports a dev id (31337 or 1337), or when the run is in memory. Does `--reset` keep asking on a dev chain (it deletes records, which on a long-lived local node may matter), or skip like the rest? Leaning: skip both; a dev chain's records are cheap to rebuild.

## Problem Statement

A project whose frontend reads its contracts from a generated file needs that file to be fresh after every deployment, for every chain the frontend supports. hardhat-deploy v1 did that inside the deploy run: `deploy --export <file>` wrote the network's deployments, `deploy --export-all <file>` (and the `export --export-all` task) wrote every network into one file. rocketh dropped both: the migration capability map (`hardhat-deploy/migration/`) lists `deploy --export`, `--export-all` and `export --export-all` as "not supported", and the replacement is running `rocketh-export -e <environment>` after the deploy, one environment per export, in one of its fixed formats.

So a project that wants the v1 behaviour has to build it: wrap the deploy task (Hardhat's `overrideTask("deploy")`) to run an exporter afterwards, and write that exporter itself, scraping `deployments/` by hand because `rocketh-export` neither combines environments nor accepts another output shape. Such scrapers then depend on rocketh's folder layout, which is an internal detail (a run-once script's `.migrations.json` in the same folder breaks one that takes every `.json` file for a contract). The wrapper also does not run under the `rocketh` command, so the two ways of deploying give different results.

Separately, rocketh asks for confirmation (the environment, the chain, the gas prices) before every run except one on Hardhat's in-memory network. That includes a local dev node (`hardhat node`, anvil) on 31337, which is where a developer deploys most often, and where the question protects nothing. v1 never asked. A project moving to v2 therefore tends to pass `--skip-prompts` on every deploy to get its local loop back, which also removes the confirmation from live deploys, where it matters, and (since `--skip-prompts` forces `--on-unknown-signer throw`) turns a pause for a Safe into a throw.

## Solution

1. **`--export <file>` and `--export-all <file>` on both `hardhat deploy` and `rocketh`.** After a successful run, `--export` writes this environment's deployments, `--export-all` every environment's, in the built-in format the extension names, using the same code as `rocketh-export`. `rocketh-export` gains `--all` for the same multi-environment output outside a run.
2. **Exports in config.** `export` entries in `rocketh/config.ts` run after every successful run, under either command, so a project's frontend file is regenerated with no wrapper and no task override.
3. **A formatter.** A config export may give a `format` function, which receives the documented export data (what `rocketh-export` builds today, per environment, and keyed per chain for `all`) and returns the file's contents. A project keeps only the code for its own schema, and never reads `deployments/` itself. The data handed to a formatter becomes a documented, versioned shape: that is the commitment, instead of exposing `loadDeploymentsFromFiles` or the export's internal verify helper.
4. **No confirmation on a dev chain.** When the connected chain reports 31337 or 1337, or the run is in memory, rocketh does not ask. Every other chain still does, so a project no longer needs `--skip-prompts` for its local loop, and live deploys keep their confirmation (and their pause for a Safe).

## User Stories

1. As a developer whose frontend imports a generated contracts file, I want `--export` / `--export-all` on the deploy command, as in v1, so the file is regenerated by the deployment that changed it.
2. As a project maintainer, I want the export declared once in config, so `hardhat deploy` and `rocketh` produce the same file and no task override is needed.
3. As a project with its own frontend schema, I want to give rocketh a formatter and receive documented data, so I do not maintain a scraper of rocketh's folder layout.
4. As a developer deploying to a local node, I want no confirmation there, so I never need `--skip-prompts` and keep the confirmation on live networks.
5. As an agent deploying for a user, I want a live deploy to stop and ask when there is no terminal, rather than proceed because a project disabled prompts globally.

## Out of Scope

- An encrypted keystore for the deployer key. Under Hardhat, Hardhat 3's own keystore (`configVariable` with `hardhat-keystore`) already gives rocketh the account through Hardhat's provider; for the `rocketh` command without Hardhat, accounts are the subject of spec `environment-accounts`.
- Any output shape specific to one project: those are formatters, written by the project.
- v1's `--watch` and the `node` task override.

## Further Notes

- The motivating pattern is public: a frontend-plus-contracts starter kit on hardhat-deploy v2 wraps the deploy task to run its own exporter after every deploy, scrapes `deployments/`, and passes `--skip-prompts` on every deploy (scaffold-eth-2 at `875d3512576b04cb1a2debaba6530181ceafbd98`: `templates/solidity-frameworks/hardhat/packages/hardhat/hardhat.config.ts.template.mjs`, `scripts/generateTsAbis.ts`, `scripts/runHardhatDeployWithPK.ts`). Its maintainers have opened discussions about leaning on native rocketh; this spec is what rocketh would offer, for any project of that shape.
- The confirmation is set by `askBeforeProceeding` (`packages/rocketh-node/src/cli-options.ts`, `packages/hardhat-deploy/src/tasks/deploy.ts`, the latter forcing `skipPrompts` only for `edr-simulated`) and asked in `packages/rocketh/src/executor/index.ts`.
- Related: spec `deploy-and-upgrade-hooks` asks for a post-run hook. An in-run export could be the first built-in user of such a hook, or stand alone; decide when that spec is answered.
