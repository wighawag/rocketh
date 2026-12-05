---
title: 'An export list in rocketh/config.ts, run after every successful saving run under either command'
slug: exports-declared-in-config
spec: export-inside-the-run
blockedBy: [deploy-run-export-all-flag]
covers: [2]
---

## What to build

A project maintainer declares the export ONCE, in `rocketh/config.ts`, so `hardhat deploy` and `rocketh` produce the same file after every deploy, with no wrapper and no task override. This slice adds an `export` list to `UserConfig` in `@rocketh/core` (required by the spec: its solution item 3 puts the list in `rocketh/config.ts`, which `UserConfig` types) and runs its entries in the end-of-run export step built by `deploy-run-export-flag`.

**An entry** is `{path: string | string[], all?: boolean, namedExports?: boolean, bytecode?: boolean, devChainName?: string}` (plus `format`, which is the next task, `export-formatter-in-config`; leave room for it in the type but do not implement it here unless it falls out trivially, in which case say so in `## Decisions`).

- The extension rule applies to every path (`.ts`, `.js`, `.json`; anything else refused), with `namedExports` playing the role of `--named-exports` (refused with `.json`).
- **`all` defaults to `true`.** A config export is a project's standing file, and an entry scoped to the current environment would be overwritten by every `localhost` deploy after a `sepolia` one, leaving the frontend on the wrong network: the failure `NoDeploymentsError` already guards against in `@rocketh/export`. With `all`, the entry writes the all-environment shape (`{[chainId]: {[environmentName]: entry}}`); with `all: false`, the single-environment export of the run's environment.
- **`namedExports: true` requires `all: false`** and is refused when the config is LOADED otherwise (a config error with a message, before any run), as is any invalid path extension.
- `bytecode` means what `rocketh-export --bytecode` means; `devChainName` has the meaning `rocketh-export --dev-chain-name` has today. There is no command-line flag for `devChainName` in a run.
- **When:** after every successful run that saved its deployments, under either command, with exactly the skip rules of `--export` (not after a run that threw, not on a fork, not in-memory, not when not saving; nothing to write is skipped with a message, not fatal; a write that FAILS follows the step-wide failure rule `deploy-run-export-flag` settled). No on-chain verification, and no `verify` field on an entry.
- **Flags ADD to configured exports; they do not replace them.** A configured export is the project's standing output, a flag usually a one-off, and replacing would silently skip the frontend's file on a run that also asked for something else. No way to skip configured exports for one run is added (only if a need appears).

Config resolution lives in `@rocketh/node`'s config reading (`readConfig` / `resolveConfig` and friends) and in core's resolved config type; check where `UserConfig` is resolved into `ResolvedUserConfig` and carry the list through so the step in `loadAndExecuteDeploymentsFromFiles` sees it. `@rocketh/core` types are ask-first in AGENTS.md: this one field is required by the spec; do not change any other core type. `resolveConfig` (in `rocketh`'s executor) spreads the user config into the resolved one, so the field should reach `ResolvedUserConfig` without a new resolved type; verify that.

## Acceptance criteria

- [ ] `UserConfig` in `@rocketh/core` has an optional `export` field typed as above, documented in JSDoc.
- [ ] A config entry with no `all` writes the all-environment shape after a successful saving run, under `rocketh` and under `hardhat deploy` (the same parameters reach `loadAndExecuteDeploymentsFromFiles`), identical to what `rocketh-export --all --out <path>` writes.
- [ ] `all: false` writes the run's environment only, identical to `rocketh-export -e <env> --out <path>`; with `namedExports: true`, identical to `--named-exports`.
- [ ] `namedExports: true` without `all: false`, `namedExports` with a `.json` path, and an unknown extension are refused when the config is loaded, with a message naming the entry.
- [ ] `bytecode` and `devChainName` behave as their `rocketh-export` equivalents.
- [ ] Config entries are skipped under the same conditions as `--export` (threw, fork, in-memory, not saving, nothing to write), with the previous file untouched. A configured entry skipped because the run does not save is logged at debug level only (`@rocketh/forge` runs every fixture with `saveDeployments: false`, `packages/rocketh-forge/src/solidity/index.ts`, and a notice per test would be noise); the other skips print a message.
- [ ] A run with `--export` / `--export-all` AND config entries writes all of them.
- [ ] `documentation/exporting-and-verifying/` documents the config entry (fields, the `all: true` default and why); `documentation/reference/configuration/` lists the field if that page enumerates `UserConfig`.
- [ ] Integration tests that serve as documentation.
- [ ] A `minor` changeset for `@rocketh/core`, `@rocketh/node` (and any other package whose behaviour changes); `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.
- [ ] Tests write only into temp folders.

## Blocked by

- `deploy-run-export-all-flag` (the end-of-run step with single- and all-environment requests; serialized because both edit it).

## Prompt

You are building a slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): exports declared in `rocketh/config.ts`. The end-of-run export step already runs `--export` and `--export-all` requests in `@rocketh/node`'s `loadAndExecuteDeploymentsFromFiles`, using the shared writer in `@rocketh/node`.

Add the `export` field to `UserConfig` in `packages/rocketh-core/src/types.ts` (required by the spec; touch no other core type), carry it through config resolution, validate entries at config load, and run them in the existing step alongside any flags (flags add, never replace). `all` defaults to `true`. Read "What to build" for the full rules and the reason for the default.

Do not implement `format` here; that is `export-formatter-in-config`.

Follow AGENTS.md (`as const satisfies UserConfig` in examples, no `any`) and CONTEXT.md conventions (changeset by hand). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.

## Decisions

- **A named entry type, `ExportUserConfig`, added to `@rocketh/core`.** I chose a named type over an inline type in `UserConfig` so users can type their entries and the `export-formatter-in-config` task can add `format` in one place. The name matches `ChainUserConfig`, the per-chain entry type. This adds one exported type besides the field the task asked for. It touches core's type surface and the formatter task.
- **Bad entries are refused by every config reader, not only the deploy commands.** The check sits in `readConfig`, so `rocketh-export`, `rocketh-verify` and `rocketh-doc` also refuse a config with a bad entry. The alternative was checking only in the deploy run, which would let a broken config pass silently elsewhere. This is a new refusal for those commands.
- **A blank `devChainName` is refused when the config loads.** The writer would refuse it anyway, but only after the deployment went out. The acceptance criteria don't list this refusal.
- **Config entries run before the flags in the step.** I put them first because the config file is the project's standing output and flags are one-offs. All of them are attempted whatever the order.
- **Which skips are silent.** A config entry skipped because the run doesn't save is logged at debug level, as the criteria require. This covers in-memory runs and `saveDeployments: false`, including `@rocketh/forge` fixtures. Two choices beyond that:
  - A run that throws with `saveDeployments: false` explicitly set is also logged at debug only. Otherwise every failing forge fixture would print a notice for each config entry.
  - A fork run still prints a notice, as the task says.

  `--export` and `--export-all` requests keep their notices in every case.
- **Log lines name the entry.** Skip and failure messages for a config entry start with `configured export[i], …`, and `RunExportFailure` gained an optional `configIndex`. The alternative was the same wording as the flags, which wouldn't tell you which entry it was.
- **`format` was not implemented.** The entry type is an object, so the next task can add `format` without breaking anything.
