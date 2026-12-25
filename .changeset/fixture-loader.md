---
'@rocketh/node': minor
---

`createFixtureLoader(provider)`, from `@rocketh/node/fixtures`, gives the `loadFixture` of Hardhat's network helpers on any node with `evm_snapshot` and `evm_revert`: rocketh's in-process chain, webevm-node, anvil or Hardhat. What a test's setup deploys is deployed once, and each test starts from the state it left.
