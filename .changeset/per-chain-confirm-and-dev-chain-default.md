---
'@rocketh/core': minor
'rocketh': minor
'@rocketh/node': patch
---

**Breaking: a local dev chain no longer asks for confirmation** (maintainer: please confirm the bump; this follows the 0.x convention of `.changeset/a-saving-fork-run-is-an-error.md`). A run against a node reporting 31337, 1337 or an id of the local dev range (ADR 0020) that `chains` does not describe now asks neither the confirmation before the run (environment, chain, gas prices) nor the one before `--reset`. Every other chain asks both, as before, and a fork run is unchanged. A new per-chain setting, `confirm: boolean | {run?: boolean, reset?: boolean}` on `ChainUserConfig` (so also in an environment's `overrides`), overrides either default: `confirm: true` on `chains[31337]` restores both questions on a dev node (a fresh id of the range during a dev run included), `confirm: {reset: true}` only the one before `--reset`, and `confirm: false` on a live chain asks nothing there. `--skip-prompts` still asks nothing and still forces `--on-unknown-signer throw`; `confirm` never changes the unknown-signer policy. `ResolvedExecutionParams.askBeforeProceeding` is replaced by `askBeforeRun` and `askBeforeReset` (`ExecutionParams.askBeforeProceeding` keeps its meaning).
