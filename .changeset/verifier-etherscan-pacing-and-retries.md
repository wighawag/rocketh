---
'@rocketh/verifier': patch
---

`rocketh-verify ... etherscan` spaces its requests by 350 ms by default (Etherscan's free tier allows 3 calls per second; `--min-interval` sets another interval, `0` none), retries a request answered by the rate limit (3 times, after 1, 2 then 4 seconds), and retries a submission for a contract Etherscan has not indexed yet ("Unable to locate ContractCode", 5 times over 2 minutes), as happens right after a deployment.
