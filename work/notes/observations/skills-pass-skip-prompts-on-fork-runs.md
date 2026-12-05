---
title: 'The agent skills still pass --skip-prompts on every fork run, for a reason that no longer holds'
type: observation
status: spotted
spotted: 2026-12-05
---

# The agent skills still pass `--skip-prompts` on every fork run

Since `verified-fork-run-does-not-ask`, a fork run whose node confirms it is a fork asks nothing by default, so the fork commands in `skills/rocketh-safe-owned-changes/SKILL.md` (the rehearsal) and `skills/rocketh-deploy/references/rocketh-cli.md` / `hardhat-deploy.md` (the finished check) no longer need `--skip-prompts` for the confirmation, and `skills/rocketh-deploy/SKILL.md` explains the exception in those terms. The flag is still harmless there (it also forces `--on-unknown-signer throw`, which an agent without a terminal gets anyway), but the stated reason has drifted; worth a review pass of the skills' wording.
