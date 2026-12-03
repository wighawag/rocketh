---
'@rocketh/verifier': minor
---

`rocketh-verify ... etherscan` marks a verified `<name>_Proxy` as a proxy of the implementation its `<name>` record names (`implementation`, written by `@rocketh/proxy`), through Etherscan's `verifyproxycontract`, so the explorer offers "Read as Proxy" and "Write as Proxy". A proxy Etherscan already shows with that implementation is left alone, and a record without `implementation` (from an older `@rocketh/proxy`) is not marked.

A contract Etherscan verifies on its own while the submission waits in its queue (a fresh proxy similar-matched to a proxy contract it already knows) now counts as verified: a status check answered "Already Verified", or a submission answered "Contract source code already verified", is logged as already verified instead of a failure, and the proxy is still marked.
