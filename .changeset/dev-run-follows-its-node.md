---
'rocketh': minor
'@rocketh/test-utils': minor
---

A dev run follows its node's chain id (ADR 0020). An environment declaring 31337 or 1337 whose node reports the other dev id, or an id in the local dev range (a dev node started with `DEV_CHAIN_ID=fresh`), now adopts the node's id without a warning and keeps the dev configuration: `chains[31337]` for an in-range id, else the declared id's entry, with `info.id` set to the node's id, whatever the runtime prefilled in `chains`. That includes the reset default: `deleteDeploymentsIfDifferentGenesisHash` is on for a dev run against an in-range id, as for 31337. An in-range id described in `chains` is a real network, and every other combination behaves as before. `rocketh` exports the predicate `isDevRun(config, declaredChainId, nodeChainId)` and `devRunConfigurationChainId`.

`createTestEnvironment` gains `describedChainId`, the id under which it injects its default `chains` entry (defaults to `chainId`), to model a node reporting an id the config does not describe.
