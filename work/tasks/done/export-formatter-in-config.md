---
title: 'A format function on a config export entry, receiving documented, versioned export data'
slug: export-formatter-in-config
spec: export-inside-the-run
blockedBy: [exports-declared-in-config]
covers: [3]
---

## Answered questions (maintainer)

1. **"Versioned" means a stability promise in an ADR, in the manner of ADR 0015:** the formatter's data fields are listed and frozen for the 0.x line, with no version field in the data.
2. **Both approved by the maintainer:** (a) the export data types are defined in `@rocketh/core` and re-exported by `@rocketh/node` and `@rocketh/export`; (b) `format` is `(data) => string | Promise<string>`, and its result is awaited.

A throwing `format` follows the step-wide failure rule settled in `deploy-run-export-flag` (a failed export makes the run exit non-zero, after every export was attempted).

## What to build

A project with its own frontend schema today keeps a scraper that reads `deployments/` by hand, because `rocketh-export` accepts no other output shape. Such scrapers depend on rocketh's folder layout, an internal detail (a run-once script's `.migrations.json` in the same folder breaks one that takes every `.json` file for a contract). This slice lets a config export entry give a `format` function: rocketh hands it the documented export data and writes whatever string it returns. The project keeps only the code for its own schema and never reads `deployments/` itself.

- **The entry** (from `exports-declared-in-config`) gains `format?: (data) => string | Promise<string>`. With `format`, the path's extension no longer selects a built-in format: the returned string is written as is to each path (so any extension is accepted; `namedExports` with `format` is refused at config load, since the formatter decides the module shape).
- **What `format` receives:** with `all` (the default), the keyed all-environment object `{[chainId]: {[environmentName]: entry}}`; with `all: false`, the single `entry` (`chain`, `name`, `contracts`) of the run's environment. Exactly the data the built-in formats serialize, with `bytecode` / `devChainName` applied as for a built-in format.
- **The data becomes a documented, versioned shape: that is the commitment,** instead of exposing `loadDeploymentsFromFiles` or the export's internal verify helper. Concretely: the data types are exported. Because `format` is typed on `UserConfig` in `@rocketh/core`, and `@rocketh/core` cannot import from `@rocketh/node` (the dependency runs the other way), the data types (the single-environment entry, its per-contract export, the keyed all-environment object; today `ContractExport` / `ExportedDeployments` in the writer) must be DEFINED in `@rocketh/core`'s types and imported from there by the writer, with `@rocketh/node` and `@rocketh/export` re-exporting them so existing importers of `@rocketh/export`'s names see no change. Verify the dependency direction from the `package.json` files first. These types are part of the spec-approved `export` entry type, not an unrelated core change; the `format` parameter is typed with them, and the shape gets the same kind of stability promise ADR 0015 gives the deployment record (fields listed, not removed, renamed or given a new meaning in any 0.x release), plus an explicit version in the data if answered question 1 said so (it does not).
- **`format` may return a promise.** The spec says only that it 'returns the file's contents'; it does not fix a synchronous signature. Type it `(data) => string | Promise<string>` and await the result: the end-of-run step is already async, and the motivating pattern (a starter kit's exporter) pretty-prints its generated file with prettier, whose `format` is async since prettier 3, so a synchronous-only signature would push exactly that project back to a wrapper.
- A `format` that throws: the step-wide failure rule from `deploy-run-export-flag` (a failed export makes the run exit non-zero). Either way the formatter's error is reported clearly (which entry, which path) and the previous file is left untouched.
- Same skip rules as every export (threw, fork, in-memory, not saving, nothing to write).

## Acceptance criteria

