---
'@rocketh/verifier': minor
---

`rocketh-verify` no longer submits a proxy's `<name>` record (written by `@rocketh/proxy` at the proxy's address with the implementation's ABI and sources, which no explorer can match): it says so and verifies `<name>_Proxy` and `<name>_Implementation` from their own records. A new `--names <list>` option on `etherscan`, `sourcify` and `blockscout` verifies only the deployments it lists (`deploymentNames` on `run`), and a name the environment has no deployment for is refused with the list of the ones it has.
