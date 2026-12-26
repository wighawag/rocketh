---
status: accepted
---

# A memory run with no provider has a chain in the same process: webevm, on evm2, in the Node runtime only

A `memory` run needed a provider handed to it, and the only one that came for free was Hardhat's, so a Foundry user had to start a node on a port to run or test deploy scripts. We decided that the Node runtime (`@rocketh/node`) creates a chain in its own process when the run is `memory` and nothing says where to connect, and gives it to the run as the provider. Core learns nothing new: to it this is a run with a provider, on a dev chain (spec `in-process-chain`).

- **The chain is webevm**, wrapped by `@webevm/devnode` for the accounts, the signing methods and impersonation. It runs in Node and in a browser, follows mainnet's hardfork (Osaka by default), and its state loads into a real `forge test` with `vm.loadAllocs`.
- **The engine is evm2**, its wasm read from the installed `evm2-wasm`. webevm defaults to `@ethereumjs/evm` so that a web page has no wasm to download, a reason that does not apply to a command reading a file from disk. Only the Node runtime chooses it: a browser consumer keeps choosing its own.
- **The three packages are optional peer dependencies**, reached by a dynamic import, so a user who never runs in process installs nothing for it. A run that needs them and does not find them fails with the command to run.
- **Only `memory` gets it by itself**, and only when no provider and no `environments.memory.overrides.rpcUrl` is given. Any other name keeps meaning a network somewhere, so a missing endpoint stays an error rather than a deployment to nowhere. A caller who wants another name on this chain creates it and hands over its provider.

## Considered Options

- **EDR without Hardhat** (`@nomicfoundation/edr`). It can fork, but it is a native binary for Node only, its API follows Hardhat's needs, and it cannot dump its state, so a forge fixture could only be a replay.
- **`@ethereumjs/vm` directly.** An execution library, not a node: everything webevm adds would have to be written again.
- **tevm.** Its latest releases were pre-releases moving to another engine.
- **anvil as a subprocess.** A node on a port and a binary npm does not install. It stays what fork runs use, since webevm does not fork.
- **A new package for it.** Rejected: users would install four packages rather than three for the same thing.

The measurements are in `work/notes/findings/in-process-chain-without-hardhat.md`.

## Consequences

- An environment named `memory` that declares `chain: 31337` and no endpoint used to dial `127.0.0.1:8545` (ADR 0021). It now runs in process.
- Osaka's rules apply, the cap of 16,777,216 gas on one transaction included.
- Hardhat projects are unchanged: hardhat-deploy always gives a provider, which wins.
- What contracts log with `console.log` is printed by default, when Hardhat prints it: a test moved here from Hardhat shows the same lines. So rocketh marks the call it makes to explain a mined revert (`diagnosticRequest`), which would print them again.
