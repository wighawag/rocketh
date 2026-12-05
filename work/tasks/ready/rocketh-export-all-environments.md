---
title: 'rocketh-export --all: every environment in one file, keyed by chain id then environment name'
slug: rocketh-export-all-environments
spec: export-inside-the-run
blockedBy: [rocketh-export-out-and-named-exports]
covers: [1]
---

## What to build

hardhat-deploy v1's `export --export-all` wrote every network into one file. rocketh exports one environment at a time. This slice adds the ALL-ENVIRONMENT export to the shared writer in `@rocketh/node` (moved there by `rocketh-export-out-and-named-exports`) and exposes it as `rocketh-export --all`.

**The shape is keyed by chain id, then by environment name:** `{[chainId]: {[environmentName]: entry}}`, where each `entry` is exactly what the single-environment export writes for that one environment (`chain`, `name`, `contracts`). A frontend reads the connected chain's entries with `deployments[chainId]`, and, when a chain carries several environments (a staging and a production on one testnet), lists them with `Object.values(deployments[chainId])`.

Why not v1's final shape, a list per chain id (`{[chainId]: Export[]}`): the export is emitted `as const` so viem infers every ABI, and a keyed object gives `deployments[11155111].staging.contracts.Token` its type directly, where a list needs a `find` and then narrowing a union. The keyed object also states in its structure that an environment name is unique, which it is (it is a folder name). History: v1 started with this keyed shape (hardhat-deploy 0.9.x to 0.10.3), switched to the list in 0.10.4 (commit `ee100366da`, "simplify the export all format") after an issue asking for a list (wighawag/hardhat-deploy#248), and kept the chain-id key when asked to drop it, because a frontend looks up the connected chain (wighawag/hardhat-deploy#325). The list suited untyped JSON consumers; the typed export makes the keyed object the better fit.

**Which environments it covers:** every folder under the deployments folder, as v1 did, skipping dotfiles and folders with no deployment (a folder holding only a `.migrations.json` or other non-deployment file counts as having no deployment: the point is that a consumer never depends on rocketh's folder layout).

**On `rocketh-export`:**

- `--all` exports every environment; `-e` is then not required (today it is a `requiredOption`; it becomes required only without `--all`, and giving both is refused with a message).
- The format rule is the one `--out` uses (extension picks the object form), and `--ts` / `--js` / `--json` work with `--all` too.
- `--named-exports`, `--tsm` and `--jsm` are REFUSED with `--all`: named exports take the deployments' names, which collide across environments. One named export per environment would be a new format, out of scope.
- `--dev-chain-name` applies to each dev folder it would apply to in a single-environment export (same rule as today).
- `--verify` with `--all`: verify each environment against its own chain if that falls out naturally from the writer; if it does not, refuse the combination with a clear message. Record which you chose in `## Decisions`.
- `--all` over a deployments folder with no environment holding a deployment is the existing `NoDeploymentsError` condition (nothing to export), not an empty file.

The all-environment builder must be a writer function in `@rocketh/node` that returns the keyed object (and one that writes it), because `deploy-run-export-all-flag` and `exports-declared-in-config` call it from inside the deploy run, and a config `format` function will receive exactly this object (`export-formatter-in-config`).

## Acceptance criteria

- [ ] `rocketh-export --all --out all.ts` over a fixture deployments folder with two environments on one chain and one on another writes `{[chainId]: {[environmentName]: entry}}` `as const`, and each `entry` deep-equals what `rocketh-export -e <that environment> --json` writes for it.
- [ ] Dotfiles and folders with no deployment are skipped.
- [ ] `--all` works without `-e`; `-e` without `--all` still works; neither is refused with a clear message; both together are refused.
- [ ] `--all` with `--named-exports`, `--tsm` or `--jsm` is refused before writing.
- [ ] `--all` with no deployment anywhere is a `NoDeploymentsError` (exit 1, message), not an empty file.
- [ ] `documentation/exporting-and-verifying/` documents `--all` and the keyed shape with a frontend lookup example (`deployments[chainId]`, `Object.values(...)`); the `rocketh-export` section of `documentation/reference/cli/` lists `--all`.
- [ ] An ADR in `docs/adr/` records the all-environment export shape (keyed by chain id then environment name) and why it was chosen over v1's list, with the history above.
- [ ] A `minor` changeset for `@rocketh/export` and `@rocketh/node`; `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.
- [ ] Tests write only into temp folders.

## Blocked by

- `rocketh-export-out-and-named-exports` (the writer must be in `@rocketh/node` and the `--out` format rule must exist).

## Prompt

You are building a slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): an all-environment export. The export writer now lives in `@rocketh/node` (moved by the task `rocketh-export-out-and-named-exports`; find it next to `typed-artifacts.ts`), and `@rocketh/export`'s CLI (`packages/rocketh-export/src/cli.ts`) calls it.

Add a writer function that builds `{[chainId]: {[environmentName]: entry}}` from every folder under the deployments folder (skip dotfiles and folders with no deployment), each `entry` identical to the single-environment export, and expose it as `rocketh-export --all` with the rules in "What to build" (no `-e` needed, named-export forms refused, nothing-to-export is `NoDeploymentsError`). Write an ADR for the shape (see the rationale and history in "What to build"; the ADR numbering continues from the highest in `docs/adr/`).

Do not add any deploy-run flag here; `deploy-run-export-all-flag` does that and will call your function.

Follow AGENTS.md and CONTEXT.md conventions (changeset written by hand). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions (for example the `--verify` with `--all` choice) in `## Decisions` in your final report; do not write the done record or the commit message.
