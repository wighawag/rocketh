---
'@rocketh/export': minor
---

`rocketh-export --dev-chain-name <name>` (`devChainName` on `run`): a dev folder recorded with a chain id in the local dev range is exported under that name, exactly as given, so a wallet holding one dev network per project tells them apart (MetaMask draws each network's avatar from the first letter of its name). Every other export keeps its configured name, so the flag can be passed on every export; without it nothing changes. An empty or blank name is refused. rocketh reads no `package.json`: the project supplies the name, typically `<project> (dev)`.
