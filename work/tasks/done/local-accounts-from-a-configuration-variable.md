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

## Decisions

- **Anything that is not a plain variable name is refused, not only what looks like a key or a phrase.** A name is at most 64 letters, digits, `_`, `.` or `-`, starting with a letter or `_`; the type, the docs and the error say so. The cost is that a custom resolver cannot take names such as `op://vault/item` or `projects/x/secrets/y` directly and has to map a plain name to them. A narrower rule would have started printing phrases joined by commas or slashes.
- **URL redaction reads through `<redacted>` instead of redacting keys inside `redactErrorText`.** That function also shows revert-replay and `eth_accounts` failures, where a 64-digit hex is usually a transaction hash the user needs. Callers that know of other secrets still redact them first, so the cut at 300 characters leaves no piece of one.
- **The resolver takes the name only and returns the raw value.** Core applies `format`, so two formats of one variable are one lookup, and the planned Hardhat and keystore resolvers stay small.
- **A resolver that rejects is an unresolvable account, not a crash** (`configuration-variable-unreadable`). Its message is shown after URLs and key-like hex are redacted. The type says the message must hold no secret, because a phrase in it would not be caught.
- **Two new reasons instead of reusing `empty-local-account-secret`**, because the fix differs: set the variable, or make it readable. A variable found but empty keeps `empty-local-account-secret`.
- **Every variable in a winning list of keys is looked up**, even for keys no account uses, following the previous task's decision to check every key. Lookups run one at a time, since a runtime may ask for a password.
- **`path`, `count`, the name and `format` are checked before the secret is looked up**, so nobody is asked for a password for a declaration that is wrong anyway. When both the path and the mnemonic are bad, the path is now reported first.
- **`configVariable` always sets `format` and refuses one without `{variable}`, as Hardhat does**, but its error does not quote the format. Variables are recognised by shape, not by class (ADR 0011).
- **Private keys are not normalised**: a key stored without its `0x` needs `'0x{variable}'`. Hardhat adds the prefix itself, so a key shared with a hardhat network may need the format. The docs use this as their example.
- **Under hardhat-deploy a variable is read from the environment for now**, through `@rocketh/node`, and the docs say so. Hardhat's own lookup is task `hardhat-deploy-honours-local-accounts`.
- **The core behaviour tests build the plain object with a local helper**, because `@rocketh/deploy` does not depend on `rocketh` and a new dependency was not approved. The real `configVariable` functions are tested in `rocketh`, `@rocketh/node` and `hardhat-deploy`.
- No new ADR: ADR 0019 already records this design.
