---
title: 'The exported dev chain is named after the project'
slug: dev-chain-named-after-the-project
taskedAfter: [dev-chain-with-a-fresh-chain-id]
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) and the code; remaining work: the tasks in `work/tasks/`. Tasked 2026-12-01: the implementation and testing detail moved into one task, `the-export-takes-a-dev-chain-name`. No new ADR: ADR 0020's "rocketh invents no name" stays true, since the caller supplies the name, and the task adds one sentence to ADR 0020 saying so; the decision that rocketh reads no `package.json` is recorded under Out of Scope below.

An ADDITION to the decided spec `dev-chain-with-a-fresh-chain-id.md` (`work/specs/tasked/`), which stays as it is. Decided by the maintainer on 2026-12-01, after measuring wallets against per-project dev chains: "the export names a dev chain after the project (e.g. `<package name> (dev)`), so wallet networks are recognisable". Revised by the maintainer the same day, before tasking: the export takes the name from the caller and reads no `package.json` (see Out of Scope).

Companion spec: jolly-roger, branch `work`, `work/specs/proposed/local-dev-environment.md` (an optional per-checkout local dev environment whose persistent mode gives each checkout its own in-range chain id, stored with the chain's state). That spec needs the decided fresh-id spec in full, plus this addition; its export step supplies the name.

## Problem Statement

Under the decided fresh-id spec, an in-range dev chain id exports the dev bucket's name (`chains[31337]`'s, the same for every project, e.g. `Hardhat` / `localhost`), and ADR 0020 says rocketh invents no name. That was fine while a fresh id was a per-run thing. With one in-range id per project (and per checkout), a developer's wallet holds one dev network per project, all with the same name. MetaMask (13.50, measured) draws each network's avatar from the FIRST LETTER of its name, and ignores EIP-3085 `iconUrls` entirely (never fetched), so every dev network looks the same in its network list and in its Send network picker. Measured the other way round: networks added as `jolly-roger (dev)` and `mandalas (dev)` showed as "J" and "M", and were told apart at a glance.

## Solution

`@rocketh/export` takes an optional dev chain name: the CLI flag `--dev-chain-name <name>` and the matching programmatic option `devChainName`. When the exported folder is a dev folder (the run's rule of ADR 0020, with the recorded id standing in for the node's) recorded with an id inside the convention range, the exported chain's `name` is that name, exactly as given. Every other export ignores it and keeps today's name, so a project can pass it on every export. Without it, nothing changes. An empty name is refused. rocketh still invents no name: the project supplies it (a template typically derives `<project> (dev)` from its own root package name at export time).

## User Stories

1. As a developer with several projects on in-range dev chains, I want each project's network in my wallet to carry the name my project gives it, so that I can tell them apart in the network list and the Send network picker.
2. As a project or template author, I want to pass the name on every export whatever the chain, so that one export script serves 31337, an in-range dev chain and a real network alike, and only the in-range dev chain is renamed.
3. As a developer of a project forked from a template, I want rocketh not to guess the name from my repository's layout, so that the name is whatever my project's own export step passes (a template derives it at export time, so my fork does not inherit the template's name).
4. As a developer, I want to choose the whole name, including whether it says "(dev)", so that the convention never stands in my way.
5. As a developer who keeps 31337, I want nothing to change, so that the networks my wallet already has keep matching (an existing chain id with a new name would make a wallet offer an "update network" prompt).
6. As an app author who appends something to the name (e.g. the id's creation time), I want the exported name to be exactly the one I passed, so that my step composes with it.
7. As a developer whose script passes an empty name by mistake (an unset variable), I want the export to fail and say so, so that the mistake does not silently fall back to the bucket's name.

## Out of Scope

- Reading `package.json`, workspace markers or any repository layout to derive the name (decided by the maintainer on 2026-12-01: a project-layout concern, not rocketh's). The jolly-roger companion's export step reads its root package name and passes `<name> (dev)`.
- Icons: `iconUrls` is not read by MetaMask 13.50 (measured); Rabby is unknown. Not exported.
- Choosing or storing the per-checkout id: the jolly-roger companion's tool does that, with the decided `freshLocalDevChainId(nowMs)` range.
- A per-checkout suffix in the name (two checkouts of one project): the app side appends the id's time (jolly-roger companion), which already tells them apart.

## Further Notes

Measured during a QA pass over the template tree (2026-11-30): MetaMask 13.50.0 through dappwright, `wallet_addEthereumChain` for two in-range ids named after two projects, `iconUrls` pointing at a served PNG that received no request. The same pass found that two checkouts sharing ONE id are merged by MetaMask into one network ("Update <name>"), which the companion avoids with a per-user registry of ids.