- [ ] A config entry with `format` receives the keyed all-environment object by default and the single entry with `all: false`, deep-equal to the data the built-in formats write, and its return value is written verbatim to each path.
- [ ] A `format` returning a promise is awaited and its resolved string written; a rejected promise is an export failure like a throw.
- [ ] The data types are exported and `format` is typed with them; a type test pins the parameter type for both `all` and `all: false` (if the type cannot discriminate on `all`, a union typed parameter is acceptable; record the choice in `## Decisions`).
- [ ] `namedExports` with `format` is refused at config load.
- [ ] A throwing `format` is reported with the entry and path, leaves the previous file untouched, and affects the run's outcome exactly as any other export failure in the step does (the rule `deploy-run-export-flag` settled).
- [ ] Flags still add to a `format` entry; the entry is skipped under the usual conditions.
- [ ] An ADR in `docs/adr/` makes the export data a published format with a listed shape and a stability promise, in the manner of ADR 0015.
- [ ] `documentation/exporting-and-verifying/` documents the formatter with a worked example (a project's own schema built from the data) and links the ADR for the data shape.
- [ ] Integration tests that serve as documentation.
- [ ] A `minor` changeset for the packages whose API changes; `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.
- [ ] Tests write only into temp folders.

## Blocked by

- `exports-declared-in-config` (the config `export` list and its run-time step).

## Prompt

You are building the last export slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`): a `format` function on a config export entry. Config exports already exist (`exports-declared-in-config`): an `export` list on `UserConfig` whose entries run in `@rocketh/node`'s end-of-run export step with the shared writer, `all` defaulting to `true`.

Add `format?: (data) => string | Promise<string>` to the entry type (define the data types in `@rocketh/core`'s types, since `UserConfig` must reference them and core cannot import `@rocketh/node`; re-export them from `@rocketh/node` and `@rocketh/export`), hand it the same data the built-in formats serialize (keyed all-environment object, or the single entry with `all: false`), write its return value to each path, and commit to the data's shape: export its types, type `format` with them, document it, and write an ADR giving it a stability promise modelled on ADR 0015 (`docs/adr/0015-the-deployment-record-is-a-published-format.md`). Do not expose `loadDeploymentsFromFiles` or the verify helper as the formatter's contract.

`@rocketh/core` types are ask-first in AGENTS.md; the `export` field on `UserConfig` (and therefore its entry type, including `format`) is approved by the spec. Do not change other core types.

Follow AGENTS.md and CONTEXT.md conventions (changeset by hand). FIRST, check this task against current reality; if it has drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.

## Decisions

- **`format`'s parameter type follows `all` (no union parameter).** `ExportUserConfig` is a three-member union: `all` absent or `true` with `format` typed for `ExportedDeploymentsByChain`; `all: false` with `format` typed for `ExportedDeployments`; and `all?: boolean` with no `format`. The third member keeps a non-literal `all: someBoolean` valid for entries without `format`, so existing configs still compile. I checked that TypeScript narrows on an absent `all`, including under `as const satisfies UserConfig`. The alternative was a union-typed parameter, which the acceptance criteria allow but which pushes narrowing onto every user. This only touches the `export` entry type the spec approved.
- **`collectDeployments` is a new public export of `@rocketh/node`.** It returns one environment's data, mirroring the existing `collectAllDeployments`, and the formatter step uses it. It returns the documented data, not records or folder layout, so it does not expose `loadDeploymentsFromFiles`. The alternative was keeping it internal. `@rocketh/export` does not re-export it, just as it does not re-export `collectAllDeployments`.
- **A `format` returning a non-string is an export failure.** The message reads "the format function returned <type>, not a string". This is a new user-visible refusal, but it falls under the existing failure rule from `deploy-run-export-flag` (all exports are attempted, then the run exits non-zero). The alternative was writing `String(result)`, which would quietly write `[object Object]`.
- **The failure message for a `format` entry suggests a different fix.** `RunExportError` marks these failures `formatted: true` and says "(format function)". Its retry hint says to run the deploy again, which deploys nothing new and rewrites the configured exports, because `rocketh-export` cannot run a config's function. Built-in failures keep the `rocketh-export ... --out <path>` hint.
- **Where an optional field is missing, the formatter may see `undefined` rather than no key.** For example, `bytecode` is present as `undefined` without `bytecode: true`. ADR 0025 says "absent, or `undefined`; never `null`", which is honest about what the writer builds today. Serialized formats drop the key, as before. The alternative, deleting the keys, would have changed the writer's object for no gain.
- **ADR 0025 also covers the built-in export files.** The formatter's data is exactly what the built-in formats write, so the same stability promise applies to `rocketh-export`, `--export`, `--export-all` and configured exports without `format`. The ADR says this explicitly; please confirm it is the scope you want.
