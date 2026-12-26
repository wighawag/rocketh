# @rocketh/viem

## 0.20.13

### Patch Changes

- Updated dependencies [d2935e6]
  - @rocketh/core@0.34.0

## 0.20.12

### Patch Changes

- Updated dependencies [00019c0]
- Updated dependencies [f71b2f6]
  - @rocketh/core@0.33.0

## 0.20.11

### Patch Changes

- Updated dependencies [0aece90]
  - @rocketh/core@0.32.0

## 0.20.10

### Patch Changes

- Updated dependencies [7b5aab4]
- Updated dependencies [da56dc9]
- Updated dependencies [b2e1e96]
- Updated dependencies [f4b0fd4]
- Updated dependencies [cca70fd]
- Updated dependencies [1c68659]
  - @rocketh/core@0.31.0

## 0.20.9

### Patch Changes

- Updated dependencies [d71146b]
  - @rocketh/core@0.30.0

## 0.20.8

### Patch Changes

- Updated dependencies [76c7b51]
- Updated dependencies [053e2aa]
- Updated dependencies [5aa33af]
- Updated dependencies [04fb735]
  - @rocketh/core@0.29.0

## 0.20.7

### Patch Changes

- Updated dependencies [7bd5a02]
  - @rocketh/core@0.28.0

## 0.20.6

### Patch Changes

- Updated dependencies [f06c255]
  - @rocketh/core@0.27.0

## 0.20.5

### Patch Changes

- b575172: The package READMEs (what npm shows) are now short entry points: what the package is, how to install and wire it, one example, and links to the rocketh.dev pages that document it. Their links are absolute, so they work on npm. hardhat-deploy's README and its `init` template link to the new hardhat-deploy pages.
- Updated dependencies [ff0181d]
- Updated dependencies [b575172]
  - @rocketh/core@0.26.1

## 0.20.4

### Patch Changes

- 2fbb55b: README corrections from a documentation audit against the code: `rocketh-doc --except-suffix` takes one comma-separated value; the Etherscan verifier uses Etherscan's V2 API for every chain, and Blockscout has default endpoints for common chains; `viem` is a property in a deploy script, not a function; `@rocketh/web`'s `setupEnvironment` takes a `deploymentStore` option, `loadDeploymentsFromIndexedDB` is deprecated and IndexedDB storage is not a stub; `@rocketh/proxy` forces `strictBytecodeMatch: false` on the proxy contract only; the unknown-signer policy precedence includes the top-level config; the playground's `docs:build` script and button label; and two dead links in the hardhat-deploy README. The root README, published as `rocketh`'s npm README, now lists `@rocketh/viem` and `@rocketh/playground` and requires Node.js 22 or later.

## 0.20.3

### Patch Changes

- Updated dependencies [832b78c]
  - @rocketh/core@0.26.0

## 0.20.2

### Patch Changes

- Updated dependencies [2f05095]
  - @rocketh/core@0.25.1

## 0.20.1

### Patch Changes

- Updated dependencies [626ff54]
  - @rocketh/core@0.25.0

## 0.20.0

### Minor Changes

