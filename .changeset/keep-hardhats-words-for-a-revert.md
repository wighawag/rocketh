---
'rocketh': patch
---

On Hardhat's network, in process or through `hardhat node`, a transaction refused because it reverts throws Hardhat's own error again when Hardhat names the reason (`reverted with custom error 'InvalidMessage("")'`), as before 0.32.0. That error has a Solidity stack trace (in process), names the errors of contracts further down the call, and has the words tests of Hardhat projects look for. On nodes of any other kind, `TransactionRevertedError` names the error as in 0.32.0.
