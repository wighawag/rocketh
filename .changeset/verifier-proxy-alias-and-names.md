---
'@rocketh/verifier': minor
---

`rocketh-verify` (`etherscan`, `sourcify` and `blockscout`) now skips a proxy's `<name>` alias record: the one `@rocketh/proxy` writes at the proxy's address with the implementation's ABI and sources, which no explorer can match, so submitting it could only fail. It logs one line per skipped record and verifies `<name>_Proxy` and `<name>_Implementation` from their own records. A new `--names <list>` option on `etherscan`, `sourcify` and `blockscout` verifies only the deployments it lists (`deploymentNames` on `run`); a name the environment has no deployment for is refused with the list of the ones it has, and a list that names nothing (`--names ""`, `--names ,`) is refused instead of verifying nothing.
