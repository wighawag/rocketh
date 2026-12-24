---
'rocketh': minor
'@rocketh/node': minor
---

A `memory` run with no provider now runs on a chain in the same process: `rocketh -e memory`, or `loadAndExecuteDeploymentsFromFiles({})` in a test, needs no anvil and no Hardhat. Install its packages, which are optional peer dependencies, to use it: `webevm`, `@webevm/devnode` and `evm2-wasm`. The chain holds anvil's ten accounts, or the `localAccounts` the environment declares, funded. An environment named `memory` that declared a `chain` used to connect to that chain's endpoint (`127.0.0.1:8545` for 31337, or its `chains[<id>].rpcUrl`): to keep doing so, give it the endpoint in its own `overrides.rpcUrl`.

`createInProcessChain()`, from `@rocketh/node/in-process-chain`, gives that chain to a caller: its provider, to hand to a run of an environment of any name, and its state as the alloc map forge's `vm.loadAllocs` reads.
