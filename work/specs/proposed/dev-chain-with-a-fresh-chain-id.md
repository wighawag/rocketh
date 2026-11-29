---
title: 'A local dev chain whose chain id changes on a fresh start'
slug: dev-chain-with-a-fresh-chain-id
humanOnly: true
needsAnswers: true
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) and the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked.)

Companion spec: jolly-roger, branch `work`, `work/specs/proposed/dev-chain-fresh-chain-id.md` (the dev-stack option, the app, the burner, the e2e and the wallet side). This spec is rocketh's part only: what rocketh and hardhat-deploy need so that a local dev node may report a chain id nobody configured, and nothing breaks or nags.

<!-- open-questions -->

## Open questions

Each has a recommendation; the human decides.

1. **How rocketh knows an environment is a dev chain.** (a) Implicitly: an environment that declares a local development id (`1337` / `31337`, the set `LOCAL_DEVELOPMENT_CHAIN_IDS` in `packages/rocketh/src/executor/index.ts` already uses to warn instead of refusing) is a dev environment, whatever id its node reports. (b) An explicit environment flag (name to pick, e.g. `devChain: true`). **Recommendation: (a) as the default, plus the explicit flag to opt in an environment that declares another id and to opt out.** Every template already declares `localhost: {chain: 31337}`, so (a) needs no config change anywhere.
2. **Which `chains[...]` bucket a dev environment uses when its node reports an id nobody described.** Today the bucket is keyed by the node's id, so a fresh id gets no `chains` entry: placeholder info (`unknown` / `UNKNOWN`, with a console warning), no tags, no `deleteDeploymentsIfDifferentGenesisHash` default, none of the user's `chains[31337]` settings. **Recommendation: the DECLARED id's bucket, with `info.id` replaced by the node's id, and only when the node's id has no `chains` entry of its own.** A node reporting a described chain (`anvil --fork-url` used as `localhost` reports 1) keeps today's behaviour and today's warning. This mirrors ADR 0014's split (the transaction id from the node, everything else from configuration).
3. **Record reset on a chain id change.** Today a recorded `.chain` with another chainId always throws (`loadDeploymentsFromStore`, `packages/rocketh/src/environment/index.ts`), before the genesis check that would have reset it. **Recommendation: when `deleteDeploymentsIfDifferentGenesisHash` is on (dev environments get it on by default), a chainId change resets the folder exactly as a genesis change does, with a console notice (ADR 0009) naming both ids; otherwise it still throws.** The flag's name stays (it already means "this folder may be wiped when the chain behind it changed"); its doc comment widens.
4. **Display name for an unknown dev id.** **Recommendation: rocketh keeps the declared bucket's name unchanged and invents none;** the app side decides whether to show the id (companion spec).
5. **Does rocketh ship the id generator?** **Recommendation: yes, a small helper in `hardhat-deploy/helpers` (next to `addNetworksFromEnv`), e.g. `localDevChainId()`: reads `DEV_CHAIN_ID` (unset or empty: 31337; a number: that number; `fresh`: a new id in the reserved range of question 6), so a `hardhat.config.ts` writes `chainId: localDevChainId()` on its `local` network.** It validates the id (integer, `> 0`, at most MetaMask's `MAX_SAFE_CHAIN_ID`) and refuses otherwise.
6. **The reserved range and scheme** (the jolly-roger spec asks the user-facing side of this). **Recommendation: `31337` followed by 10 digits of seconds since 2026-01-01 UTC, i.e. 313370000000000 to 313379999999999:** monotonic, stateless, never reused, readable as "31337 + when", under MetaMask's bound 4503599627370476 (`MAX_SAFE_CHAIN_ID`, MetaMask/core `controller-utils/src/constants.ts`, the EIP-2294 bound) and empty in chainlist's registry (2909 chains on 2026-11-29, none in that range). A unit test re-checks the bound; the registry check is a note, not a test (no network in tests).
7. **hardhat-deploy's known-list `localhost` pins `chainId: 31337`.** `addNetworksFromKnownList` (`packages/hardhat-deploy/src/helpers.ts`) gives every known chain its `chainId`, and `localhost` is one (`allChains['localhost']` aliases viem's hardhat chain in `packages/rocketh-node/src/environment/chains.ts`). Hardhat 3 validates an http network's configured `chainId` against the node on the first request (`ChainIdValidatorHandler`, hardhat 3.21.0, `INVALID_GLOBAL_CHAIN_ID`), so a fresh id fails there. jolly-roger escapes it only because `addNetworksFromEnv` defines `localhost` first from `ETH_NODE_URI_localhost`, with no `chainId`. **Recommendation: the known-list `localhost` stops pinning a chain id.**

<!-- /open-questions -->

## Problem Statement

