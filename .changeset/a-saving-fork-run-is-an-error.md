---
'rocketh': minor
'@rocketh/node': minor
'hardhat-deploy': minor
---

**Breaking: a fork run asked to save is now an error** (ADR 0023). A combination that was accepted before now fails, before any script runs: `saveDeployments: true` with a fork input (`environment: {fork: ...}`), `rocketh -e <network> --is-fork --save-deployments` (message on stderr, exit code 1), and `hardhat deploy --save-deployments true` with `HARDHAT_FORK` (which the task used to ignore without a word; it now fails before compiling). Saving there wrote the rehearsal into the live network's own deployment records. To keep the deployments of a long-lived fork, declare it as an environment of its own (the forked chain's id, the fork node's endpoint) and deploy to it without declaring a fork. A fork run without the option still does not save, and an explicit `saveDeployments: false` is unchanged. `rocketh` exports the check as `refuseSavingAForkRun`, so an entry point can refuse at its own boundary with the same message.
