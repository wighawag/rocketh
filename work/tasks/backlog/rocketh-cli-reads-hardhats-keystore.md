---
title: 'The rocketh CLI reads Hardhat''s keystore, without Hardhat'
slug: rocketh-cli-reads-hardhats-keystore
blockedBy: [local-accounts-from-a-configuration-variable]
covers: []
---

## What to build

A configuration variable under the plain `rocketh` CLI is looked up as Hardhat does: the environment variable, then (outside CI) the development keystore, then the production keystore, asking for its password. The secret a user stored with `npx hardhat keystore set` then serves both commands, and nothing has to sit in an env file.

Checked feasible against `hardhat-keystore` 3.0.12: a keystore made by its code was read by an independent reader using `node:crypto` (scrypt, HMAC-SHA-256) and `@noble/ciphers` for AES-GCM-SIV, which `crypto.getCiphers()` does not list on Node 24.19. The plugin exports no reading function, so this depends on its FILE FORMAT, which is versioned (`hardhat-v3-keystore-1`): any other version is refused by name. The files are global to the user, in Hardhat's config directory (`env-paths`), not in the project.

The password is asked with a hidden prompt, an ability `PromptExecutor` does not have (it has `prompt`, a confirmation, and a visible `promptText`). It is supplied only on a terminal, as `promptText` is. This task only READS; creating the keystore and storing secrets without Hardhat is task `store-secrets-without-hardhat`, which a Foundry project needs.

Decided by the maintainer: `@rocketh/node` may take `@noble/ciphers` as a dependency and read this file format, although Hardhat publishes no API for it, refusing any version but `hardhat-v3-keystore-1`.

## Acceptance criteria

- [ ] Reads a development and a production keystore made by the real plugin, in the precedence above; CI never touches a keystore.
- [ ] A wrong password, a tampered file, an unknown version and no terminal are each a clear unresolvable account; neither the password nor the secret is ever printed.
- [ ] The password is asked once per run, hidden, and only when a needed variable is not in the environment or the development keystore.
- [ ] Tests use a temp config directory and assert the real one is untouched; the platform paths match Hardhat's.
- [ ] It works in a Foundry project with no `hardhat` package installed, `rocketh-forge solidity` included when a run it makes needs a key.
- [ ] The dependency is in `@rocketh/node` only, loaded on use; docs and a changeset.

## Blocked by

- `local-accounts-from-a-configuration-variable`

## Prompt

> Goal: let a project with no Hardhat installed (a Foundry project above all) use secrets in Hardhat's keystore. This is a second resolver behind the configuration-variable seam, reading Hardhat's keystore files from `@rocketh/node`. Read task `local-accounts-from-a-configuration-variable` as landed, `hardhat-keystore`'s `keystores/encryption.ts`, `hook-handlers/configuration-variables.ts` and `get-keystore-file-path.ts`, `packages/rocketh-node/src/environment/prompt.ts` (why a prompt without a terminal must not be attempted) and ADR 0007. Verify the HMAC before trusting a secret. Never open the developer's real keystore.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
