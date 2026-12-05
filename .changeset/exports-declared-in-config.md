---
'@rocketh/core': minor
'@rocketh/node': minor
---

An `export` list in `rocketh/config.ts` (`UserConfig.export`): each entry (`{path, all?, namedExports?, bytecode?, devChainName?}`) is written at the end of every successful deploy run that saved its deployments, under `rocketh` and `hardhat deploy` alike, with the skip and failure rules of `--export`. `all` defaults to `true` (every environment, as `rocketh-export --all --out`). Invalid entries are refused when the config is loaded. `--export` / `--export-all` add to the configured exports.
