---
'@rocketh/node': minor
'hardhat-deploy': minor
---

`--export <paths>` and `--named-exports` on both `rocketh` and `hardhat deploy`: after a successful run that saved its deployments, the run writes this environment's export itself, the same file `rocketh-export --out` writes (the extension picks the format). Paths are validated before the run starts. The export is skipped, with a notice and the previous file untouched, after a failed run, on a fork, on a run that did not save (an in-memory network, `--save-deployments false`) and when the environment holds no deployment; an export that fails makes the command exit non-zero (`RunExportError`) once every export was attempted, saying the deployment itself was saved. No on-chain verification happens inside a run. `@rocketh/node` exports `parseExportOption`, `validateRunExportRequests`, `RunExportError` and the `export` run parameter (`RunExportRequest[]` on `NodeExecutionParams`).
