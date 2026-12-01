---
title: 'A dev run follows its node''s chain id: the dev configuration, no warning, whatever the runtime'
slug: a-dev-run-follows-its-nodes-chain-id
spec: dev-chain-with-a-fresh-chain-id
blockedBy: [local-dev-chain-ids-and-the-dev-chain-id-helper]
covers: [1, 2, 11, 14, 15]
---

## What to build

The dev-run predicate and the two places a run reacts to it: the chain id adoption and the configuration bucket.

**The predicate** (one exported function in `rocketh`, since `@rocketh/export` will reuse it): a run is a DEV RUN when the environment DECLARES an id in the declared set `{31337, 1337}` AND the node REPORTS an id in the node set (`isLocalDevChainId`: 31337, 1337 or the convention range), EXCEPT an in-range node id that has its own `chains[N]` entry: that id is a real network (viem describes no chain in the range, so such an entry can only be the user's). Nothing else is a dev run: not a declared dev id with a node reporting any other id (`anvil --fork-url` as `localhost` reporting 1, a private devnet, an undescribed L2), not an environment declaring nothing, not one declaring an in-range id. No environment flag.

**The adoption** (`getChainIdForEnvironment`): a dev run adopts the node's id WITHOUT the console warning it prints today for a declared dev id that disagrees with the node. Every other combination is unchanged: the `anvil --fork-url` shape keeps its warning, a non-dev declared id still refuses.

**The bucket** (`resolveExecutionParams`): a dev run ALWAYS uses the dev configuration, with `info.id` set to the node's id (the move the executor already makes for an `info.id` that contradicts its key): `chains[31337]` when the node's id is in the range (whatever the declared dev id), else the declared id's bucket (31337 or 1337). This holds whatever the runtime and whether or not a dev node id (31337, 1337) has an entry of its own (an in-range id with a user-written entry is the predicate's exception, not a dev run), so `@rocketh/node` (which fills `chains` with every viem chain), `@rocketh/web`, a programmatic `resolveConfig` and `createTestEnvironment` all behave the same. The bucket supplies tags, `autoMine`, properties, info (name, currency) and the `deleteDeploymentsIfDifferentGenesisHash` default; the connection still comes from where it comes from today (the provider-less path is `a-provider-less-dev-run-asks-its-node`). A run that is not a dev run keeps today's behaviour exactly: the node's own bucket, the placeholder warning when undescribed.

**The test harness**: `createTestEnvironment` today always injects `chains[<node chainId>]` with an `info`, so "a node id with no entry" cannot occur in a test. Add an option that separates the node's reported id from the chains the config describes (for example, inject the default entry under the DECLARED id instead of the node's), without changing what existing callers get.

**Docs**: the environments page states the dev-run rule and the bucket rule in a few sentences, including that `chain: 31337` on `localhost` is all the opt-in there is.

## Acceptance criteria

