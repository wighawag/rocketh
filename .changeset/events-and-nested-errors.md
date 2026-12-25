---
'@rocketh/core': minor
'rocketh': minor
'@rocketh/node': minor
'hardhat-deploy': minor
---

`--log-events` (`logEvents` as an execution parameter) prints the events of each transaction a run sends, by name: `Registry emitted MessageChanged(user: 0x..., message: "hello")`. It is off by default, on `rocketh` and on `hardhat deploy`.

The reason of a failed transaction now also names an error thrown by another contract further down the call, when a deployment record declares it. It used to be a selector and raw bytes.

`createContractDecoder(contracts)`, from `@rocketh/core`, is what both use: it names calls, events and errors from the names, addresses and ABIs it is given, in a browser too. Structs and nested arrays in the arguments of an error now read `{owner: 0x..., ids: [1,2]}` where numbers used to be quoted.
