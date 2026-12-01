---
title: 'The exported dev chain is named after the project'
slug: dev-chain-named-after-the-project
taskedAfter: [dev-chain-with-a-fresh-chain-id]
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) and the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked.)

An ADDITION to the decided spec `dev-chain-with-a-fresh-chain-id.md` (this folder), which stays as it is except for the one point below. Decided by the maintainer on 2026-12-01, after measuring wallets against per-project dev chains: "the export names a dev chain after the project (e.g. `<package name> (dev)`), so wallet networks are recognisable".

Companion spec: jolly-roger, branch `work`, `work/specs/proposed/local-dev-environment.md` (an optional per-checkout local dev environment whose persistent mode gives each checkout its own in-range chain id, stored with the chain's state). That spec needs the decided fresh-id spec in full, plus this addition.

## Problem Statement

Under the decided fresh-id spec, an in-range dev chain id exports the declared bucket's name (`chains[31337]`'s, the same for every project, e.g. `Hardhat` / `localhost`), and its decision 4 says rocketh invents no name. That was fine while a fresh id was a per-run thing. With one in-range id per project (and per checkout), a developer's wallet holds one dev network per project, all with the same name. MetaMask (13.50, measured) draws each network's avatar from the FIRST LETTER of its name, and ignores EIP-3085 `iconUrls` entirely (never fetched), so every dev network looks the same in its network list and in its Send network picker. Measured the other way round: networks added as `jolly-roger (dev)` and `mandalas (dev)` showed as "J" and "M", and were told apart at a glance.

## Solution

When `@rocketh/export` exports a dev run whose chain id is inside the convention range, it names the chain after the project: `<project name> (dev)`. The project name comes from an export option when given, else from the workspace root's `package.json` `name`, else from the current package's `name`. Exports for 31337, 1337 and every other id keep today's name.

## User Stories

1. As a developer with several projects on in-range dev chains, I want each project's network in my wallet to carry the project's name, so that I can tell them apart in the network list and the Send network picker.
2. As a developer in a monorepo whose contracts package is named `<project>-contracts`, I want the name to come from the workspace root, so that the wallet shows `<project> (dev)` and not the package's internal name.
3. As a developer of a project forked from a template, I want the name derived at export time rather than written in the template's config, so that my fork does not inherit the template's name.
4. As a developer with an unusual layout, I want to set the name myself, so that the default never stands in my way.
5. As a developer who keeps 31337, I want nothing to change, so that the networks my wallet already has keep matching (an existing chain id with a new name would make a wallet offer an "update network" prompt).
6. As an app author who already appends something to the name (e.g. the id's creation time), I want the exported name to be stable and predictable, so that my step composes with it.

## Implementation Decisions

> Trimmed at tasking-time.

- **Where**: `@rocketh/export` only, at the point where the decided fresh-id spec builds the dev bucket's info with the recorded in-range id. No `@rocketh/core` type change and no config field: the name is a presentation choice of the export, so it is an export option (CLI flag, e.g. `--dev-chain-name <name>`, and the matching programmatic option).
- **When**: only for an exported dev folder whose recorded id is inside the convention range (`isLocalDevChainId` minus 31337 and 1337). 31337 and 1337 keep the bucket's name, matching the per-id RPC URL rule of the decided spec, which also leaves them unchanged.
- **The name**: `<project name> (dev)`, where the project name is, in order: the export option; the `name` of the workspace root's `package.json` (the nearest ancestor directory holding `pnpm-workspace.yaml`, or a `package.json` with `workspaces`); the `name` of the nearest `package.json`; and if none is found, the bucket's name unchanged (today's behaviour). A scoped name keeps its scope (`@scope/app (dev)`). The currency and the rest of the chain info are unchanged.
- **Decision 4 of the decided spec** ("rocketh keeps the declared bucket's name unchanged and invents none") is amended for in-range ids only, by this spec. An app that appends to the name (the jolly-roger companion appends the id's creation time) composes with it.
- **Out of the browser**: `@rocketh/web` exports nothing, so the file lookup stays in `@rocketh/export` (Node).

## Testing Decisions

> Trimmed at tasking-time.

Export tests, through the existing export test setup: an in-range recorded id in a workspace whose root package is `proj` and whose contracts package is `proj-contracts` exports `proj (dev)`; with no workspace marker, the nearest package's name; with the option, the option; with no `package.json` at all, the bucket's name; a 31337 and a 1337 export keep the bucket's name; a scoped root name keeps its scope.

## Out of Scope

- Icons: `iconUrls` is not read by MetaMask 13.50 (measured); Rabby is unknown. Not exported.
- Choosing or storing the per-checkout id: the jolly-roger companion's tool does that, with the decided `freshLocalDevChainId(nowMs)` range.
- A per-checkout suffix in the name (two checkouts of one project): the app side appends the id's time (jolly-roger companion), which already tells them apart.

## Further Notes

Measured during a QA pass over the template tree (2026-11-30): MetaMask 13.50.0 through dappwright, `wallet_addEthereumChain` for two in-range ids named after two projects, `iconUrls` pointing at a served PNG that received no request. The same pass found that two checkouts sharing ONE id are merged by MetaMask into one network ("Update <name>"), which the companion avoids with a per-user registry of ids.
