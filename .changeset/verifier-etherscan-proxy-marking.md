---
'@rocketh/verifier': minor
---

`rocketh-verify ... etherscan` now marks proxies automatically: once a `<name>_Proxy` is verified, Etherscan is asked (`verifyproxycontract`) to mark it as a proxy of the implementation its `<name>` record names (`implementation`, written by `@rocketh/proxy`), so the explorer offers "Read as Proxy" and "Write as Proxy". This costs one `getsourcecode` request per verified proxy on every run, and never fails the run. `--no-proxy-marking` (`proxyMarking: false` on the `etherscan` verifier options of `run`) turns it off.

A proxy is left alone when Etherscan already shows it as a proxy: of the recorded implementation, or of another one (the proxy was upgraded outside rocketh), which is logged as a note, not an error. A record without `implementation` (from an older `@rocketh/proxy`) is not marked, and an explorer reached through `--endpoint` whose `getsourcecode` answer has no `Proxy`/`Implementation` fields is skipped with one line.

A contract Etherscan verifies on its own while the submission waits in its queue (a fresh proxy similar-matched to a proxy contract it already knows) now counts as verified: a status check answered "Already Verified", or a submission answered "Contract source code already verified", is logged as already verified instead of a failure, and the proxy is still marked.
