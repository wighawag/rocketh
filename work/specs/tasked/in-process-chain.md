---
title: 'An in-process chain for memory runs without Hardhat'
slug: in-process-chain
taskedAfter: [environment-accounts]
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) and the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked: they move into tasks or ADRs, and this spec settles to its durable framing of Problem, Solution, User Stories and Out of Scope.)

## Problem Statement

rocketh's `memory` environment needs an EIP-1193 provider handed to it, and today the only one that comes for free is Hardhat's (EDR, through hardhat-deploy). A user without Hardhat, a Foundry user in particular, has to start a node on a port (anvil) to run their deploy scripts in a test, and has to stop it afterwards. Spec `deployments-in-solidity` makes this worse rather than incidental: producing a fixture for `forge test` means running the deploy scripts on a chain fresh from genesis, so without an in-process chain every Foundry test run needs a node on a port first.

## Solution

rocketh provides an in-process chain for `memory` runs when no provider is given: `rocketh` (and `loadAndExecuteDeploymentsFromFiles` in a test) runs the deploy scripts against a chain that lives in the same process, from genesis, with the accounts the config names, impersonation and balance setting available, and nothing to start or stop. It can also export the resulting chain state as the genesis alloc map that forge's `vm.loadAllocs` reads, which is how spec `deployments-in-solidity` hands a deployment to `forge test`.

## User Stories

1. As a Foundry user, I want `rocketh` to run my deploy scripts in-process with no node on a port, so that a test run needs nothing started and nothing left behind.
2. As a rocketh user writing vitest tests for my deploy scripts, I want the same in-process chain, so that I do not depend on Hardhat for it.
3. As a user, I want the accounts my config names to be funded and signable on it, so that scripts run unchanged.
4. As a user, I want impersonation and balance setting on it, so that a Safe-owned step can be rehearsed in-process as on a fork (CONTEXT.md, "signability").
5. As a user, I want it current with mainnet's hardfork, so that contracts behave as they will on mainnet.
6. As a user of spec `deployments-in-solidity`, I want the resulting state exportable, so that forge can load the deployment without replaying it.
7. As a Hardhat user, I want nothing to change: hardhat-deploy keeps giving rocketh EDR.
8. As a maintainer, I want the chain's dependency weight known and accepted before it lands (AGENTS.md, no heavy dependency without approval).

> The technical detail moved to the tasks (`spec: in-process-chain`) and the decisions to `docs/adr/0031-a-memory-run-has-a-chain-in-the-same-process.md` when this was tasked on 2026-12-23.

## Out of Scope

- Replacing EDR under hardhat-deploy.
- The Solidity hand-off itself: spec `deployments-in-solidity`. Its fixture stays on anvil here.

## Further Notes

The playground already runs rocketh on webevm (`packages/rocketh-playground`), which is prior art for at least the browser side.
