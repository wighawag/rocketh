---
'@rocketh/core': minor
'@rocketh/node': minor
'@rocketh/export': minor
---

A config export entry (`UserConfig.export`) may give a `format` function: it receives the export data (every environment keyed by chain id then environment name by default, the run's environment with `all: false`) and its returned string, awaited when it is a promise, is written as is to each path. The export data types (`ExportedDeploymentsByChain`, `ExportedDeployments`, `ContractExport`, and `ExportFormatter`) are now defined in `@rocketh/core` and re-exported by `@rocketh/node` and `@rocketh/export`; their shape is a published format (ADR 0025). `@rocketh/node` also exports `collectDeployments`, the single-environment counterpart of `collectAllDeployments`.
