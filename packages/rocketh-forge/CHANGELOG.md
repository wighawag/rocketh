# @rocketh/forge

## 0.2.1

### Patch Changes

- Updated dependencies [9a02211]
  - @rocketh/node@0.33.0

## 0.2.0

### Minor Changes

- d2935e6: A call that fails on the in-process chain says where in the Solidity source, in a project compiled with forge that has `@rocketh/forge` installed: the error's stack starts with the Solidity functions the call went through, each with its file and line, and the same lines are its `solidityTrace`. When the contract gave no reason, the message ends with one (`Reason: 0x... was called and has no code`). It works for transactions, reads and gas estimates. `ast = true` in `foundry.toml` adds the names of internal functions.

  It is on by default. A call that succeeds costs nothing more, and one that fails is run twice. `createInProcessChain({solidityTrace: false})` turns it off. It needs a webevm and an evm2-wasm that have it; with older ones, and in a Hardhat project, errors are what they were.

  What finds the lines is `@rocketh/core/solidity-trace`, which no other module imports, and what reads forge's output is `@rocketh/forge/solidity-build`. `@rocketh/forge/webevm-node` gives the same to webevm-node: `webevm-node --hook @rocketh/forge/webevm-node`.

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0
  - rocketh@0.37.0
  - @rocketh/node@0.32.0

## 0.1.10

### Patch Changes

- Updated dependencies [dd85b7d]
  - rocketh@0.36.0
  - @rocketh/node@0.31.0

## 0.1.9

### Patch Changes

- Updated dependencies [28f9518]
  - rocketh@0.35.0
  - @rocketh/node@0.30.1

## 0.1.8

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0
  - rocketh@0.34.0
  - @rocketh/node@0.30.0

## 0.1.7

### Patch Changes

- Updated dependencies [0aece90]
- Updated dependencies [7f03611]
  - @rocketh/core@0.32.0
  - rocketh@0.33.0
  - @rocketh/node@0.29.0

## 0.1.6

### Patch Changes

- Updated dependencies [44c511f]
  - rocketh@0.32.0
  - @rocketh/node@0.28.1

## 0.1.5

### Patch Changes

- Updated dependencies [8f2906b]
  - rocketh@0.31.0
  - @rocketh/node@0.28.0

## 0.1.4

### Patch Changes

- b26ec7a: A run stopped by the node now says why. A refusal, such as an account without funds, reaches rocketh as the node's JSON-RPC error, which is not an `Error`, and the `rocketh` command crashed with `UnhandledPromiseRejection ... "#<Object>"`. It now prints the message and the code (`Insufficient funds for gas * price + value (code -32003)`) and exits with code 1. A node that cannot be reached is reported the same way, with the endpoint redacted: the stack trace printed before showed the whole URL, its API key included.

  `hardhat deploy`, `rocketh-forge`, `rocketh-export`, `rocketh-doc` and `rocketh-verify` print anything thrown that is not an error in the same way, and `rocketh-export --verify` no longer shows the endpoint's key when the node does not answer. `rocketh` and `@rocketh/node` export the wording as `describeRpcFailure`.

- Updated dependencies [ec847f6]
- Updated dependencies [b26ec7a]
- Updated dependencies [7b5aab4]
- Updated dependencies [da56dc9]
- Updated dependencies [b2e1e96]
- Updated dependencies [f4b0fd4]
- Updated dependencies [cca70fd]
- Updated dependencies [c36ebc1]
- Updated dependencies [39da12b]
- Updated dependencies [1c68659]
- Updated dependencies [19c6e5b]
  - rocketh@0.30.0
  - @rocketh/node@0.27.0
  - @rocketh/core@0.31.0

## 0.1.3

### Patch Changes

- fa27ca7: The `rocketh`, `rocketh-verify` and `rocketh-forge` CLIs load their `.env` files with ldenv 0.10 (was 0.6), so a `.env` can name more files in `LDENV_EXTRA_FILES` (a dev stack's ports file, say) and a `${PORT_X}` reference from one of them expands to its value instead of an empty string. An env file written for ldenv 0.6 can read differently: `ENV_ROOT_FOLDER` is replaced by `LDENV_OVERRIDE_FOLDER` or `LDENV_BASE_FOLDER`, `.root.env` and `MODE_ENV` are no longer read, `ENV_EXTRA_FILES` in a file is refused, `${X}` resolves to X's final value whichever file sets it, a reference cycle is an error, and a value from the process environment is no longer expanded. An env file ldenv refuses stops the CLI with `<cli>: <reason>`, the reason naming the file, exit 1. The process env still wins over every file. `rocketh` no longer depends on ldenv (it imported nothing from it).
- Updated dependencies [fa27ca7]
  - @rocketh/node@0.26.1
  - rocketh@0.29.2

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
