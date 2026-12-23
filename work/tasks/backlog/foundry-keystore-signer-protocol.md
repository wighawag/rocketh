---
title: 'A signer protocol for Foundry keystore accounts'
slug: foundry-keystore-signer-protocol
needsAnswers: true
blockedBy: []
covers: []
---

<!-- open-questions -->

## Open questions

1. **Where does the password come from?** An interactive prompt (and what when stdin is not a TTY, as in CI), forge's `ETH_PASSWORD` variable, a password file (forge's `--password-file`), or all three in a fixed order.
2. **Which package?** `@rocketh/signer` (next to `privateKey`, so it is opt-in through `signerProtocols`) is the natural home; decrypting a v3 keystore (scrypt or pbkdf2) needs a dependency, which AGENTS.md says to ask about first. Name the candidate and its size.
3. **Where are keystores looked up?** `~/.foundry/keystores/<name>` as forge does, overridable (forge's `--keystore` path / `ETH_KEYSTORE`).

<!-- /open-questions -->

## What to build

A Foundry user keeps keys in Foundry's encrypted keystore (`cast wallet import <name>`, then `forge script --account <name>`). rocketh cannot read it, so a forge project deploying with rocketh ends up with a raw private key in `.env.<network>.local`, and two places configure who deploys (rocketh's named accounts, and forge's key options for `forge script`). Spec `environment-accounts` adds mnemonics and key lists as an environment setting, and says signer protocols remain for external signers; a keystore is one. Build a `foundryKeystore:<name>` protocol (name to be confirmed) that decrypts the named keystore and signs locally, like `privateKey`, so `deployer: {sepolia: 'foundryKeystore:deployer'}` uses the same account as `forge script --account deployer`.

## Acceptance criteria

- [ ] The open questions are answered and recorded here.
- [ ] A named account resolves to the keystore's address and signs through the `signerOnly` path, as `privateKey` does.
- [ ] A missing keystore, a wrong password and a missing password each fail as an unresolvable account naming the account and environment, never printing the password (see task `unset-signer-key-is-an-unresolvable-account` for the reporting path).
- [ ] Tests use a keystore fixture in a temp directory and assert the real `~/.foundry` is untouched.
- [ ] The named-accounts docs show it; a changeset.

## Blocked by

- Nothing to start, but the open questions need an answer. Related: spec `environment-accounts` (mnemonics and key lists, not keystores), and task `rocketh-cli-reads-hardhats-keystore`, which needs the same hidden password prompt: whichever lands first adds it.

## Prompt

> Goal: let rocketh sign with an account from Foundry's keystore, so a forge user configures a deployer once. Read `@rocketh/signer`'s `privateKey` (the shape of a protocol: a function from the definition string to a `signerOnly` signer), the `signerProtocols` config, and spec `environment-accounts` (what it covers, and that it leaves external signers to protocols). Check Foundry's current keystore location and format in its docs before relying on this description, and record the source.
>
> Source of the friction: a forge spike of a template, which had to put a raw key in a git-ignored env file.
>
> FIRST, check this task against current reality (it is a launch snapshot and may have DRIFTED): does it still match the code in `tasks/done/`, the relevant ADRs, and the tasks it depends on? If a dependency landed differently than this task assumes, or an ADR superseded an assumption here, do NOT build on the stale premise: route the task to needs-attention with the discrepancy as the reason (WORK-CONTRACT.md "Drift is a needs-attention signal"). Building on a stale task produces wrong-but-compiling work.
>
> RECORD non-obvious in-scope decisions you make while building, in a `## Decisions` block at the end of your FINAL REPORT. When the task did not specify some behaviour and you have to CHOOSE, do not leave the choice silent for a reviewer to reverse-engineer. That block is the ONE sanctioned channel for build-time rationale, and the runner transcribes it verbatim into the done record in the same commit as the done-move. So do NOT try to write the done record, the commit message, or the PR body yourself, and do NOT open a `work/notes/observations/decisions-<slug>.md` note. If the choice meets the ADR gate (hard to reverse + surprising without context + a real trade-off, see `ADR-FORMAT.md`), ALSO write the durable WHY as an ADR in `docs/adr/` and name it in the block. An un-recorded in-scope decision is a review FINDING, not a silent default.
