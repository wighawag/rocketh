---
title: 'The secret of a local account can be a configuration variable, as in Hardhat'
slug: local-accounts-from-a-configuration-variable
spec: environment-accounts
blockedBy: [environment-declares-its-local-accounts]
covers: [24, 25]
---

## What to build

A mnemonic or a key in `localAccounts` may be `configVariable('DEPLOYER_MNEMONIC')`: a reference by name, resolved late, instead of a value read when the config module loads. The shape is exactly what Hardhat's `configVariable` returns (`{_type: 'ConfigurationVariable', name, format?}`), so Hardhat's own value is accepted, and rocketh exports a `configVariable` producing the same object for projects without Hardhat.

Core asks; the runtime answers. `ExecutionParams` gains an optional resolver, travelling the road `promptExecutor` does so that it reaches every construction path, `loadEnvironmentFromStore` included. `@rocketh/node` supplies one that reads the environment variable of that name, when asked and not at import time, so that the CLI's env files are loaded by then. `format` is applied as Hardhat does (`{variable}` replaced).

## Acceptance criteria

- [ ] Under the `rocketh` CLI, `mnemonic: configVariable('X')` signs with the mnemonic in the environment variable `X`.
- [ ] The resolver is not called for another environment's variable, for a layer that lost, or when no named account is an index, and is called once per variable per run.
- [ ] A variable not found, or no resolver at all (a browser), is an unresolvable account naming the VARIABLE, the environment and the layer; no value is printed.
- [ ] Hardhat's real `configVariable()` result type-checks as a secret and resolves; `rocketh` gains no dependency on Hardhat.
- [ ] The configuration reference documents it; a changeset.

## Blocked by

- `environment-declares-its-local-accounts`

## Prompt

> Goal: accept Hardhat-style configuration variables as `localAccounts` secrets, behind a runtime-supplied resolver. Read spec `environment-accounts` (the configuration-variable decisions), ADR 0002, ADR 0007 (how the prompt capability travels), and Hardhat's `configuration-variables.ts` and `ConfigurationVariable` type for the exact shape and `format` rule. Keep the resolver small: two more implementations are planned behind it (Hardhat's hook, and a keystore for the CLI).
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
