---
status: accepted
---

# An RPC URL may be a configuration variable, and its value stays in the connection

A URL with an API key in it is a secret, and Hardhat projects keep it in the keystore, while rocketh took a configuration variable in `localAccounts` only. An `rpcUrl` (`chains.<id>`, `overrides`, `whenForked`) now accepts one, looked up as those of `localAccounts` are. The value is read by the first request of the connection and never put back in the config: the resolved run and `info` keep the variable, messages name it, and what the connection throws is copied without the URL or any part of it, its host included, that is long enough to be a key (8 characters), in any of its encodings. That is ADR 0010's lesson, an endpoint does not stay where it was put, applied to one that must not travel.

## Considered Options

- **Resolving the config before the run**, so that everything downstream still reads a string. Rejected: the placeholder `info` of a chain nobody described is made from `rpcUrl`, and an export writes it into a web app. It would also read secrets a run does not need.
- **Falling back to the chain's own endpoint** when the variable is not found, as for an empty string. Rejected: the run would go to a public endpoint nobody chose, without a word.
- **Reading `ETH_NODE_URI_<network>`** as hardhat-deploy's helpers do. Rejected: environments stay explicit (ADR 0010). A project that wants it writes it in its config.

## Consequences

- The type of `rpcUrl` is `RpcUrl` (`string | ConfigurationVariable`), on the config and on the `ChainConfig` that `getChainConfigFromUserConfig` returns. Code that connects goes through `connectToRpcUrl`.
- A message says `configVariable('<name>')` where it would show the host of a plain URL.
- A `connectProvider` handed to an export is given the value, since it has to connect.
- `rocketh-export --verify` asks the endpoint of the environment's `overrides` first, as a run does. It used to ask the chain's, which is viem's public one when the config gives none.
