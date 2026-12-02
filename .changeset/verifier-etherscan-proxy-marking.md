---
'@rocketh/verifier': minor
---

`rocketh-verify ... etherscan` marks a verified `<name>_Proxy` as a proxy of the implementation its `<name>` record names (`implementation`, written by `@rocketh/proxy`), through Etherscan's `verifyproxycontract`, so the explorer offers "Read as Proxy" and "Write as Proxy". A proxy Etherscan already shows with that implementation is left alone, and a record without `implementation` (from an older `@rocketh/proxy`) is not marked.
