# @rocketh/forge

## 0.1.2

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/node@0.26.0
  - @rocketh/core@0.30.0
  - rocketh@0.29.1

## 0.1.1

### Patch Changes

- Updated dependencies [1701c57]
- Updated dependencies [732e5a1]
- Updated dependencies [63b44a1]
- Updated dependencies [6d5e81e]
- Updated dependencies [76c7b51]
- Updated dependencies [bded2ec]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [8eb7d51]
- Updated dependencies [04fb735]
  - rocketh@0.29.0
  - @rocketh/node@0.25.0
  - @rocketh/core@0.29.0

## 0.1.0

### Minor Changes

- 5f32156: `rocketh-forge solidity` lets forge tests and scripts read what rocketh deployed, by name and typed: `deployer.Counter()` returns a `Counter`. A plain `forge test` reads a fixture made by running the deploy scripts on a fresh anvil (its state loaded with `vm.loadAllocs`); `ROCKETH_ENVIRONMENT`, or the current chain, selects an environment's saved records instead. A proxy is typed with its implementation, a diamond with an interface generated from its merged ABI.
- 5f32156: New package `@rocketh/forge`, with the `rocketh-forge` command. `rocketh-forge artifacts` generates typed artifacts from forge's `out/` (after `forge build`), the same module hardhat-deploy generates from Hardhat's artifacts. The generator they share now lives in `@rocketh/node/typed-artifacts`; hardhat-deploy's output is unchanged, byte for byte.

  hardhat-deploy now imports that generator from `@rocketh/node/typed-artifacts`, so it requires `@rocketh/node` 0.24 or newer: upgrade both together.

### Patch Changes

- Updated dependencies [5f32156]
- Updated dependencies [7bd5a02]
- Updated dependencies [9600d49]
  - @rocketh/node@0.24.0
  - rocketh@0.28.0
  - @rocketh/core@0.28.0
