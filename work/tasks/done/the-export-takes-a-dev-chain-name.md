---
title: 'rocketh-export takes a dev chain name: `--dev-chain-name` names an in-range dev chain, as given'
slug: the-export-takes-a-dev-chain-name
spec: dev-chain-named-after-the-project
blockedBy: []
covers: [1, 2, 3, 4, 5, 6, 7]
---

## What to build

`@rocketh/export` exports a dev folder recorded with an in-range chain id (ADR 0020) under the dev bucket's name (`chains[31337]`'s, e.g. `Localhost`), the same for every project, so every per-project dev network in a wallet looks the same (MetaMask draws the avatar from the name's first letter and ignores `iconUrls`).

**A dev chain name option**: the CLI flag `--dev-chain-name <name>` and the programmatic option `devChainName` on `run`. When the export is a dev folder by the run's rule (`isDevRun` with the recorded id standing in for the node's) AND the recorded id is inside the convention range (`isInLocalDevChainIdRange`: 31337 and 1337 excluded), the exported chain's `name` is the option's value, exactly as given (the WHOLE name: no suffix appended, no trimming). Every output format carries it (the `chain` of the object outputs and the `chain` export of the module outputs). The currency, the id, the per-id RPC URLs and every other field are unchanged.

**Everything else ignores the option**, so a project can pass it on every export: a 31337 or 1337 folder, a non-dev folder, and an in-range id the user describes in `chains` (a real network per ADR 0020) keep their configured name. Without the option, nothing changes from today.

**Refusal**: an empty or whitespace-only name is refused as a user-facing export failure (a new `ExportError` subclass, so the CLI prints the message on stderr and exits 1), checked with the caller's arguments before anything is read or written, whatever the folder.

rocketh reads no `package.json` or repository layout to derive a name (the maintainer's decision, the spec's Out of Scope): the caller supplies it. ADR 0020's "rocketh invents no name" stays true, but its "keeps the bucket's name" no longer holds when the option is given, so ADR 0020 gets one sentence (in the style of its existing "Added while tasking" note) saying that the export uses a caller-supplied dev chain name for an in-range dev folder and reads no `package.json`.

**Docs**: the package README and `documentation/exporting-and-verifying/` describe the flag, when it applies, and the convention a project may follow (`<project> (dev)`, derived by the project's own export step).

## Acceptance criteria

- [ ] A `localhost` folder (declared 31337) recorded with an in-range id, exported with `devChainName: 'proj (dev)'`: `chain.name` is `proj (dev)`; `id`, `nativeCurrency` and the `?chainId=<id>` URLs are as without the option
- [ ] The name is used exactly as given (e.g. `@scope/app (dev)`, a name with no "(dev)")
- [ ] The same folder without the option keeps the bucket's name (today's behaviour)
- [ ] A folder recorded with 31337, one recorded with 1337 (declared 31337), and an in-range id described in `chains`, each exported WITH the option, keep their configured name
- [ ] An empty and a whitespace-only `devChainName` throw an `ExportError` subclass naming the option, and no output file is created or changed
- [ ] The module output (`--tsm`) carries the same name in its `chain`
- [ ] The CLI passes `--dev-chain-name` through to `run` (and an empty value exits 1 with the message)
- [ ] Tests write their output under a temp directory only
- [ ] README and `documentation/exporting-and-verifying/` updated
- [ ] ADR 0020 carries the one-sentence amendment above
- [ ] Changeset for `@rocketh/export` (minor: a new option)
- [ ] `pnpm typecheck`, `pnpm build`, `pnpm format:check` and `pnpm test` pass

## Blocked by

- None, can start immediately (the F32 tasks it builds on are in `tasks/done/`).

## Prompt

> Goal: add an optional dev chain name to `@rocketh/export` (`--dev-chain-name <name>` / `devChainName`), applied only to a dev folder recorded with an in-range chain id, as described above. Read the spec `work/specs/tasked/dev-chain-named-after-the-project.md` (Problem, Solution, User Stories, Out of Scope) and ADR 0020 (`docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`: the dev run rule, the convention range, why an in-range id in `chains` is a real network, and the per-id RPC URL).
>
> Where to look: `run` in the export package builds the chain info for a dev folder (`isDevRun`, `devRunConfigurationChainId`, `withChainIdInRpcUrls`); the user-facing failures are `ExportError` subclasses that the CLI reports as messages; the CLI maps its commander options onto `run`'s options. The dev export tests (`dev-chain-export` in the export package's tests) already build a dev folder in a temp directory and export it: extend that file, test first.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/` (`the-export-follows-a-dev-chain` and its siblings), ADR 0020 and ADR 0021? If not, route it to needs-attention with the discrepancy rather than building on a stale premise.
>
> RECORD non-obvious in-scope decisions you make while building in a `## Decisions` block at the end of your FINAL REPORT (the runner transcribes it into the done record). Do not open a decisions note.
>
> Done means: the acceptance criteria above, all green.

## Decisions

- _The name applies under `devExport && isInLocalDevChainIdRange(recorded id)`_, reusing the `devExport` the export already computes with `isDevRun`, so the rule cannot drift from the run's. Unlike the per-id URL rule (keyed on the exported id alone), an in-range id the user describes in `chains` keeps its entry's name: it is a real network (ADR 0020), and its name is one the user wrote.
- _The empty-name check runs right after the missing-output check_ (`NoOutputPathError` keeps precedence), both before the environment is read, and it refuses whatever the folder, so a script's unset variable shows on a 31337 export too. Blank means `trim() === ''`; a non-blank name is NOT trimmed (`' spaced '` is exported as given, the whole-name rule).
- _A new `InvalidDevChainNameError extends ExportError`_ on the root export surface, next to the other export failures (this package is not an extension, see `NoDeploymentsError`), carrying `environmentName`.
- _The CLI passes `devChainName` as given_, an empty string included, rather than the `options.x ? ... : undefined` pattern of the other flags, which would have turned `--dev-chain-name ""` into "no option".
- _ADR 0020 gets a parenthesised amendment_ after "rocketh keeps the bucket's name and invents no display name", in the style of its "Added while tasking" note: no new ADR, since "invents no name" stays true.
- _Tests_: the run-level cases in `dev-chain-export.test.ts` (temp folders only); the two CLI cases in `export.test.ts`'s CLI block, which already compiles the CLI once (the pass-through case writes a `rocketh.js` config and a `package.json` with `type: module` in the temp working directory). Mutation-checked: dropping either half of the condition, or the `trim()`, fails tests.
