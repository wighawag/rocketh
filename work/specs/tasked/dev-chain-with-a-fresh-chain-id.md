---
title: 'A local dev chain whose chain id changes on a fresh start'
slug: dev-chain-with-a-fresh-chain-id
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) and the code; remaining work: the tasks in `work/tasks/`. Tasked 2026-12-01: the implementation and testing detail moved into five tasks (`local-dev-chain-ids-and-the-dev-chain-id-helper`, `a-dev-run-follows-its-nodes-chain-id`, `a-dev-reset-moves-the-old-records-aside`, `a-provider-less-dev-run-asks-its-node`, `the-export-follows-a-dev-chain`), and the durable rationale (the decisions of 2026-11-30, the wallet measurement and the truth table) into `docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`.

Companion spec: jolly-roger, branch `work`, `work/specs/proposed/dev-chain-fresh-chain-id.md` (the dev-stack option, the app, the burner, the e2e and the wallet side). This spec is rocketh's part only.

## Problem Statement

A browser wallet (MetaMask, Rabby) caches nonces and activity per chain id and does not notice that a local dev chain was reset to a new genesis. After a restart it signs with stale nonces and transactions never mine (jolly-roger already detects this after the fact: `web/src/lib/core/connection/nonce-cache.ts`). One remedy is a dev node that reports a NEW chain id on a fresh start, so the wallet sees a new chain. rocketh is not ready for that: a dev environment declares `chain: 31337`, and a node reporting another id makes rocketh warn (`getChainIdForEnvironment`), fall back to placeholder chain info, lose the `chains[31337]` settings and the dev reset default (`KNOWN_DEV_CHAIN_IDS` in `packages/rocketh/src/environment/chains.ts`), throw on the records of the previous run, export `unknown` / `UNKNOWN` chain info to the app (which hands it to the wallet's "add network"), fail `rocketh-export --verify` for want of an endpoint for the new id, and, on the `rocketh` CLI with no provider, sign for the declared 31337 because that path never asks the node.

## Solution

A dev run (declared 31337 or 1337, node reporting 31337, 1337 or an id in the convention range that the user has not described in `chains`) follows its node's chain id silently: the node's id goes into every transaction and record, the dev configuration applies (`chains[31337]` for an in-range id, else the declared id's), the previous dev records are moved aside with a notice when the id or the genesis changes, and the export carries the dev chain's real metadata with the node's id and an RPC URL that names the id (`?chainId=<id>`), so a wallet can add each fresh id as its own network. Every other combination behaves exactly as today, so records for a long-lived chain are never touched. `rocketh` knows the range and can generate an id; `@rocketh/node` reads it from one environment variable and prints it for non-hardhat nodes; hardhat-deploy re-exports the helper and its known-list `localhost` stops pinning 31337. Nothing changes for a dev node that keeps 31337.

## User Stories

1. As a dapp developer whose dev node starts with a fresh chain id, I want `deploy` against `localhost` to just work, with no warning, so that the option costs me nothing on the rocketh side.
2. As that developer, I want my `chains[31337]` settings (tags, `autoMine`, properties, info) to keep applying, so that a fresh id is not a different configuration.
3. As that developer, I want the previous run's records moved aside with a one-line notice when the id changed, so that I never delete `deployments/localhost` by hand. (Today the genesis reset deletes them with no notice at all; the notice is new for both cases.)
4. As that developer, I want the last set of moved-aside records kept in `deployments/localhost/.previous/`, so that a reset I did not expect can be undone by hand.
5. As that developer, I want `rocketh-export` to emit the dev chain's name and currency with the new id, an RPC URL distinct per id, and `--verify` to find the dev node's endpoint, so that the wallet's "add network" shows a sensible network, accepts it at all (MetaMask refuses a new network on an RPC URL another one already uses), and verification still works.
6. As a user of the `rocketh` CLI with no provider, I want a dev environment to ask its node for the id at the endpoint the run then uses, and to stop with a clear message when that node is not running, so that transactions are signed for the chain the node is.
7. As a foundry/anvil user, I want a printed id in the same range (`anvil --chain-id $(rocketh-dev-chain-id)`), so that I get the feature without hardhat.
8. As a hardhat-deploy user, I want one helper and one env var (`DEV_CHAIN_ID`) to pick the dev node's id, so that every template does it the same way.
9. As a hardhat-deploy user, I want `DEV_CHAIN_ID=1` refused, so that a typo never gives my dev node a real network's id.
10. As a hardhat-deploy user without `ETH_NODE_URI_localhost`, I want the default `localhost` network not to refuse a node whose id is not 31337.
11. As a user who runs a real network whose id happens to fall in the range and describes it in `chains`, I want rocketh to treat it as a real network even when reached through `localhost`, so that the range can never reset its records.
12. As a user who points `localhost` at a long-lived chain (a private devnet, an L2 viem does not list) and later back at hardhat, I want the long-lived chain's records never reset, so that a misdirected run cannot lose real deployments.
13. As a user of a real network, I want nothing to change: a chain id mismatch there still refuses, and records are never moved or wiped.
14. As a user running `anvil --fork-url` as `localhost`, I want today's behaviour and warning kept.
15. As a `@rocketh/web` user, I want the same dev-run behaviour in the browser as in Node, so that a dev chain does not behave differently depending on which chains the runtime happens to describe.

## Out of Scope

- The dev stack, the app, the burner wallet, the e2e and the wallet prompts: the jolly-roger companion spec.
- Making a node persist state across restarts (an alternative weighed there).
- An explicit environment flag (`devChain`, `ephemeral`) or a pattern id (`chain: '31337*'`): weighed and not taken (ADR 0020).
- Anything for real networks.

## Further Notes

Raised by the human during a QA pass over the template tree (finding F32 of that pass, recorded outside this repository: after a dev chain restart, MetaMask and Rabby kept sending the old chain's nonces, and the human asked for an option to start the dev node with a new chain id instead). The receiving side already keys its own storage by chain id and genesis hash (jolly-roger `AccountData`, `in-flight-store`), so only the wallet's cache is the gap this addresses. Reviewed on 2026-11-30 (verdict: rework, 16 findings); this revision applies all of the review's changes, plus one rule the human added while deciding the push: an in-range id with a user-written `chains` entry is a real network. Decided the same day: every recommendation accepted, no environment flag, `DeploymentStore.archive` approved, and an in-range id's bucket refined to `chains[31337]`. The wallet measurement that gated tasking was done by the human the same day (MetaMask end to end, Rabby partly): a fresh id clears the stale nonce once each id has its own RPC URL, which added the export's per-id URL requirement.
