---
title: 'The local dev chain id range, a generator in rocketh, `localDevChainId()` and a bin in @rocketh/node, the helper in hardhat-deploy'
slug: local-dev-chain-ids-and-the-dev-chain-id-helper
spec: dev-chain-with-a-fresh-chain-id
blockedBy: []
covers: [7, 8, 9, 10]
---

## What to build

Everything about PRODUCING and RECOGNISING a dev chain id, and nothing yet about how a run reacts to one (that is `a-dev-run-follows-its-nodes-chain-id`).

- **`rocketh` (root export, browser-safe, reads no `process.env`)**: the convention range constants (`31337` followed by 10 digits of seconds since 2026-01-01T00:00:00Z, i.e. 313370000000000 to 313379999999999), `isLocalDevChainId(id)` answering the NODE set (31337, 1337 or an id inside the range), and a pure `freshLocalDevChainId(nowMs)` that throws for a clock before 2026-01-01 or past the range's end rather than wrapping. The DECLARED set `{31337, 1337}` (today `LOCAL_DEVELOPMENT_CHAIN_IDS` in the executor and `KNOWN_DEV_CHAIN_IDS` in the chain config) may become one shared constant here, but the range NEVER joins it: those sets are looked up by a configured or bucket id, and a real chain that happens to use an in-range id must not get the dev reset default nor a warning instead of a refusal.
- **`@rocketh/node`**: `localDevChainId(options?)` reading `DEV_CHAIN_ID`. Accepted: unset or empty (31337), `31337`, `1337`, an integer inside the range, `fresh` (a new in-range id from the clock). Anything else (`1`, `11155111`, an out-of-range number, garbage) is refused with a message naming the accepted values, unless the caller forces it in code with `localDevChainId({allowAnyId: true})`. A bin `rocketh-dev-chain-id` prints the id (so a foundry user writes `anvil --chain-id $(rocketh-dev-chain-id)`), with a matching flag to force any id.
- **hardhat-deploy**: `hardhat-deploy/helpers` re-exports `localDevChainId()` only (so a `hardhat.config.ts` writes `chainId: localDevChainId()` on its in-process network), and `addNetworksFromKnownList` stops giving the known-list `localhost` a `chainId` (Hardhat 3 checks an http network's configured `chainId` against the node, so a pinned 31337 refuses a fresh id). Every other known chain keeps its `chainId`.
- **Docs**: the environments page (`documentation/environments/`) gains a short section on the dev chain id: the range, `DEV_CHAIN_ID` and its accepted values, the helper, the bin, and that `fresh` is evaluated on every load of the config that calls it, so only the process that starts the node may rely on the value (another process reading the node over HTTP gets the node's id, which is harmless).

## Acceptance criteria

- [ ] `isLocalDevChainId`: true for 31337, 1337, 313370000000000, 313379999999999; false for 1, 11155111, 313369999999999, 313380000000000; the range's top is under MetaMask's `MAX_SAFE_CHAIN_ID` (4503599627370476), asserted
- [ ] `freshLocalDevChainId(nowMs)`: deterministic for a given clock, `31337` followed by the zero-padded seconds since 2026-01-01 UTC; throws for a clock before 2026-01-01 and for one past the range's end
- [ ] Neither function reads `process.env`, and both are exported from the `rocketh` root
- [ ] `localDevChainId()`: unset and empty give 31337; `31337`, `1337` and an in-range integer are returned as numbers; `fresh` gives an in-range id; `1`, `11155111`, an out-of-range integer and a non-number are refused with a message naming the accepted values; `{allowAnyId: true}` accepts `1`. Tests set and restore `process.env.DEV_CHAIN_ID` in the test process (the variable is read in-process)
- [ ] The `rocketh-dev-chain-id` bin is declared in `@rocketh/node`'s `package.json`, prints the id alone on stdout, exits non-zero with the refusal message on a refused value, and has a force flag; tested by spawning it with a controlled environment
- [ ] `hardhat-deploy/helpers` exports `localDevChainId`; `addNetworksFromKnownList()` returns a `localhost` with no `chainId` while another known chain (e.g. `sepolia`) keeps its own; tested
- [ ] The environments documentation page describes the above; `pnpm docs:build` is not required (the site lives in another repo), but the page's links are relative and valid
- [ ] Changesets for `rocketh` (minor: new exports), `@rocketh/node` (minor: helper and bin) and `hardhat-deploy` (minor: helper re-export; the known-list `localhost` change named as a behaviour change)
- [ ] `pnpm typecheck`, `pnpm build`, `pnpm format:check` and `pnpm test` pass

## Blocked by

- None, can start immediately.

## Prompt

> Goal: give every runtime the same notion of "a local dev chain id", and give users one variable (`DEV_CHAIN_ID`) and one helper to pick it, so a dev node may start with a fresh chain id that a browser wallet sees as a new chain (its stale nonce cache is the problem being solved; see the spec `work/specs/tasked/dev-chain-with-a-fresh-chain-id.md` and ADR `docs/adr/0020-a-dev-run-follows-its-nodes-chain-id.md`).
>
> FIRST, check this task against current reality: confirm where the two `{31337, 1337}` sets live today (`LOCAL_DEVELOPMENT_CHAIN_IDS` in the executor, `KNOWN_DEV_CHAIN_IDS` in the chain config), that `rocketh`'s root already exports plain functions, how `@rocketh/node` declares its existing `rocketh` bin, and that `addNetworksFromKnownList` in hardhat-deploy still sets `chainId: chain.id` from `chainByCanonicalName` (whose `localhost` is a copy of viem's hardhat chain in `@rocketh/node`'s chain list). Also VERIFY, and cite in your report, the premise for dropping `localhost`'s `chainId`: that Hardhat 3 checks an http network's configured `chainId` against the node (`ChainIdValidatorHandler`, `INVALID_GLOBAL_CHAIN_ID` in the installed hardhat; search its `src` or `.d.ts` with a bounded window, never a bundled file). The spec recorded it as not re-verified. If Hardhat does not check, the change is still harmless; say so in Decisions. If any of this landed differently, route the task to needs-attention.
>
> Constraints: `rocketh` also runs in the browser through `@rocketh/web`, so nothing in `rocketh` may read `process.env`; the env-reading helper belongs in `@rocketh/node`. The curried-only export rule in AGENTS.md is for EXTENSION packages and does not apply to `rocketh`'s or `@rocketh/node`'s roots. No new dependency. The range is a convention, not a reservation; say so in the JSDoc.
>
> Do not change how a run reacts to a node's chain id here: that is the next task. This one only produces and recognises ids, and stops hardhat-deploy's default `localhost` from refusing one.
>
> RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT (for example the exact force-flag name, and whether the two declared sets became one constant). Write emphasis there with underscores, not asterisks. Do not write the done record, the commit message or the PR body, and do not edit this task file.

## Decisions

- _The two declared sets became one constant_, `DECLARED_LOCAL_DEV_CHAIN_IDS` in `rocketh`'s new `environment/dev-chain-id.ts`, exported from the root and used by both the executor's lenient chain-id check and the chain config's `deleteDeploymentsIfDifferentGenesisHash` default. The range is a separate predicate (`isInLocalDevChainIdRange`) and never joins it. Alternative considered: keep two private sets; rejected because a third reader (the export, the dev-run predicate) is coming and the sets must stay identical.
- _`isLocalDevChainId` takes a `number`, not a `bigint`_, and is false for a non-integer, `NaN` or a negative id. The whole range is under `Number.MAX_SAFE_INTEGER`, and every chain id rocketh handles is already a `number`.
- _The force flag is `allowAnyId` in code and `--allow-any-id` on the bin._ With it, any POSITIVE SAFE integer is accepted; a non-number, `0` or a negative value is still refused as "not a chain id".
- _A refused value throws `LocalDevChainIdError`_ (exported from `@rocketh/node`, with the offending value), so a caller can tell it from other errors. `@rocketh/node` is not an extension package, so a class on its root is allowed.
- _The bin loads no `.env` file_, unlike the `rocketh` bin: it prints the id the caller's environment holds, which is what a shell substitution (`anvil --chain-id $(rocketh-dev-chain-id)`) expects, and it prints nothing on stdout on a refused value (exit 1, the reason on stderr) so the substitution fails loudly. Wrap it with `ldenv` to read `.env` files. It parses its two flags by hand (no commander) since it has one option.
- _The Hardhat premise was verified_: hardhat 3.12.0 adds a `ChainIdValidatorHandler` to every `http` network whose `chainId` is defined (`network-manager/request-handlers/handlers-array.js`), so the known-list `localhost` stops setting `chainId` (the key is omitted, not set to `undefined`).
- _The docs example puts `chainId: localDevChainId()` on Hardhat's built-in `node` network_, the one `hardhat node` runs without `--network` (hardhat 3.12.0, `builtin-plugins/node/task-action.js`); `default` is a separate network used by in-process tests.
- _A clock JavaScript cannot represent as a date_ is reported as its raw milliseconds in `freshLocalDevChainId`'s error, rather than letting `toISOString` throw a `RangeError` first.
- _The bin test compiles the bin from source into a temp folder inside the package_ (the `@rocketh/export` CLI test's pattern), so it never runs a stale `dist`.
