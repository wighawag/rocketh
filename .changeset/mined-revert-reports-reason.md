---
'rocketh': minor
'@rocketh/core': minor
'@rocketh/read-execute': patch
---

A transaction that is mined but reverts (status 0, as on anvil or a live network) now reports its revert reason: rocketh replays it with `eth_call` at the receipt's block and decodes the revert data (a custom error with its arguments, `Error(string)`, or `Panic(uint256)` with its meaning) into the `UnsuccessfulTransactionError` message and its new `revertReason` field. When the replay cannot tell, the message says so in one line. A transaction that succeeds makes no extra request, and the replay is abandoned after 5 seconds, so a node that hangs on it cannot delay the error. `@rocketh/core` exports the `decodeRevertData` and `extractRevertData` helpers it uses, and `broadcastExecution` accepts an optional `abi`, the ABI to decode such a revert with: its errors are tried first, then those of the deployment records at the called address, then `Error(string)` and `Panic(uint256)`. `@rocketh/read-execute`'s `execute` passes the contract's ABI, so a call to a contract the environment has no record of reports its custom error too.
