---
status: accepted
---

# A failure on the in-process chain says where in the Solidity source, from forge's output

Hardhat's network shows the Solidity lines of a failed call, and a test moved from it to the in-process chain (ADR 0031) lost them. We decided that this chain gives them for a project compiled with forge. webevm runs a failed call a second time and says what ran (its `traceFailures`), `@rocketh/forge/solidity-build` reads what forge compiled, and `@rocketh/core/solidity-trace` finds the lines.

- **They are in the error's `stack` and `solidityTrace`, not in its `message`.** Tests compare messages, and Hardhat keeps its lines out of them too. Only a failure without any reason gets a line in its message, since it said nothing before.
- **A wrong line is worse than none.** A contract is recognised by its code, not by its address or its record. A source that changed since the build gives no line. With the optimizer or `via_ir`, every line says `approximately`: an optimizer keeps one copy of identical code, with the source of one of them, and nothing in its output tells which. One that cannot be placed is left out. A call inside another is blamed only when the code shows that its failure was passed on, since a contract can ignore a failure and then fail with the same data.
- **It is on by default, and it never gets in the way.** Nothing is read before the first failure, the lines are worked out when something reads them, and when a step fails the original error stays as it was. Without `foundry.toml`, without `@rocketh/forge`, or with an older webevm, nothing happens.
- **A mined failure is explained by a replay only when that replay used the same gas** as the receipt says, and nothing in it took all the gas it was given, as running out of gas does, or an INVALID instruction. With other gas it may have failed for another reason. What runs out uses all it was given wherever that was, and a replay does not cost quite the same (the price of gas, an access list, the state the rest of the block left), so there the gas proves nothing. The same goes for a transaction charged the least for its data. The reason itself still comes from a replay, as before this, with the values the replay saw.
- **The module that finds the lines has its own entry point**, and only a type or a small helper of it is in the main one, so that a web app that uses rocketh does not download it.

## Considered Options

- **EDR's stack traces.** They need Hardhat's own compilation output and a native binary.
- **Recording every step.** The jumps and the last program counter of each call give the same lines, for about a tenth of the data.
- **Lines in the message.** They would show where a runner hides the stack of a nested cause, and break tests that compare messages.
- **A package of its own.** `@webevm/node` can already use a subpath of `@rocketh/core`.

## Consequences

- viem wraps the node's error several times. vitest prints every cause and shows the lines, while `node --test` stops before it reaches them. rocketh's own errors show them in both.
- `@rocketh/node` looks for `@rocketh/forge` by name at run time, because `@rocketh/forge` depends on it.
