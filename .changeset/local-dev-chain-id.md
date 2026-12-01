---
'rocketh': minor
'@rocketh/node': minor
'hardhat-deploy': minor
---

A local dev chain id that may change on each start (ADR 0020). `rocketh` exports the convention range (`31337` followed by the seconds since 2026-01-01 UTC: `LOCAL_DEV_CHAIN_ID_RANGE_START`, `LOCAL_DEV_CHAIN_ID_RANGE_END`, `LOCAL_DEV_CHAIN_ID_EPOCH_MS`), the declared set `DECLARED_LOCAL_DEV_CHAIN_IDS` (31337, 1337), `isLocalDevChainId(id)`, `isInLocalDevChainIdRange(id)` and a pure `freshLocalDevChainId(nowMs)`, none of which reads the environment. `@rocketh/node` exports `localDevChainId()`, which reads `DEV_CHAIN_ID` (unset or empty for 31337, `31337`, `1337`, an id in the range, or `fresh`; anything else is refused unless forced with `{allowAnyId: true}`), with `LocalDevChainIdError` and `DEV_CHAIN_ID_ENV_VAR`, and installs a `rocketh-dev-chain-id` bin that prints it (`anvil --chain-id $(rocketh-dev-chain-id)`). `hardhat-deploy/helpers` re-exports `localDevChainId()`.

Behaviour change in hardhat-deploy: the `localhost` network added by `addNetworksFromKnownList` no longer sets `chainId: 31337`, so Hardhat no longer refuses a dev node reporting another id. Every other known chain keeps its `chainId`.
