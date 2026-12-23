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

## Decisions

- **`--skip-prompts` still asks for the production keystore's password, on a terminal.** A password is an input the run needs, not a confirmation, and `hardhat deploy --skip-prompts` asks for it too. The docs call this flag frozen for 0.x and said it asks nothing. The CLI help, the CLI reference, the environments page and the JSDoc of `confirm` now name the exception; the `confirm` row and the fork-runs page now say "no confirmation". To refuse instead, the CLI would withhold `promptSecret`.
- **The fork-runs page was corrected too**, although the review did not list it, because it made the same claim.
- **The lookup applies to all of `@rocketh/node`, not only the `rocketh` command.** `rocketh-forge solidity` goes through `loadAndExecuteDeploymentsFromFiles`. As a result, a user's own test that calls it can now read their keystore, and without a terminal it fails with a message rather than prompting.
- **The password is not asked for when the production keystore does not list the variable.** Hardhat asks first. Names are not encrypted, so a missing one is simply "not found". The HMAC is always checked before a secret is used.
- **A development keystore that cannot be read stops the lookup.** Falling through to the production value could sign with another key.
- **A failed opening is remembered for the run**, so a wrong password is not asked for again for the next variable.
- **With `HH_TEST=true` the production keystore is not read**, as in Hardhat, so a Hardhat test run never waits for a password.
- **`promptSecret` is a new optional method, not an option of `promptText`.** Its absence means nobody can be asked (ADR 0007), and an executor that ignored an option would show the password. It uses the `invisible` style, since `password` shows one `*` per character.
- **`@noble/ciphers` is `^1.3.0`**, the version viem already installs, so there is no second copy. The folder rule of `env-paths` is written out rather than added as a dependency.
- **The scrypt parameters are the constants of the version, not the file's**, as in the plugin. Changed ones fail the HMAC.
- **No development dependency on the plugin was added to `@rocketh/node`**, since only `@noble/ciphers` was approved. Its tests use committed files the plugin wrote, and the live round trip is tested in hardhat-deploy, which already has the plugin.
- **The "variable not found" advice in core now mentions Hardhat's keystore**, so two existing tests of that sentence were updated.
- **ADR written: `docs/adr/0027-rocketh-reads-hardhats-keystore-files.md`** (reading an unpublished format, and refusing other versions). ADR 0019's sentence on who resolves a variable now points to it.
