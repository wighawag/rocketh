---
'@rocketh/node': minor
---

The in-process chain answers `debug_traceTransaction` and `debug_traceCall`, with webevm 0.19 and evm2-wasm 0.3 or later. It keeps the state of the last 16 blocks for that, so reads at a past block (`eth_call` and `eth_getStorageAt` with a block number, for example) are answered too, where they were refused.
