---
'rocketh': minor
'@rocketh/node': minor
---

Solidity's `console.log` prints on the in-process chain (a `memory` run with no provider, and `createInProcessChain`), with Hardhat's library and with forge-std's. It prints when Hardhat does: for a transaction and a call, reverted ones included, and not for the gas estimate made before a transaction, unless the contract fails in that estimate.

It is on by default, so a run or a test whose contracts log now prints those lines on the standard output. `createInProcessChain({consoleLog: false})` turns it off, and a function given instead receives each line.
