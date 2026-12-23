---
title: 'A caller can create the in-process chain itself and export its state for forge'
slug: create-an-in-process-chain-and-export-its-state
spec: in-process-chain
blockedBy: [the-in-process-chain-holds-the-local-accounts]
covers: [2, 6]
---

## What to build

`createInProcessChain()` on a subpath of `@rocketh/node` returns the chain a `memory` run uses: its provider, its state as the genesis alloc map `vm.loadAllocs` reads together with the head block's number and timestamp, and a way to dispose of it. A caller hands the provider to a run of any environment name.

## Acceptance criteria

- [ ] A run named `ephemeral`, given the provider, saves when asked to, and its provider can be used after the run: the two uses jolly-roger has of Hardhat's chain (`contracts/utils/in-process-chain.ts`, `contracts/scripts/deploy-ephemeral.ts`) are both shown by a test.
- [ ] The exported state has the code, storage, nonces and balances the run left, and satisfies the `FixtureState` type of `@rocketh/forge` without a conversion.
- [ ] With `forge` installed, a test loads the exported state in a real `forge test` that reads the deployed contract; without it the test skips.
- [ ] Options: the chain id and the accounts. The published types name no optional peer.

## Blocked by

- `the-in-process-chain-holds-the-local-accounts`

## Prompt

> Publish the in-process chain of `@rocketh/node` as a function on its own subpath. `FixtureChain` in `@rocketh/forge` is the consumer to fit, but do not switch the fixture to it.
>
> Read spec `in-process-chain`, `AGENTS.md`, `CONTEXT.md` and ADRs 0002, 0019, 0020, 0021 and 0031 first, and check this task against the code: it is a launch snapshot. Test first. Record non-obvious choices in a `## Decisions` block of your final report; do no git. Never read a `*.local` file, bound every shell command, and stop every process you start.
