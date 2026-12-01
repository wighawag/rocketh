---
'rocketh': minor
---

A provider-less dev run asks its node which chain it is (ADR 0021). A run with no provider (the `rocketh` CLI) of an environment declaring 31337 or 1337 now asks its node for `eth_chainId` at the endpoint it then connects to (`environments[<name>].overrides.rpcUrl`, else `chains[<declared>].rpcUrl`, else that chain's default url), so a dev node started with a fresh chain id is signed for with its own id, and a node answering another id is never followed by a connection to that id's configured endpoint. When the node cannot be reached the run stops with a message naming the endpoint, instead of signing for the declared id. `rocketh` exports `resolveDevRunEndpoint`. A provider-less run declaring any other id is unchanged.
