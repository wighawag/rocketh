---
title: 'A Foundry project stores its secrets in the keystore with rocketh, without Hardhat'
slug: store-secrets-without-hardhat
blockedBy: [rocketh-cli-reads-hardhats-keystore]
covers: []
---

## What to build

A project that uses Foundry and no Hardhat can keep its deployer mnemonic or key in the same encrypted keystore as a Hardhat project. Reading it is not enough: today only `npx hardhat keystore set` can create the file or add a secret, and that needs a Hardhat project.

The `rocketh` CLI gains the counterpart commands, `keystore set <name>`, `list`, `delete <name>`, `path`, with `--dev` for the development keystore, named and behaving as Hardhat's do. They write Hardhat's own files in Hardhat's own format (`hardhat-v3-keystore-1`), so a secret stored by either tool is read by both. Asked for by the maintainer: the format is to be supported in a Foundry setup, where Hardhat is not used.

The keystore is GLOBAL to the user and may already hold secrets of other projects, so a write must never lose them: the HMAC is verified with the password before anything is changed, an unknown version is refused untouched, and the file is replaced atomically. A secret is typed at a hidden prompt, never given as an argument (shell history). Showing a stored secret is not offered.

## Acceptance criteria

- [ ] In a project with no `hardhat` installed, `rocketh keystore set DEPLOYER_MNEMONIC` creates the keystore and a deploy with `configVariable('DEPLOYER_MNEMONIC')` signs with it.
- [ ] The real `hardhat-keystore` code reads a keystore rocketh wrote, and rocketh adds to one Hardhat wrote, keeping every other secret; both directions tested.
- [ ] A wrong password, a tampered file or an unknown version changes nothing on disk; an existing name is refused without `--force`; a failed write leaves the previous file.
- [ ] No secret or password is printed or accepted as an argument; no terminal is a clear error.
- [ ] A deploy run named `keystore` is not made impossible by the new command, or the conflict is reported clearly.
- [ ] Tests use a temp config directory and assert the real one is untouched; the Foundry page shows the flow; a changeset.

## Blocked by

- `rocketh-cli-reads-hardhats-keystore`

## Prompt

> Goal: let a Foundry user create and fill the keystore with the `rocketh` CLI, in Hardhat's format. Read task `rocketh-cli-reads-hardhats-keystore` as landed (paths, decryption, hidden prompt), `hardhat-keystore`'s `keystores/encryption.ts` and its `tasks/` for the behaviour to mirror, and `packages/rocketh-node/src/cli-options.ts` for how the CLI parses arguments. Never open or write the developer's real keystore.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT, not in the commit message or a note. If the choice meets the ADR gate (`ADR-FORMAT.md`), ALSO write an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.

## Decisions

- **`keystore` counts as the command only when it is the first word, and is a separate commander program.** `-e` is required on `rocketh`, and commander also enforces a parent's required options on subcommands. A deploy run takes no word there, so `rocketh -e keystore` works as before.
- **The file is read again just before it is replaced, and any change is a refusal.** The keystore may be shared by several projects, and a human is typing between the read and the write. There is no lock, since Hardhat takes none.
- **What was typed on the command line is never repeated.** Commander quotes unknown options and commands, which could be the secret, so those messages are replaced.
- **`set` accepts Hardhat's names, minus those rocketh could not look up.** Names over 64 characters and names that look like a private key are refused. `__proto__` is refused too, because it would break Hardhat's own HMAC check. `delete` accepts any name, so a bad one can still be removed.
- **A mistyped confirmation starts the new password again.** Hardhat asks only for the confirmation, for ever, which cannot be answered if the first entry was the typo.
- **A secret made only of spaces is refused**, where Hardhat refuses only an empty one.
- **An existing `hardhat.checksum` is reused, never overwritten**, when the development keystore is created. It is written only after the secret was typed, so a cancelled `set --dev` leaves nothing.
- **Files rocketh writes are readable by their user only (0600)**, including one that replaces a file Hardhat wrote with wider permissions.
- **`get`, `rename` and `change-password` are not offered.** The task lists four commands and excludes showing a secret.
- **The core message for a variable that was not found now names `rocketh keystore set <name>`**, since a Foundry user meets it when they need the command. This is why `rocketh` has a patch bump and three pinned messages in tests changed.
- **Two read errors no longer say that Hardhat wrote the file**, as rocketh may have written it.
- **The live round trip with the plugin is tested in hardhat-deploy**, which already has it installed, so `@rocketh/node` gains no development dependency.
- **ADR written: `docs/adr/0028-rocketh-keystore-writes-hardhats-keystore-files.md`**, with a pointer from ADR 0027.
