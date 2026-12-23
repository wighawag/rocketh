---
title: 'A memory run with no provider runs on a chain in the same process'
slug: a-memory-run-has-its-own-chain
spec: in-process-chain
blockedBy: []
covers: [1, 2, 5, 7, 8]
---

## What to build

`rocketh -e memory`, and `loadAndExecuteDeploymentsFromFiles({})` or `loadEnvironmentFromFiles({})` in a test, run on a chain created in the same process: webevm on the evm2 engine, wrapped by `@webevm/devnode` with anvil's ten accounts and impersonation available, Osaka rules. The Node runtime creates it and gives it to the run as the provider. `webevm`, `@webevm/devnode` and `evm2-wasm` are optional peer dependencies reached by dynamic import.

## Acceptance criteria

- [ ] A run named `memory`, or naming no environment, with no provider, deploys a real contract with nothing listening on any port, and the returned environment's provider still answers afterwards.
- [ ] An explicit provider wins, and so does `environments.memory.overrides.rpcUrl`; a fork run, and any other environment name, are as before.
- [ ] The chain id is the one `environments.memory.chain` declares, else 31337. Nothing is saved unless asked.
- [ ] With saving on, a second run deploys again, also within the same second and process: the earlier records are moved aside.
- [ ] With any of the three packages missing, or a `webevm` with no evm2 engine, the run fails before anything runs, naming what is missing and the command that installs it; the CLI prints that without a stack trace.
- [ ] The process ends by itself after the run. The packages are loaded only when a run needs the chain, and no published type of `@rocketh/node` imports from them.
- [ ] An end-to-end test runs the built or source `rocketh` bin with `-e memory` in a temporary project. A Hardhat run still uses EDR (existing hardhat-deploy tests pass unchanged).

## Blocked by

- None, can start immediately.

## Prompt

> Give `@rocketh/node` an in-process chain for `memory` runs. The entry points are in its executor module, which already adds the runtime's prompt and secret resolver to the run parameters in one place. Core's `getEnvironmentName` says whether a run is `memory` or a fork. Resolve the wasm through `createRequire` from this package, compile it once per process, and create one engine per node (webevm's rule).
>
> Read spec `in-process-chain`, `AGENTS.md`, `CONTEXT.md` and ADRs 0002, 0019, 0020, 0021 and 0031 first, and check this task against the code: it is a launch snapshot. Test first. Record non-obvious choices in a `## Decisions` block of your final report; do no git. Never read a `*.local` file, bound every shell command, and stop every process you start.
