---
'rocketh': minor
'@rocketh/core': minor
'@rocketh/node': minor
'hardhat-deploy': minor
'@rocketh/test-utils': patch
---

**Breaking: a fork run is refused when its node does not confirm that it is a fork.** A run started with `--is-fork`, `HARDHAT_FORK` or a `{fork}` environment signs with the accounts of the network it simulates, so with `whenForked.rpcUrl` pointing at a live endpoint by mistake it would send real transactions. The node is now always asked (`anvil_nodeInfo`, `hardhat_metadata`), before any account is resolved or any keystore password asked for, and nothing overrides a "no": not `--skip-prompts`, not `whenForked.confirm`, and there is no question left to answer. Before, such a run asked for confirmation, and with `--skip-prompts` it went ahead. anvil and Hardhat confirm their forks, so nothing changes with them.

A fork service whose node answers neither method can no longer be used with `--is-fork`. Declare it as an environment of its own and deploy to it as an ordinary run: it then has its own records, and impersonates only with `autoImpersonate: true`.

The refusal is an `UnconfirmedForkError`, which `rocketh` exports with `formatUnconfirmedForkMessage`. The `rocketh` command and Hardhat print it without a stack trace. In `@rocketh/core`, the type `ConfirmationDecision` is gone: `askBeforeRun` and `askBeforeReset` are booleans. The mock node of `createTestEnvironment` confirms the fork of a fork run.
