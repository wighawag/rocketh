---
title: 'A format function on a config export entry, receiving documented, versioned export data'
slug: export-formatter-in-config
spec: export-inside-the-run
needsAnswers: true
blockedBy: [exports-declared-in-config]
covers: [3]
---

<!-- open-questions -->

## Open questions

1. **What does "versioned" commit to?** The spec says the formatter's data "becomes a documented, versioned shape". Proposed reading: a stability promise in an ADR in the manner of ADR 0015 (fields listed, frozen for the 0.x line), with no version field in the data. Alternative: the data also carries an explicit `version` (for example `{version: 1, ...}` or a second argument to `format`) so a formatter can branch on it. Which?
2. **Two changes beyond the spec, for the maintainer to approve (AGENTS.md: ask first before changing `@rocketh/core` types).** (a) The export data types (the single-environment entry, its per-contract export, the keyed all-environment object) are DEFINED in `@rocketh/core`, because `format` is typed on `UserConfig` there and `@rocketh/core` cannot import from `@rocketh/node`; `@rocketh/node` and `@rocketh/export` re-export them. (b) `format` may return a promise (`(data) => string | Promise<string>`), an API commitment, so a formatter can call an async pretty-printer. Proposed: approve both.

A throwing `format` follows the step-wide failure rule settled in `deploy-run-export-flag` (its open question 1).

<!-- /open-questions -->

## What to build

A project with its own frontend schema today keeps a scraper that reads `deployments/` by hand, because `rocketh-export` accepts no other output shape. Such scrapers depend on rocketh's folder layout, an internal detail (a run-once script's `.migrations.json` in the same folder breaks one that takes every `.json` file for a contract). This slice lets a config export entry give a `format` function: rocketh hands it the documented export data and writes whatever string it returns. The project keeps only the code for its own schema and never reads `deployments/` itself.

- **The entry** (from `exports-declared-in-config`) gains `format?: (data) => string | Promise<string>`. With `format`, the path's extension no longer selects a built-in format: the returned string is written as is to each path (so any extension is accepted; `namedExports` with `format` is refused at config load, since the formatter decides the module shape).
- **What `format` receives:** with `all` (the default), the keyed all-environment object `{[chainId]: {[environmentName]: entry}}`; with `all: false`, the single `entry` (`chain`, `name`, `contracts`) of the run's environment. Exactly the data the built-in formats serialize, with `bytecode` / `devChainName` applied as for a built-in format.
- **The data becomes a documented, versioned shape: that is the commitment,** instead of exposing `loadDeploymentsFromFiles` or the export's internal verify helper. Concretely: the data types are exported. Because `format` is typed on `UserConfig` in `@rocketh/core`, and `@rocketh/core` cannot import from `@rocketh/node` (the dependency runs the other way), the data types (the single-environment entry, its per-contract export, the keyed all-environment object; today `ContractExport` / `ExportedDeployments` in the writer) must be DEFINED in `@rocketh/core`'s types and imported from there by the writer, with `@rocketh/node` and `@rocketh/export` re-exporting them so existing importers of `@rocketh/export`'s names see no change. Verify the dependency direction from the `package.json` files first. These types are part of the spec-approved `export` entry type, not an unrelated core change; the `format` parameter is typed with them, and the shape gets the same kind of stability promise ADR 0015 gives the deployment record (fields listed, not removed, renamed or given a new meaning in any 0.x release), plus an explicit version in the data if open question 2 says so.
- **`format` may return a promise.** The spec says only that it 'returns the file's contents'; it does not fix a synchronous signature. Type it `(data) => string | Promise<string>` and await the result: the end-of-run step is already async, and the motivating pattern (a starter kit's exporter) pretty-prints its generated file with prettier, whose `format` is async since prettier 3, so a synchronous-only signature would push exactly that project back to a wrapper.
- A `format` that throws: the step-wide failure rule from `deploy-run-export-flag` (open question 1). Either way the formatter's error is reported clearly (which entry, which path) and the previous file is left untouched.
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