- [ ] The predicate is exported from `rocketh` and unit-tested over the rows of ADR 0020's truth table: declared dev id with node = same id, the other dev id, an undescribed in-range id (dev run); an in-range id with a user-written `chains[N]`, any other id (not a dev run); nothing declared, a declared non-dev id, a declared in-range id (not a dev run)
- [ ] `localhost` declaring 31337 against a node reporting an in-range id (e.g. `0x11d0223888401`, 313370000000001) with no `chains[<node id>]`: no warning, `env.network.chain.id` is the node's, the name and currency are `chains[31337]`'s, and `chains[31337]`'s tags and `autoMine` apply. Same for an environment declaring 1337: `chains[31337]` applies to an in-range id
- [ ] A declared dev id and a node reporting the OTHER dev id: the declared bucket, `info.id` = the node's, no warning
- [ ] `localhost` declaring 31337 against a node reporting an in-range id that the config describes in `chains`: that entry is used and today's warning is printed
- [ ] The `anvil --fork-url` shape (declared 31337, node reports 1): unchanged, warning kept, `chains[1]`'s bucket as today
- [ ] A declared non-dev id against a different node id: still refused (today's error)
- [ ] The same dev-run results hold in a runtime that does NOT prefill `chains` (the new harness option) and in one that does (a config whose `chains` carries viem-like entries for 31337 and 1337): story 15
- [ ] The harness option is documented in its JSDoc; existing `createTestEnvironment` callers are unaffected (the full suite passes unchanged)
- [ ] Changesets for `rocketh` (minor: the predicate, the behaviour) and `@rocketh/test-utils` (the option)
- [ ] `pnpm typecheck`, `pnpm build`, `pnpm format:check` and `pnpm test` pass

## Blocked by

- `local-dev-chain-ids-and-the-dev-chain-id-helper` (the id sets and `isLocalDevChainId`).

## Prompt

> Goal: a dev node that reports a chain id nobody configured (31337 followed by a timestamp, chosen so a browser wallet sees a new chain after a restart) must cost the user nothing on the rocketh side: no warning, same `chains[31337]` settings, the node's id in every transaction. Spec: `work/specs/tasked/dev-chain-with-a-fresh-chain-id.md` (user stories); rationale and the truth table: `docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`.
>
> FIRST, check this task against current reality: read `getChainIdForEnvironment` and `resolveExecutionParams` in the `rocketh` executor and `getChainConfigFromUserConfig` / `getChainSemanticsFromUserConfig` in its chain config module, and confirm (a) a declared dev id disagreeing with the node warns and adopts the node's id, (b) the bucket is keyed by the node's id (`connectedChainId`/`simulatedChainId`), (c) the harness in `@rocketh/test-utils` injects `chains[<node chainId>]`. Confirm the previous task landed `isLocalDevChainId` as this task assumes. If not, route to needs-attention.
>
> Keep ADR 0014's split intact: on a FORK nothing here changes (a fork run is never a dev run in this sense; the predicate should not be consulted there, or should be explicitly false). The transaction id comes from the node; everything else comes from configuration. Do not touch the record loading (the reset is `a-dev-reset-moves-the-old-records-aside`) nor the provider-less path (`a-provider-less-dev-run-asks-its-node`).
>
> Test with `createTestEnvironment` (integration tests as documentation, AGENTS.md), using the new option for the "no entry" rows. A test that asserts "no warning" must spy on `console.warn` and restore it.
>
> RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT (the predicate's name and signature, where it lives, the harness option's name). Emphasis with underscores. Do not write the done record, the commit message or the PR body, and do not edit this task file.

## Decisions

- _The predicate is `isDevRun(config, declaredChainId, nodeChainId)`_, in a new `rocketh` module `environment/dev-run.ts`, exported from the root with its companion `devRunConfigurationChainId(declaredChainId, nodeChainId)` (31337 for an in-range node id, else the declared id). It takes only `config.chains` (a `Pick`), so `@rocketh/export` can call it with the recorded id standing in for the node's. Alternative considered: one function returning the bucket id or `undefined`; rejected because the reset task needs the yes/no question on its own.
- _The `chains` exception applies to in-range ids only._ A 31337 or 1337 entry (which `@rocketh/node` prefills from viem) never makes a run "not dev", so the runtime cannot change the answer.
- _Forks never consult the predicate_: `getChainIdForEnvironment` and `resolveExecutionParams` gate it with `!fork`, leaving ADR 0014's split untouched.
- _The dev bucket feeds both halves of the lookup_: `connectedChainId` (connection, `info`, properties, the reset default) and `simulatedChainId` (tags, `autoMine` and the other semantics). With a provider, the connection is still the provider. Without one, the node is not asked yet, so the run's id is the declared one and the bucket is the declared one, as before. For `a-provider-less-dev-run-asks-its-node`: once the node IS asked, a run declaring 1337 against an in-range node would read `chains[31337]`'s endpoint, so that task must connect to the endpoint it asked (passed like a fork's, through `rpcUrlInsteadOfConfigured`), never to the dev bucket's.
- _The harness option is `describedChainId`_: the id under which `createTestEnvironment` injects its default `chains` entry, defaulting to `chainId` (the node's), so every existing caller is unchanged. The name describes what the config DESCRIBES, against `chainId`, what the node REPORTS.
- _The reset default follows the dev bucket_: a dev run against an in-range id gets `deleteDeploymentsIfDifferentGenesisHash` on (as for 31337), stated in the docs and the changeset and asserted.
- _Tests_: the predicate and the run-level rows live in `packages/rocketh/test/dev-run.test.ts` through `loadEnvironmentFromStore` (this package cannot import the test harness, an nx cycle, like the fork tests beside it); the harness option is shown in `packages/rocketh-test-utils/test/dev-run.integration.test.ts`.
