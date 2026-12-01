---
title: 'rocketh-export follows a dev chain: the dev metadata with the recorded id, an RPC URL per id, `--verify` reaches the dev node'
slug: the-export-follows-a-dev-chain
spec: dev-chain-with-a-fresh-chain-id
blockedBy: [a-provider-less-dev-run-asks-its-node]
covers: [5]
---

## What to build

`@rocketh/export` looks up chain info by the RECORDED chain id (`getChainConfigFromUserConfig(config, idToFetch, ...)`), so a dev folder recorded with a fresh id exports `unknown` / `UNKNOWN` (which the app hands to the wallet's "add network"), and `--verify` finds no endpoint for that id.

**Chain info and the `--verify` endpoint, through the run's rule**, by environment name, with the recorded id standing in for the node's id: a declared dev id and a recorded id in the node set (and not an in-range id the user described in `chains`) give the dev bucket's info (as for the run: `chains[31337]` for an in-range id, else the declared id's) with `id` set to the recorded id; the `--verify` endpoint comes from the shared connection function of `a-provider-less-dev-run-asks-its-node`. Any other folder exports exactly as today.

**An RPC URL per id** (a requirement from the human's wallet measurement: MetaMask refuses to add a network whose RPC URL another network already uses): when the exported id is inside the convention range, every URL in the exported `rpcUrls.default.http` gets the query parameter `chainId=<id>` (decimal), set through the `URL` API so the host, the path and any other query parameter are kept, e.g. `http://127.0.0.1:8545/?chainId=313370000000001`. The query, not a path, because a proxy in front of a dev node may route only fixed paths while a hardhat node answers on any path. An export for 31337, 1337 or any other id keeps its URLs exactly as today, and an empty list stays empty. The `--verify` endpoint is unaffected (it does not come from the exported URL).

**Docs**: `documentation/exporting-and-verifying/` states the per-id URL rule and that an app replacing the exported URL with its own should apply the same rule.

## Acceptance criteria

- [ ] Export of a `localhost` folder (declared 31337) recorded with an in-range id: `chain.name` and `nativeCurrency` are `chains[31337]`'s, `chain.id` is the recorded id, no placeholder warning
- [ ] Same folder: `rpcUrls.default.http` entries carry `?chainId=<id>`; a URL with a path (`http://h:1/rpc`) and one with a query (`http://h:1/?a=b`) keep them; an empty list stays empty
- [ ] A folder recorded with its DECLARED id (31337 under `localhost` declaring 31337), or with a non-dev id, exports today's URLs and info unchanged; a `localhost` declaring 31337 with records for 1337 is a dev export (`chains[31337]`'s info, `id` 1337, URLs unchanged since 1337 is not in the range)
- [ ] An in-range recorded id that the config describes in `chains`: that entry's info, as today (not a dev export); its URLs still carry the per-id query, since the rule is keyed on the exported id
- [ ] `--verify` on the dev folder reaches the dev endpoint resolved by the shared connection function (tested with a provider-less run against a local HTTP JSON-RPC server on an ephemeral port, closed in teardown, or with an injected endpoint if the existing export tests do so)
- [ ] Tests write their output under a temp directory only
- [ ] Changeset for `@rocketh/export` (minor: behaviour change for in-range ids)
- [ ] `pnpm typecheck`, `pnpm build`, `pnpm format:check` and `pnpm test` pass

## Blocked by

- `a-provider-less-dev-run-asks-its-node` (the shared connection function; and the predicate from `a-dev-run-follows-its-nodes-chain-id`).

## Prompt

> Goal: an app built from a dev chain with a fresh id gets a sensible network to hand the wallet (the dev chain's name and currency, the real id, a URL distinct per id that MetaMask will accept as a new network), and `rocketh-export --verify` still works. Spec: `work/specs/tasked/dev-chain-with-a-fresh-chain-id.md` (story 5); the wallet measurement and rationale: `docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`.
>
> FIRST, check this task against current reality: read `run` and `resolveVerificationProvider` in `@rocketh/export`, and confirm the predicate and the shared connection function landed as the previous tasks' Decisions say. If not, route to needs-attention.
>
> `@rocketh/verifier` and `@rocketh/doc` also read the recorded id (to address a public explorer, and to check it exists); neither needs a change, a dev chain is not verified on an explorer. The export has no node to ask: the recorded id stands in for the node's id in the predicate. Keep the export runnable with no network when `--verify` is off.
>
> RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT. Emphasis with underscores. Do not write the done record, the commit message or the PR body, and do not edit this task file.

## Decisions

- _The export applies `isDevRun(config, declared, recorded)`_ with the recorded id standing in for the node's, and reads its metadata from `devRunConfigurationChainId` (the same two functions the run uses), so a run and its export can never disagree about which bucket a dev folder belongs to. For a dev export `chain.id` is forced to the recorded id; any other export keeps the bucket's `info` as before.
- _The per-id URL rule is keyed on the exported id alone_ (`isInLocalDevChainIdRange`), not on whether the export is a dev export, as the task states: an in-range id the user describes keeps its own entry's info and still gets the per-id URL. It rewrites `rpcUrls.default.http` only, through the `URL` API (`searchParams.set`, so an existing `chainId` query is replaced, not duplicated); a URL the `URL` API cannot parse is kept as written.
- _`--verify` on a dev export resolves its endpoint with `resolveDevRunEndpoint` only_ (never `chains[<recorded id>]`), and when that names nothing it fails with a message pointing at `overrides.rpcUrl` or the declared chain's `rpcUrl`. This applies to every dev export, a 31337 folder included, so `overrides.rpcUrl` now comes first there (it used to be ignored by `--verify`), which matches what the run connects to.
- _A JavaScript config whose in-range `info` has no `rpcUrls.default`_ exports as before instead of throwing in the URL rewrite.
- _The tests live in a new file_, `packages/rocketh-export/test/dev-chain-export.test.ts`, writing under a temp folder, with a local JSON-RPC server on an ephemeral port for `--verify`.
