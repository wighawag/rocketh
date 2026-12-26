---
'@rocketh/core': minor
'rocketh': minor
'@rocketh/node': minor
'@rocketh/forge': minor
'@rocketh/read-execute': minor
---

A call that fails on the in-process chain says where in the Solidity source, in a project compiled with forge that has `@rocketh/forge` installed: the error's stack starts with the Solidity functions the call went through, each with its file and line, and the same lines are its `solidityTrace`. When the contract gave no reason, the message ends with one (`Reason: 0x... was called and has no code`). It works for transactions, reads and gas estimates. `ast = true` in `foundry.toml` adds the names of internal functions.

It is on by default. A call that succeeds costs nothing more, and one that fails is run twice. `createInProcessChain({solidityTrace: false})` turns it off. It needs a webevm and an evm2-wasm that have it; with older ones, and in a Hardhat project, errors are what they were.

What finds the lines is `@rocketh/core/solidity-trace`, which no other module imports, and what reads forge's output is `@rocketh/forge/solidity-build`. `@rocketh/forge/webevm-node` gives the same to webevm-node: `webevm-node --hook @rocketh/forge/webevm-node`.