A browser wallet (MetaMask, Rabby) caches nonces and activity per chain id and does not notice that a local dev chain was reset to a new genesis. After a restart it signs with stale nonces and transactions never mine (jolly-roger already detects this after the fact: `web/src/lib/core/connection/nonce-cache.ts`). One remedy is a dev node that reports a NEW chain id on a fresh start, so the wallet sees a new chain. rocketh is not ready for that: a dev environment declares `chain: 31337`, and a node reporting another id makes rocketh warn (`getChainIdForEnvironment`), fall back to placeholder chain info, lose the `chains[31337]` settings and the dev reset default (`KNOWN_DEV_CHAIN_IDS` in `packages/rocketh/src/environment/chains.ts`), throw on the records of the previous run, export `unknown` / `UNKNOWN` chain info to the app (which hands it to the wallet's "add network"), and, on the `rocketh` CLI with no provider, sign for the declared 31337 because that path never asks the node.

## Solution

A dev environment (question 1) follows its node's chain id silently: the node's id goes into every transaction and record, the declared id's configuration applies when the node's id is undescribed, the deployment folder resets when the id or the genesis changes, and the export carries the dev chain's real metadata with the node's id. hardhat-deploy gains a helper that picks the dev node's id from one environment variable, and its known-list `localhost` stops pinning 31337. Nothing changes for an environment that is not a dev chain, nor for a dev node that keeps 31337.

## User Stories

1. As a dapp developer whose dev node starts with a fresh chain id, I want `deploy` against `localhost` to just work, with no warning, so that the option costs me nothing on the rocketh side.
2. As that developer, I want my `chains[31337]` settings (tags, `autoMine`, properties, info) to keep applying, so that a fresh id is not a different configuration.
3. As that developer, I want the previous run's records reset with a one-line notice when the id changed, as they already are when the genesis changed, so that I never delete `deployments/localhost` by hand.
4. As that developer, I want `rocketh-export` to emit the dev chain's name and currency with the new id, so that the wallet's "add network" shows a sensible network.
5. As a user of the `rocketh` CLI with no provider, I want a dev environment to ask its node for the id, so that transactions are signed for the chain the node is.
6. As a hardhat-deploy user, I want one helper and one env var (`DEV_CHAIN_ID`) to pick the dev node's id, so that every template does it the same way.
7. As a hardhat-deploy user without `ETH_NODE_URI_localhost`, I want the default `localhost` network not to refuse a node whose id is not 31337.
8. As a user of a real network, I want nothing to change: a chain id mismatch there still refuses, and records are never wiped.
9. As a user running `anvil --fork-url` as `localhost`, I want today's behaviour and warning kept.

## Implementation Decisions

Subject to the open questions.

- **Dev environment predicate**, one function in `rocketh` (exported for `@rocketh/export`): declared id in the local development set, unless the environment's flag says otherwise.
- **Chain id adoption** (`getChainIdForEnvironment`): for a dev environment the node's id is adopted without the warning when it has no `chains` entry; with no provider, a dev environment ASKS the node at its declared bucket's endpoint (not circular: the endpoint is known from the declared id), like the fork path already does.
- **Bucket** (`resolveExecutionParams`, `getChainConfigFromUserConfig` callers): the declared id's bucket, `info.id` set to the node's id (the same move it already makes for a contradicting `info.id`).
- **Reset** (`loadDeploymentsFromStore`): a chainId mismatch resets when `deleteDeploymentsIfDifferentGenesisHash` is on, with a notice; throws otherwise (message unchanged plus the hint). `KNOWN_DEV_CHAIN_IDS` and `LOCAL_DEVELOPMENT_CHAIN_IDS` become one set.
- **Export** (`packages/rocketh-export/src/index.ts`): looks up chain info through the same rule, by environment name, so an unknown recorded id of a dev environment gets the declared bucket's info with the recorded id. `--verify` unchanged (it compares the node with the record).
- **hardhat-deploy**: `localDevChainId()` in `hardhat-deploy/helpers`; known-list `localhost` without `chainId`.
- **Docs**: the environments page states the dev-environment rule and the helper.
- Core types: possibly one optional environment flag in `@rocketh/core` types (AGENTS.md: ask first). No new dependency.

## Testing Decisions

Integration tests as documentation, with `createTestEnvironment` (a mock provider reporting e.g. `0x11d0223888401`, i.e. 313370000000001):

- `localhost` declaring 31337 against a node reporting a fresh id: no warning, `env.network.chain.id` is the node's, `chains[31337]` tags and `autoMine` apply.
- Records recorded for 31337 are reset with a notice; the same records under a non-dev environment still throw.
- The CLI path with no provider asks the node (rocketh-node executor test).
- Export of such a folder: the declared bucket's name and currency, the recorded id.
- `anvil --fork-url` shape (node reports 1, declared 31337): unchanged, warning kept.
- `localDevChainId()`: unset, number, `fresh` (in range, monotonic), over the bound refused; known-list `localhost` has no `chainId`.

## Out of Scope

- The dev stack, the app, the burner wallet, the e2e and the wallet prompts: the jolly-roger companion spec.
- Making a node persist state across restarts (an alternative weighed there).
- Anything for real networks.

## Further Notes

Raised by the human during the template-tree QA baseline (finding F32). The receiving side already keys its own storage by chain id and genesis hash (jolly-roger `AccountData`, `in-flight-store`), so only the wallet's cache is the gap this addresses.
