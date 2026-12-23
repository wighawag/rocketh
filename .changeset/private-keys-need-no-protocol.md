---
'rocketh': minor
'@rocketh/signer': patch
---

A named account given as a private key needs no registered signer protocol any more: `rocketh` signs for a bare key (`'0x' + 64 hex`) and for `privateKey:0x...` itself, under the CLI, hardhat-deploy, tests and the browser alike. `signerProtocols: {privateKey}` from `@rocketh/signer` keeps working, and a `privateKey` protocol you register is still the one used. The signing code is loaded only when an account needs it, so a web app that gives rocketh no key does not carry it in its entry chunk.

`UnresolvableAccountReason` loses `private-key-without-protocol`, which can no longer happen. `rocketh` now depends on `viem` directly (it was already installed through `@rocketh/core`).
