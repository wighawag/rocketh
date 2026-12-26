---
'rocketh': minor
---

The `rocketh` command now stops when the endpoint of an environment serves another chain than the one it declares (`WrongChainError`). It used to go on: the node refused a transaction signed for another chain, but when the same contracts were already there nothing was sent, and the other chain's deployments were saved as this environment's. The run stops before it reads an account or asks for a keystore password for one, and before it sends or saves anything. A node that answers `eth_chainId` with something that is not a chain id is refused too. Runs given a provider, `hardhat deploy` among them, already refused another chain. Dev chains (31337, 1337 and the dev range) and fork runs are not affected.

**What may stop working.** An environment of a live network whose endpoint points at a local fork with another chain id, run without saying it is a fork. Run it with `--is-fork`, and put the endpoint in `environments.<name>.whenForked.rpcUrl`.

If such a run left wrong records, `deployments/<name>/.chain` holds the other chain's id, and the next run on the right endpoint stops: its message now says that the records are not of this network. rocketh does not delete them: check them and move the folder away.