- 77d4f02: Require `eip-1193@^0.7.1`, a breaking release of the EIP-1193 types, and move to the renamed helpers `@eip-1193/jsonrpc-provider@^0.5.0` (was `eip-1193-jsonrpc-provider`) and `@eip-1193/signer@^0.4.0` (was `eip-1193-signer`).

  Provider types: every slot that takes a provider (`ExecutionParams.provider`, a chain config's `provider`, a `remote` signer, `BaseProvider`) and `env.network.provider` are now `EIP1193CoreProvider` instead of `EIP1193ProviderWithoutEvents`. Since eip-1193 0.7.0 the latter means the browser-wallet surface, so it rejected a provider typed as `EIP1193NodeProvider` or `EIP1193HttpNodeProvider` although rocketh never calls a wallet-only method. `EIP1193CoreProvider` is the set every provider serves, so a wallet, a node and an HTTP node provider are all accepted. In exchange, `env.network.provider` no longer advertises `wallet_*` methods or `eth_subscribe`: rocketh may be running against a node or over plain HTTP, where neither exists.

  What can break in your own code: the provider types rocketh exposes (such as `env.network.provider`) come from `eip-1193`, and 0.7.0 removed the `request()` catch-all overload. A call to a method that is not in the provider's method table, such as `evm_mine` or `hardhat_impersonateAccount`, used to compile silently and is now a type error; type the call against an extended table (`RequestRPC<CoreMethods & {evm_mine: {params: []; result: string}}>`), or for a genuinely dynamic call cast with `provider as unknown as EIP1193GenericRequestProvider`. `EIP1193FeeHistory.reward` is now optional and `gasUsedRatio` is `number[]`.

  Fixed: the gas-price estimate no longer crashes when `eth_feeHistory` omits `reward`, which a node does for an empty `rewardPercentiles` list. It now returns no estimates for no percentiles, and names the missing field otherwise.

### Patch Changes

- Updated dependencies [77d4f02]
- Updated dependencies [73cb641]
- Updated dependencies [5cc0bbd]
  - @rocketh/core@0.24.0

## 0.19.18

### Patch Changes

- e06dd5d: Every published package now declares a `funding` field, so `npm fund` resolves to the same destinations as `.github/FUNDING.yml` instead of returning nothing. `@rocketh/diamond` and `@rocketh/proxy` additionally ship a `THIRD-PARTY-NOTICES.md` beside their vendored Solidity, recording the upstream project, the version stamps that are recoverable from the sources, the copyright line and the MIT permission notice: an SPDX identifier alone does not satisfy MIT's requirement that the notice travel with the code. No Solidity source or built artifact changed.
- Updated dependencies [e06dd5d]
  - @rocketh/core@0.23.1

## 0.19.17

### Patch Changes

- Updated dependencies [66fc44f]
  - @rocketh/core@0.23.0

## 0.19.16

### Patch Changes

- Updated dependencies [f1301be]
  - @rocketh/core@0.22.0

## 0.19.15

### Patch Changes

- Updated dependencies [4a0525e]
- Updated dependencies [2e06f01]
  - @rocketh/core@0.21.0

## 0.19.14

### Patch Changes

- Updated dependencies [6a274cb]
- Updated dependencies [d479e65]
- Updated dependencies [ef77a3d]
  - @rocketh/core@0.20.0

## 0.19.13

### Patch Changes

- ef2a3f6: Point the playground README at the documentation's new URL, and replace the six-line stub READMEs with real package documentation: what the package is for, how to wire it into `rocketh/config.ts`, a worked example, an option reference, and the gotchas that are easy to get wrong (proxy initializers running through `execute`, a diamond's facet set being declarative so a removed entry removes selectors on chain, `@rocketh/viem` writes bypassing the managed broadcast path, an empty export being an error rather than a no-op).
- 28426fe: Rewrite the npm-facing metadata so the packages are discoverable by the terms people actually search, rather than by a name they have to already know.

  Every package carried the same four keywords (`rocketh`, `ethereum`, `deployment`, `test`), which meant the scope was findable only by someone who had already heard of it. Keywords are now per-package and include the terms a search starts from: `hardhat-deploy`, `solidity`, `smart-contracts`, `evm`, `viem`, plus the specifics each package is the answer to (`create2`/`create3`, `uups`/`erc1967`/`erc173`, `eip-2535`, `etherscan`/`sourcify`, `safe`/`multisig`).

  Descriptions defined each package in terms of rocketh itself ("provide deploy function for rocketh"), which is the one thing a first-time reader on npm cannot yet resolve. They now lead with the capability and anchor it to known concepts. Also fixes a typo in `@rocketh/read-execute` ("read abd execute").

  `rocketh`'s `homepage` now points at https://rocketh.dev rather than the monorepo README.

- Updated dependencies [ef2a3f6]
- Updated dependencies [28426fe]
- Updated dependencies [e7ce24b]
  - @rocketh/core@0.19.13

## 0.19.12

### Patch Changes

- Updated dependencies [916507d]
  - @rocketh/core@0.19.12

## 0.19.11

### Patch Changes

- Updated dependencies [8547e39]
  - @rocketh/core@0.19.11

## 0.19.10

### Patch Changes

- b34e921: Dependency maintenance: bump transitive runtime dependency ranges across all published packages. Notable bumps: `viem` ^2.48.2 → ^2.55.13, `abitype` ^1.2.4 → ^1.3.0, `commander` ^14.0.3 → ^15.0.0, `chalk` 5.6.2 → 6.0.0, `fs-extra` ^11.3.4 → ^11.4.0, `ldenv` ^0.5.0 → ^0.6.0, `hardhat` peer ^3.6.0 → ^3.12.0, `ipfs-gateway-emulator` 4.2.1-ipfs.2 → 5.0.0, `typedoc` ^0.28.19 → ^0.28.20. `zod` is kept on ^3.25.76 (not bumped to 4.x) so `hardhat-deploy` stays compatible with hardhat's zod 3 tree. Root dev tooling also bumped (`@types/node` 25 → 26, `nx` 22 → 23, `@changesets/cli` 2 → 3, `tsx`, `prettier`, `@vitest/coverage-v8`, `vitest`); `syncpack` removed (v15 has pnpm interop issues). No public API changes — typecheck, the 444-test suite, and a cache-busted build all pass.
- Updated dependencies [b34e921]
  - @rocketh/core@0.19.10

