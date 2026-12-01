---
'@rocketh/core': minor
'rocketh': minor
'@rocketh/node': minor
'@rocketh/web': minor
'@rocketh/test-utils': minor
---

A dev reset moves the old records aside instead of deleting them (ADR 0020). When a chain's genesis changed (with `deleteDeploymentsIfDifferentGenesisHash` on), and now also when a dev run finds records made on another dev chain id (a dev node restarted with a fresh id), the records are moved to `deployments/<environment>/.previous/` (replaced on every reset) with a console notice naming the old and new ids or genesis hashes. The genesis reset used to delete them silently. A chain id change resets only when the run is a dev run, the recorded id is 31337, 1337 or an undescribed id in the local dev range, and `deleteDeploymentsIfDifferentGenesisHash` is on; every other mismatch still throws, now with a hint naming that rule.

`DeploymentStore` gains an optional `archive(deploymentsFolder, environmentName, archiveName)` method, implemented by the `@rocketh/node` filesystem store, the `@rocketh/web` VFS store and `@rocketh/test-utils`' `createMapDeploymentStore`. A store without it falls back to deleting, and the notice says nothing was kept. `rocketh` exports `isDevNodeChainId` and `PREVIOUS_RECORDS_FOLDER`.
