---
'@rocketh/export': minor
---

`rocketh-export` follows a dev chain started with a fresh chain id (ADR 0020). A folder of an environment declaring 31337 or 1337 whose records were made on a dev id (31337, 1337, or an id in the local dev range the config does not describe) exports the dev configuration's metadata (`chains[31337]` for an in-range id, else the declared id's) with the recorded id, instead of the `unknown` placeholder. For an id in the local dev range every URL in `chain.rpcUrls.default.http` gets the query `chainId=<id>`, so a wallet can add each fresh id as its own network (MetaMask refuses a second network on an RPC URL another one uses); every other id keeps its URLs. `--verify` on such a folder (any dev folder, a 31337 one included) asks the endpoint a provider-less run of that environment uses (ADR 0021): `overrides.rpcUrl` now comes first there, as for the run.
