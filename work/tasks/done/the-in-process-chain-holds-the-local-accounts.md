---
title: 'The in-process chain holds and funds the local accounts the environment declares'
slug: the-in-process-chain-holds-the-local-accounts
spec: in-process-chain
blockedBy: [a-memory-run-has-its-own-chain]
covers: [3]
---

## What to build

When the `memory` environment declares `localAccounts` (in `environments.memory.overrides` or its `chains` entry), the in-process chain is created with those accounts instead of anvil's ten: funded at genesis, listed by `eth_accounts`, and at the same addresses as on a live network. Core `rocketh` gets the one function this needs, which turns the declaration that applies to a run into private keys with the derivation it already signs with.

## Acceptance criteria

- [ ] A mnemonic with `passphrase`, `path`, `count` and `initialIndex`, a list of keys, and configuration variables each give funded accounts at the addresses rocketh signs from, and a deploy script given an index deploys from them.
- [ ] The accounts beyond the named ones are in `unnamedAccounts`, and the notice about the node's accounts differing is not printed.
- [ ] `localAccounts: null` gives anvil's ten.
- [ ] A declaration that cannot be used fails with the same `UnresolvableAccountsError` as on any chain, and only when an account needs it.
- [ ] No secret appears in any message; a keystore password is asked for at most once per run. No signing code is loaded for a run that declares none.

## Blocked by

- `a-memory-run-has-its-own-chain`

## Prompt

> Make the in-process chain honour `localAccounts`. Core resolves which declaration applies in `resolveLocalAccountsDeclaration` and derives it in its internal local-signer module, whose failures are values rather than throws. Reuse both; do not derive in `@rocketh/node`.
>
> Read spec `in-process-chain`, `AGENTS.md`, `CONTEXT.md` and ADRs 0002, 0019, 0020, 0021 and 0031 first, and check this task against the code: it is a launch snapshot. Test first. Record non-obvious choices in a `## Decisions` block of your final report; do no git. Never read a `*.local` file, bound every shell command, and stop every process you start.
