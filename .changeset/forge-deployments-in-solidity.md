---
'@rocketh/forge': minor
---

`rocketh-forge solidity` lets forge tests and scripts read what rocketh deployed, by name and typed: `deployer.Counter()` returns a `Counter`. A plain `forge test` reads a fixture made by running the deploy scripts on a fresh anvil (its state loaded with `vm.loadAllocs`); `ROCKETH_ENVIRONMENT`, or the current chain, selects an environment's saved records instead. A proxy is typed with its implementation, a diamond with an interface generated from its merged ABI.
