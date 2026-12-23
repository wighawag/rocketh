---
'rocketh': patch
'@rocketh/node': patch
---

The errors "Could not reach the node at ..." and "The node at ... answered ..." no longer print the whole RPC url, whose path or query string often holds an API key: they show its scheme and host only, in the message and in the cause. The same goes for an on-chain verified export given no way to connect.
