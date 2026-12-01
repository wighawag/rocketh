---
title: 'A provider-less dev run asks its node which chain it is, through the one connection it then uses'
slug: a-provider-less-dev-run-asks-its-node
spec: dev-chain-with-a-fresh-chain-id
blockedBy: [a-dev-reset-moves-the-old-records-aside]
covers: [6]
---

## What to build

The `rocketh` CLI (`@rocketh/node`) passes no provider. Off a fork, `getChainIdForEnvironment` then signs for the DECLARED id without asking the node, and its comment says that branch "may not be widened", because off a fork the endpoint lives in `chains[<id>]` and asking would be circular. That is not circular when the declared id is a dev id: the endpoint is then known from the declared bucket. So a dev node with a fresh id is signed for as 31337 today, and every transaction is rejected.

**One shared connection function**, the non-fork counterpart of `resolveForkRunEndpoint`, resolving the connection from the DECLARED id: a provider in the chain config, else `environments[<name>].overrides.rpcUrl`, else `chains[<declared>].rpcUrl`, else the chain info's default url (present only in `@rocketh/node`, which fills `chains` from viem).

**The discovery**: with no provider and a declared dev id (31337 or 1337), `getChainIdForEnvironment` asks that connection for `eth_chainId`; the answer then goes through the dev-run predicate exactly as a provider's answer would. When the node cannot be reached or answers nonsense, the run THROWS naming the endpoint (as the fork discovery does): falling back to the declared id is what signs for the wrong chain today.

**The connection**: `resolveExecutionParams` connects to the SAME connection for such a run, whatever bucket the answer selects, so a node that answers 1 is never followed by a connection to `chains[1]`'s public endpoint. A provider-less run that declares a non-dev id, or nothing, behaves exactly as today.

**An ADR** records the widening (the comment in `getChainIdForEnvironment` is rewritten to match). ADR 0014 is about forks and stays as it is.

**Docs**: the environments page says a dev environment's CLI run asks its node and stops with a clear message when the node is down.

## Acceptance criteria

- [ ] A provider-less run (the `rocketh` CLI path, or `loadEnvironmentFromStore` with no provider) of `localhost` declaring 31337 against a node reporting an in-range id: the node's id is adopted, the dev bucket applies (as in `a-dev-run-follows-its-nodes-chain-id`), and transactions are sent to the endpoint that was asked
- [ ] The asked endpoint honours `environments.localhost.overrides.rpcUrl` and `chains[31337].rpcUrl`, and the run connects to the same one; tested with a non-default port, so a drift between the two would show
- [ ] A node answering 1 under `localhost` declaring 31337: today's `anvil --fork-url` behaviour (warning), and the run still talks to the endpoint it asked, never to `chains[1]`'s
- [ ] Node down: the run throws a message naming the endpoint it tried
- [ ] A provider-less run of an environment declaring a non-dev id, or nothing: unchanged, tested
- [ ] A run that DOES supply a provider: unchanged, tested
- [ ] The CLI-level test uses a local HTTP JSON-RPC server (Node's `http` module, no new dependency) on an ephemeral port (`listen(0)`), and closes it in the test's teardown
- [ ] An ADR in `docs/adr/` records why the no-provider branch is widened for a declared dev id only, and the code comment matches
- [ ] Changesets for `rocketh` and, if its CLI changes, `@rocketh/node`
- [ ] `pnpm typecheck`, `pnpm build`, `pnpm format:check` and `pnpm test` pass

## Blocked by

- `a-dev-reset-moves-the-old-records-aside` (serialised: both edit the environments docs page, and the run path's tests build on the reset's behaviour).

## Prompt

> Goal: `rocketh -e localhost` against a dev node with a fresh chain id signs for the node's id, by asking that node at the endpoint the run then uses, and stops with a clear message when the node is not running. Spec: `work/specs/tasked/dev-chain-with-a-fresh-chain-id.md` (story 6); rationale (the provider-less row of the truth table, and the paragraph on asking the node): `docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`.
>
> FIRST, check this task against current reality: read `getChainIdForEnvironment`, `askForkNodeForItsChainId`, `resolveForkRunEndpoint` and `resolveExecutionParams` in `rocketh`'s executor, and the task `work/tasks/done/a-provider-less-fork-discovers-its-connected-chain-id.md`, which solved the fork half of this with the same one-endpoint discipline; reuse its shape. Confirm the dev-run predicate from `a-dev-run-follows-its-nodes-chain-id` landed as its Decisions say. If not, route to needs-attention.
>
> The crux is that the endpoint is resolved in ONE place and both callers use it: a run that asks one node and then connects to another signs for the wrong chain, invisibly. Keep the fork path exactly as it is.
>
> RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT (the shared function's name and module, the ADR's number). Emphasis with underscores. Do not write the done record, the commit message or the PR body, and do not edit this task file.

## Decisions

- _The shared function is `resolveDevRunEndpoint(config, environmentName)`_ in `rocketh`'s executor module, beside `resolveForkRunEndpoint`, exported from the root (the export's `--verify` will use it). It returns a url or `undefined`: `undefined` when the environment declares no dev id (31337 or 1337), or when nothing names an endpoint. ChainUserConfig has no provider field, so "a provider in the chain config" from the spec has no case to cover; a caller-supplied provider still wins over everything, as before.
- _Both callers use it_: `getChainIdForEnvironment` asks it (provider-less, non-fork, declared dev id) and `resolveExecutionParams` passes it as the endpoint that replaces the bucket's, for every provider-less non-fork run. For a run that does not declare a dev id it is `undefined`, so the bucket's endpoint is used as before.
- _An unreachable node or a nonsense answer throws naming the endpoint_ (`askDevNodeForItsChainId`), pointing at `overrides.rpcUrl` or the declared chain's `rpcUrl`; same reasoning as the fork discovery.
- _The ADR is `docs/adr/0021-a-provider-less-dev-run-asks-its-node.md`._ The fork discovery's JSDoc now names the dev exception instead of "may not be widened".
- _Test nodes listen on an ephemeral port_ (`listen(0)` on 127.0.0.1), never the conventional 8545, which may be another project's node; the `@rocketh/node` test names its node in `chains[31337].rpcUrl`, since that runtime otherwise falls back to viem's default url (8545). The "node down" case dials port 1.
- _Falsy endpoints fall through_ (`||`, as in `getChainConfigFromUserConfig`), so `chains[31337].rpcUrl: ''` still reaches the `info` url rather than failing. In `@rocketh/node` the url viem knows for 31337 and 1337 lands in `chains[<id>].rpcUrl` (`mergeChainConfig`), so that is the fallback the CLI usually hits.
