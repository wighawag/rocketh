---
title: 'Document running deploy scripts on the in-process chain'
slug: document-the-in-process-chain
spec: in-process-chain
blockedBy: [real-contracts-on-the-in-process-chain]
covers: [1, 2, 3, 4, 6, 7]
---

## What to build

The documentation says how to run and test deploy scripts with no node: what to install, `rocketh -e memory`, a vitest test, the accounts, impersonation, exporting the state for forge, and what differs from anvil (no forking, the 16,777,216 gas cap per transaction, the missing methods).

## Acceptance criteria

- [ ] A reader without Hardhat finds a complete vitest example, and it was run as written.
- [ ] The environments, CLI, configuration, packages, errors and captured-transactions pages, the README of `@rocketh/node` and the `rocketh-deploy` skill agree with the behaviour; no page still says a `memory` run needs a provider.
- [ ] `CONTEXT.md` defines the in-process chain, and ADR 0031 still matches what was built.
- [ ] `pnpm docs:build` passes.

## Blocked by

- `real-contracts-on-the-in-process-chain`

## Prompt

> Document the in-process chain for users, in the voice of the existing pages. No em dashes, no hard-wrapped prose. Pages about Hardhat stay as they are: hardhat-deploy keeps EDR.
>
> Read spec `in-process-chain`, `AGENTS.md`, `CONTEXT.md` and ADRs 0002, 0019, 0020, 0021 and 0031 first, and check this task against the code: it is a launch snapshot. Test first. Record non-obvious choices in a `## Decisions` block of your final report; do no git. Never read a `*.local` file, bound every shell command, and stop every process you start.
