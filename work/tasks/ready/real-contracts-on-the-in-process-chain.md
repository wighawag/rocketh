---
title: 'The deploy packages are tested with real contracts on the in-process chain'
slug: real-contracts-on-the-in-process-chain
spec: in-process-chain
blockedBy: [create-an-in-process-chain-and-export-its-state]
covers: [2, 4, 5]
---

## What to build

One integration suite runs deploy scripts with real bytecode on the in-process chain: a plain deployment, create2 and create3 deterministic deployments, each proxy kind through an upgrade, a diamond through a cut, `execute` / `read`, and a step owned by an account rocketh holds no key for.

## Acceptance criteria

- [ ] Each case asserts what the chain answers, not what the record says.
- [ ] The impersonated step works with `autoImpersonate` on, with `fundImpersonatedAccounts` paying its gas, and is captured as `impersonated`; with it off, the account is unsignable.
- [ ] A contract using an opcode Osaka added deploys and runs.
- [ ] No nx project-graph cycle is created (`pnpm build`), and the suite needs neither Foundry nor a port.
- [ ] Any difference from anvil that a deploy script can see is written down for the documentation task.

## Blocked by

- `create-an-in-process-chain-and-export-its-state`

## Prompt

> Prove that what users deploy works on the in-process chain. Choose the package that can depend on all the extension packages without a cycle (`@rocketh/forge` already does in its devDependencies). Reuse contracts whose bytecode is already in the repository before compiling new ones.
>
> Read spec `in-process-chain`, `AGENTS.md`, `CONTEXT.md` and ADRs 0002, 0019, 0020, 0021 and 0031 first, and check this task against the code: it is a launch snapshot. Test first. Record non-obvious choices in a `## Decisions` block of your final report; do no git. Never read a `*.local` file, bound every shell command, and stop every process you start.
