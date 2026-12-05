---
title: 'The export writer moves into @rocketh/node, and rocketh-export gains --out and --named-exports'
slug: rocketh-export-out-and-named-exports
spec: export-inside-the-run
blockedBy: []
covers: [1]
---

## What to build

The first slice of exporting inside the deploy run: the export WRITER becomes something both deploy commands can call, and the one format vocabulary they will share lands on `rocketh-export` first, where it is demoable on its own.

1. **The writer moves into `@rocketh/node`.** Today the whole export (loading the records, building the entries, the built-in formats, the optional on-chain verify, and the error classes `ExportError`, `NoOutputPathError`, `InvalidDevChainNameError`, `NoDeploymentsError`, `InvalidModuleExportNameError`, `OnChainVerificationError`) lives in `@rocketh/export`. It moves into `@rocketh/node`, next to the shared typed-artifacts writer that package already hosts. It cannot go the other way: `@rocketh/export` already depends on `@rocketh/node` (its `peerDependencies`, and its import of `loadDeploymentsFromFiles`), so `@rocketh/node` importing `@rocketh/export` would be a cycle. Verify that from the two `package.json` files before relying on it.
2. **No new dependency for `@rocketh/node`.** The writer's optional on-chain verify takes a provider as a PARAMETER. `rocketh-export --verify` keeps creating its own provider (with `@eip-1193/jsonrpc-provider`, as today) and passes it in; `@rocketh/node` never imports a provider package. The writer otherwise needs `node:fs`, `node:path`, `named-logs`, `@rocketh/core`, `rocketh` (`isDevRun`, `getChainConfigFromUserConfig`, `resolveDevRunEndpoint` and others), `eip-1193`, and the `Abi` type. `@rocketh/node` already has all of them (`rocketh` as a peer dependency, `eip-1193` as a dependency, `Abi` from `viem`), so no dependency is added. The writer's `logger` (`logs('@rocketh/export')`) stays local to `@rocketh/export` (a writer in `@rocketh/node` uses its own namespace), and is not re-exported. Move the module-name check (`InvalidModuleExportNameError`) BEFORE any file is written: today `run()` writes the `--ts` / `--js` / `--json` outputs first, which the later tasks' "previous file untouched" rule cannot allow.
3. **`@rocketh/export` keeps its public API.** It re-exports the error classes and whatever else it exports today (`run`, `ContractExport`, `ExportedDeployments`, ...) from `@rocketh/node`, so an existing importer sees no change; `logger` stays defined in `@rocketh/export` (item 2).
4. **The format vocabulary, on `rocketh-export`:**
   - `--out <path>`: the path's extension picks the object form. `.ts` is a default export `as const`, `.js` a default export (with its `.d.ts`, as `--js` writes today), `.json` plain JSON. Several comma-separated paths, as `--ts` and friends accept.
   - `--named-exports`: turns a `.ts` / `.js` output into one `export const chain` plus one `export const <DeploymentName>` per contract (exactly what `--tsm` / `--jsm` write today). Refused with a `.json` path.
   - A path with any other extension is refused, with a message naming the accepted extensions, before anything is written.
   - `--ts`, `--js`, `--json`, `--tsm`, `--jsm` stay exactly as they are: they are what `--out` without and with `--named-exports` produce, so nothing breaks.
   - Refusals are `ExportError`s, so the CLI prints them on stderr and exits 1 as it does for the existing ones.

The extension rule and the `--named-exports` check should live in the writer (a function both CLIs will call to validate a path list up front), not in `rocketh-export`'s bin script: the later tasks `deploy-run-export-flag` and `exports-declared-in-config` reuse it to refuse a bad path BEFORE a deploy run starts.

## Acceptance criteria

- [ ] The writer and the error classes live in `@rocketh/node`; `@rocketh/export` imports them from there and re-exports them, and its public exports are unchanged (a test or type test pins that `ExportError`, `NoDeploymentsError` and the others are still importable from `@rocketh/export` and are the same classes as `@rocketh/node`'s).
- [ ] `@rocketh/node`'s `package.json` gains no dependency; the on-chain verify takes a provider parameter and `rocketh-export --verify` still works as today.
- [ ] `rocketh-export --out x.ts` writes byte-for-byte what `--ts x.ts` writes; likewise `.js` (and its `.d.ts`) vs `--js`, `.json` vs `--json`.
- [ ] `--out x.ts --named-exports` equals `--tsm x.ts`; `--out x.js --named-exports` equals `--jsm x.js`.
- [ ] `--named-exports` with a `.json` path is refused; an unknown extension is refused; both exit 1 with a message and write nothing.
- [ ] Comma-separated `--out` paths each get their own format by extension.
- [ ] The existing `@rocketh/export` tests still pass unchanged (moved alongside the code where that is the natural home).
- [ ] `documentation/exporting-and-verifying/` and the `rocketh-export` section of `documentation/reference/cli/` document `--out` and `--named-exports` (the old flags stay documented as equivalents).
- [ ] A changeset: `minor` for `@rocketh/export` (new flags) and `@rocketh/node` (new exports); `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` pass.
- [ ] Tests write only into temp folders.

## Blocked by

None, can start immediately.

## Prompt

You are building the first slice of the spec `export-inside-the-run` (`work/specs/tasked/export-inside-the-run.md`, or `work/specs/ready/` if not yet moved): exporting deployments inside the deploy run. This slice moves the export writer from `@rocketh/export` (`packages/rocketh-export/src/index.ts`, with its CLI in `cli.ts`) into `@rocketh/node` (`packages/rocketh-node/src/`, which already hosts the shared typed-artifacts writer `typed-artifacts.ts`) so both deploy commands can call it later, and adds `--out <path>` and `--named-exports` to `rocketh-export`.

Read the "What to build" section above for the exact rules. Key points: the extension picks the object form (`.ts` default export `as const`, `.js` default export, `.json` plain JSON); `--named-exports` is the module form (`--tsm` / `--jsm` output) and is refused with `.json`; unknown extensions are refused before writing; `--ts/--js/--json/--tsm/--jsm` are unchanged. Put the path validation in the writer as a reusable function, because later tasks call it before a deploy run starts.

Do NOT add a dependency to `@rocketh/node`: the on-chain verify takes a provider parameter; `rocketh-export` keeps constructing its provider. Do not break `@rocketh/export`'s public API: re-export from `@rocketh/node`. Respect ADR 0002 (only Node packages touch the filesystem; `@rocketh/node` is one) and ADR 0015 (the deployment record is a published format; the export reads it).

Do not add `--all` here (that is `rocketh-export-all-environments`), nor any deploy-run flag (that is `deploy-run-export-flag`).

Follow AGENTS.md (ESM, `.js` import extensions, no `any`, `named-logs`) and CONTEXT.md conventions (write the changeset file directly; never run `pnpm changeset`). FIRST, check this task against current reality (that the writer, the CLI flags and the dependency direction are as described); if they have drifted, route to needs-attention (WORK-CONTRACT.md, "Drift is a needs-attention signal"). Record non-obvious decisions in `## Decisions` in your final report; do not write the done record or the commit message.
