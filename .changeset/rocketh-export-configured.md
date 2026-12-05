---
'@rocketh/node': minor
'@rocketh/export': minor
'@rocketh/core': patch
---

`rocketh-export` with no output flag (`--out`, `--ts`, `--js`, `--json`, `--tsm`, `--jsm`) writes the `export` entries declared in `rocketh/config.ts`, byte for byte what the end of a deploy run writes, `format` functions included, so a generated contracts file that is not committed is regenerated on a fresh clone or in a web build without deploying. `-e <environment>` is required only when an entry has `all: false` (refused, naming the entry, without it); `--verify` checks every entry first; one entry that cannot be written writes nothing (`ConfiguredExportError`); `--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` are refused without an output flag. An output flag replaces the configured exports, so existing `rocketh-export` command lines are unchanged. From code: `runConfigured` in `@rocketh/export`, `exportConfiguredDeployments` in `@rocketh/node` (which also exports `CollectDeploymentsOptions`; `collectDeployments` now takes `verify`). A configured export that fails at the end of a deploy run now points at `rocketh-export -e <environment>` instead of a new deploy. See ADR 0026.
