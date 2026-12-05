---
'@rocketh/export': minor
'@rocketh/node': minor
---

`rocketh-export --all` exports every environment under the deployments folder into one file, keyed by chain id then environment name (`{[chainId]: {[environmentName]: entry}}`, each entry what `-e <environment>` writes), skipping dotfiles and folders with no deployment. `-e` is now required only without `--all`, and giving both is refused. The object forms (`--out`, `--ts`, `--js`, `--json`) work with it; `--named-exports`, `--tsm` and `--jsm` are refused. `--verify` checks each environment against its own chain, and no deployment anywhere is a `NoDeploymentsError`. `@rocketh/node` gains the writer (`exportAllDeployments`, and `collectAllDeployments`, which returns the keyed object without writing), and `@rocketh/export` gains `runAll`.
