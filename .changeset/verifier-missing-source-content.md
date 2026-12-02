---
'@rocketh/verifier': patch
---

`rocketh-verify ... etherscan` says that a deployment's metadata has no source content, and that forge needs `use_literal_content = true`, instead of asking for a `--license` when the sources are missing (forge's default metadata lists them by hash and URL only).
