---
'rocketh': patch
'@rocketh/core': minor
---

A transaction that is mined but reverts (status 0, as on anvil or a live network) now reports its revert reason: rocketh replays it with `eth_call` at the receipt's block and decodes the revert data (a custom error with its arguments, `Error(string)`, or `Panic(uint256)` with its meaning) into the `UnsuccessfulTransactionError` message and its new `revertReason` field. When the replay cannot tell, the message says so in one line. `@rocketh/core` exports the `decodeRevertData` and `extractRevertData` helpers it uses.
