---
'@rocketh/core': minor
'rocketh': minor
'@rocketh/node': minor
'@rocketh/export': minor
'@rocketh/web': minor
---

An `rpcUrl` can be a configuration variable, so that a URL with an API key in it can be kept in the keystore: `chains: {1: {rpcUrl: configVariable('MAINNET_RPC_URL')}}`, and the same in an environment's `overrides` and `whenForked`. It is looked up as the secrets of `localAccounts` are, only by a run that connects there, and the password of the keystore is asked once per run. The URL never reaches the chain's `info`, an export, a deployment record or a message, which say `configVariable('MAINNET_RPC_URL')`. A variable that gives no URL stops the run with an `UnresolvableRpcUrlError`: there is no fallback to the chain's public endpoint. In a browser, pass `resolveConfigurationVariable`. Runs under Hardhat connect through Hardhat, as before.

**What may need a change.** The type of `rpcUrl` is now `RpcUrl`, which is `string | ConfigurationVariable`, in the config types and in what `getChainConfigFromUserConfig` and `resolveDevRunEndpoint` return. TypeScript code that reads it as a string has to handle both. Nothing changes at run time for a config that gives strings.

**`rocketh-export --verify` asks the environment's own endpoint.** It uses the `rpcUrl` of the environment's `overrides` when there is one, as a run does. It used to ask the chain's, which could be a public endpoint.

An `rpcUrl` of `overrides` or `whenForked` that is unset (`process.env.X` with no `X`) still stops the run, now with a message that says so.
