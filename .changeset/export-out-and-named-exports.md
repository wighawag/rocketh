---
'@rocketh/export': minor
'@rocketh/node': minor
---

`rocketh-export` gains `--out <paths>` (the extension picks the format: `.ts`, `.js`, `.json`) and `--named-exports` (one named export per deployment, as `--tsm` / `--jsm`); unknown extensions and `--named-exports` with a `.json` path are refused before anything is written. The export writer and its error classes move to `@rocketh/node` (`exportDeployments`, `resolveExportPaths`), and `@rocketh/export` re-exports them unchanged. A deployment name that cannot be a named export is now refused before any output is written, the object ones included.
