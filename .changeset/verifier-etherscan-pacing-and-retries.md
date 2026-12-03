---
'@rocketh/verifier': patch
---

`rocketh-verify ... etherscan`: `--min-interval` now spaces every request to Etherscan (it used to space deployments, one wait per deployment, none by default), and defaults to 350 ms (Etherscan's free tier allows 3 calls per second; `0` turns it off). A run is a little slower, and a large `--min-interval` value makes it slower than before. `sourcify` and `blockscout` keep the per-deployment interval. A request answered by the rate limit is retried (3 times, after 1, 2 then 4 seconds), and a submission for a contract Etherscan has not indexed yet ("Unable to locate ContractCode", as happens right after a deployment) is retried 5 times over 2 minutes.