## 0.19.9

### Patch Changes

- Updated dependencies [c833bda]
  - @rocketh/core@0.19.9

## 0.19.8

### Patch Changes

- Updated dependencies [11ab414]
- Updated dependencies [a5db88c]
- Updated dependencies [aac0ca1]
- Updated dependencies [9319520]
- Updated dependencies [2797550]
- Updated dependencies [43b9545]
- Updated dependencies [e20634b]
- Updated dependencies [d800333]
- Updated dependencies [01d5bfb]
  - @rocketh/core@0.19.8

## 0.19.7

### Patch Changes

- Updated dependencies [09ea46d]
  - @rocketh/core@0.19.7

## 0.19.6

### Patch Changes

- Updated dependencies [6456996]
  - @rocketh/core@0.19.6

## 0.19.5

### Patch Changes

- Updated dependencies [7249888]
  - @rocketh/core@0.19.5

## 0.19.4

### Patch Changes

- Updated dependencies [b2987d7]
  - @rocketh/core@0.19.4

## 0.19.3

### Patch Changes

- Updated dependencies [034b3a7]
  - @rocketh/core@0.19.3

## 0.19.2

### Patch Changes

- Updated dependencies [c6fa24e]
  - @rocketh/core@0.19.2

## 0.19.1

### Patch Changes

- packagesWithLogsEnabled + latest deps
- Updated dependencies
  - @rocketh/core@0.19.1

## 0.19.0

### Minor Changes

- autoMine

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.19.0

## 0.18.4

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.4

## 0.18.3

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.3

## 0.18.2

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.2

## 0.18.1

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.1

## 0.18.0

### Minor Changes

- inject default chains instead of getting it at runtime

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.18.0

## 0.17.14

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.17

## 0.17.13

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.16

## 0.17.12

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.15

## 0.17.11

### Patch Changes

- latest deps
- Updated dependencies
  - @rocketh/core@0.17.14

## 0.17.10

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.13

## 0.17.9

### Patch Changes

- add metadata to packages
- Updated dependencies
  - @rocketh/core@0.17.12

## 0.17.8

### Patch Changes

- add licenses
- Updated dependencies
  - @rocketh/core@0.17.11

## 0.17.7

### Patch Changes

- update deps
- Updated dependencies
  - @rocketh/core@0.17.10

## 0.17.6

### Patch Changes

- 8ef1407: fix typos + improvements
- ef83a74: update deps
- 7c42de1: fixes types
- ce1e98f: readme
- e01378e: publish src too
- Updated dependencies [8ef1407]
- Updated dependencies [ef83a74]
- Updated dependencies [ce1e98f]
- Updated dependencies [e01378e]
  - @rocketh/core@0.17.9

## 0.17.5

### Patch Changes

- Updated dependencies
  - @rocketh/core@0.17.8

## 0.17.4

### Patch Changes

- Updated dependencies [f7a81d8]
  - @rocketh/core@0.17.7

## 0.17.3

### Patch Changes

- e737031: add option to get a contract with specific account
- Updated dependencies [f4431ed]
  - @rocketh/core@0.17.6

## 0.17.2

### Patch Changes

- update deps and dev deps
- Updated dependencies
  - @rocketh/core@0.17.5

## 0.17.1

### Patch Changes

- 6642ece: reorg using @rocketh/core for utility functions and types (still reexported from rocketh)

## 0.17.0

### Minor Changes

- d67b01f: reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

## 0.17.0-next.0

### Minor Changes

- reorg the package, to use rocketh you now need rocketh + @rocketh/node (for cli and rocketh.ts support)

## 0.16.0

### Minor Changes

- add @roceth/core

## 0.15.1

### Patch Changes

- latest deps

## 0.15.0

### Patch Changes

- 691d296: fixes
- 68151ae: rname target to environment
- e2dbd6f: revamp of types and resolution
- e260c6d: fix

## 0.15.0-testing.3

### Patch Changes

- fixes

## 0.15.0-testing.2

### Patch Changes

- rname target to environment

## 0.15.0-testing.1

### Patch Changes

- fix

## 0.15.0-testing.0

### Patch Changes

- revamp of types and resolution

## 0.14.2

### Patch Changes

- fix

## 0.14.1

### Patch Changes

- latest deps + fix eth_feeHistory

## 0.14.0

### Minor Changes

- setup for both deployScript and loadAndExecuteDeployments

## 0.13.5

### Patch Changes

- split getWritableContract and getContract

## 0.13.4

### Patch Changes

- allow to get by deployment

## 0.13.3

### Patch Changes

- fix

## 0.13.2

### Patch Changes

- fix
