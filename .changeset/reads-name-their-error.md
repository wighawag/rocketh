---
'@rocketh/core': minor
'rocketh': minor
'@rocketh/read-execute': minor
---

A `read` that reverts now says what was read and names the error, as a transaction does: `ownerOf on Registry reverted with NoSuchToken(3)`, where the node's `execution reverted` used to be all there was. An error of another contract further down the call is named too, when a deployment record declares it. It is a new `ReadRevertedError`, from `@rocketh/read-execute/errors`, with `revertReason`, the revert `data`, and what the node threw as `cause`. The error of an `execute` guard whose read reverts quotes the same words, or the node's own message where that is what `read` throws, which used to show as `[object Object]` on a node reached over HTTP.

Code that read the `code` or the `message` of the node's error, or a test that expects `execution reverted`, now finds that error under `cause`. An error with no revert data (a bare `revert()`) is thrown unchanged, and so is the error of Hardhat's network when it already names the reason (`reverted with custom error 'NoSuchToken(3)'`), so tests of Hardhat projects see what they saw.
