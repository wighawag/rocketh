---
'@rocketh/node': minor
'hardhat-deploy': minor
---

`--export-all <paths>` on both `rocketh` and `hardhat deploy`: after a successful run that saved its deployments, the run writes every environment's deployments into one file, keyed by chain id then environment name, the same file `rocketh-export --all --out` writes (the extension picks the object form). It runs in the same end-of-run step as `--export`, under the same skip and failure rules; a deployments folder with no deployment anywhere is skipped with a notice. `--export` and `--export-all` may be given together. `--named-exports` is refused whenever `--export-all` is given, before the run starts. `RunExportRequest` gains `all?: boolean`, and `parseExportOption` takes `exportAll`.
