---
title: 'Export inside the run: --export, --export-all, a formatter, and no confirmation on a dev chain'
slug: export-inside-the-run
humanOnly: true
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) + the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked: this spec settles to its durable framing: Problem / Solution / User Stories / Out of Scope.)

## Problem Statement

A project whose frontend reads its contracts from a generated file needs that file to be fresh after every deployment, for every chain the frontend supports. hardhat-deploy v1 did that inside the deploy run: `deploy --export <file>` wrote the network's deployments, `deploy --export-all <file>` (and the `export --export-all` task) wrote every network into one file. rocketh dropped both: the migration capability map (`hardhat-deploy/migration/`) lists `deploy --export`, `--export-all` and `export --export-all` as "not supported", and the replacement is running `rocketh-export -e <environment>` after the deploy, one environment per export, in one of its fixed formats.

So a project that wants the v1 behaviour has to build it: wrap the deploy task (Hardhat's `overrideTask("deploy")`) to run an exporter afterwards, and write that exporter itself, scraping `deployments/` by hand because `rocketh-export` neither combines environments nor accepts another output shape. Such scrapers then depend on rocketh's folder layout, which is an internal detail (a run-once script's `.migrations.json` in the same folder breaks one that takes every `.json` file for a contract). The wrapper also does not run under the `rocketh` command, so the two ways of deploying give different results.

Separately, rocketh asks for confirmation (the environment, the chain, the gas prices) before every run except one on Hardhat's in-memory network. That includes a local dev node (`hardhat node`, anvil) on 31337, which is where a developer deploys most often, and where the question protects nothing. v1 never asked. A project moving to v2 therefore tends to pass `--skip-prompts` on every deploy to get its local loop back, which also removes the confirmation from live deploys, where it matters, and (since `--skip-prompts` forces `--on-unknown-signer throw`) turns a pause for a Safe into a throw.

## Solution

1. **`--export <file>` and `--export-all <file>` on both `hardhat deploy` and `rocketh`.** After a successful run, `--export` writes this environment's deployments, `--export-all` every environment's, using the same code as `rocketh-export`. `rocketh-export` gains `--all` for the same multi-environment output outside a run.
2. **Exports in config.** `export` entries in `rocketh/config.ts` run after every successful run, under either command, so a project's frontend file is regenerated with no wrapper and no task override.
3. **A formatter.** A config export may give a `format` function, which receives the documented export data and returns the file's contents. A project keeps only the code for its own schema, and never reads `deployments/` itself. The data handed to a formatter becomes a documented, versioned shape: that is the commitment, instead of exposing `loadDeploymentsFromFiles` or the export's internal verify helper.
4. **No confirmation on a dev chain.** When the connected chain reports 31337 or 1337, or the run is in memory, rocketh does not ask, `--reset` included. Every other chain still does, so a project no longer needs `--skip-prompts` for its local loop, and live deploys keep their confirmation (and their pause for a Safe).

## Implementation Decisions

- **The `--export-all` shape is keyed by chain id, then by environment name:** `{[chainId]: {[environmentName]: entry}}`, where each `entry` is exactly what `--export` writes for that one environment (`chain`, `name`, `contracts`). A frontend reads the connected chain's entries with `deployments[chainId]`, and lists them, when a chain carries several environments (a staging and a production on one testnet), with `Object.values(deployments[chainId])`. Why not v1's final shape, a list per chain id (`{[chainId]: Export[]}`): the export is emitted `as const` so viem infers every ABI, and a keyed object gives `deployments[11155111].staging.contracts.Token` its type directly, where a list needs a `find` and then narrowing a union. The keyed object also states in its structure that an environment name is unique, which it is (it is a folder name). History: v1 started with this keyed shape (hardhat-deploy 0.9.x to 0.10.3), switched to the list in 0.10.4 (commit `ee100366da`, "simplify the export all format") after an issue asking for a list (wighawag/hardhat-deploy#248), and kept the chain-id key when asked to drop it, because a frontend looks up the connected chain (wighawag/hardhat-deploy#325). The list suited untyped JSON consumers; the typed export makes the keyed object the better fit.
- **Which environments `--export-all` covers:** every folder under `deployments/`, as v1 did, skipping dotfiles and folders with no deployment.
- **Format:** on the command line, by the file's extension (`.ts`: a default export `as const`; `.js`; `.json`), as `rocketh-export` writes them today; several comma-separated paths, as v1 and `rocketh-export` accept. A custom formatter only through config, since a formatter is code and config is where code lives.
- **When an export runs:** only after a run that succeeded, so a run that threw (a deferred step included) does not publish the addresses of an unfinished deployment; the previous file is left untouched, and the output says the export was skipped and why. Never when the run does not save its deployments (`saveDeployments` false: a fork run, an in-memory run, `--save-deployments false`), whether the export comes from config or from a flag. This departs from v1, which exported an in-memory run's unsaved deployments (what `hardhat node --export` relied on).
- **No on-chain verification by default.** Right after a deployment, a load-balanced RPC can still answer from a node that has not seen the new blocks, so checking `eth_chainId` and the code at every address would fail good deployments. It stays opt-in, as `rocketh-export --verify` is today.
- **Flags add to configured exports; they do not replace them.** A configured export is the project's standing output (typically the frontend's file), a flag usually a one-off, and replacing would silently skip the frontend's file on a run that also asked for something else. A way to skip configured exports for one run is added only if a need appears.
- **The dev-chain rule reads the CONNECTED chain id**, not the declared one: a node on `localhost` forking mainnet with anvil reports 1 and still asks, while a Hardhat node reports 31337 even when forking, and sends nothing to a live network.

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
