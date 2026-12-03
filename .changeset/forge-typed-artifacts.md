---
'@rocketh/forge': minor
'@rocketh/node': minor
'hardhat-deploy': minor
---

New package `@rocketh/forge`, with the `rocketh-forge` command. `rocketh-forge artifacts` generates typed artifacts from forge's `out/` (after `forge build`), the same module hardhat-deploy generates from Hardhat's artifacts. The generator they share now lives in `@rocketh/node/typed-artifacts`; hardhat-deploy's output is unchanged, byte for byte.

hardhat-deploy now imports that generator from `@rocketh/node/typed-artifacts`, so it requires `@rocketh/node` 0.24 or newer: upgrade both together.
