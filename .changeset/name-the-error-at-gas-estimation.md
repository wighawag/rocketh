---
'rocketh': minor
---

A transaction the node refuses because it reverts, usually while estimating its gas, now says what was called and names the error: `setMessage on GreetingsRegistry reverted with InvalidMessage("")`, where the node's own text used to be all there was. It is a new `TransactionRevertedError`, with `revertReason`, the revert `data`, and what the node or the wallet threw as `cause`. Code that read `code` or `message` of that original error now finds it under `cause`. An error with no revert data is thrown unchanged, and so is the node's answer to a transaction handed over already signed. The commands (`rocketh`, `rocketh-forge solidity`) print that one line and exit with code 1.
