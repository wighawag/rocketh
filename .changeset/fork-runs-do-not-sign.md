---
'rocketh': minor
'@rocketh/core': minor
'@rocketh/node': minor
'hardhat-deploy': minor
'@rocketh/test-utils': patch
---

**Behaviour change: a fork run no longer signs with the keys rocketh holds.** A fork node such as anvil reports the chain id of the network it forks, so whoever runs it could broadcast the signed transactions of a rehearsal on the live network. A transaction from an account rocketh signs for (`localAccounts`, a private key, a signer protocol) is now sent by the fork node, which impersonates the account, on `--is-fork`, `HARDHAT_FORK` and `{fork}` runs alike. The address, nonce, gas and fees are the same as before, `autoImpersonate` has no say in it, and nothing changes off a fork or for the node's own accounts. When the node cannot impersonate, the run stops.

With hardhat-deploy, a `fork` network of type `http` (written by hand, `addForkConfiguration` makes an in-process one) now needs `accounts: 'remote'` to send from such an account: with `accounts` of its own, Hardhat would sign the transaction itself, so the run stops and says so. The execution parameter `providerSigns` tells rocketh the same of any other provider.

`environments.<name>.whenForked.signTransactions` makes rocketh sign on a fork: `{onRealChainId: 'refuse'}` refuses a fork whose chain id is not a dev one, before any secret is read, and `{onRealChainId: 'allow'}` signs whatever the id and prints a notice when it is a real one. The default is `false`, and any other value is refused (`ForkSigningRefusedError`).

A script that sends from such an account through the provider (`@rocketh/viem`'s `getWritableContract(name, {account})`, `env.network.provider`) is refused on a fork that does not sign, even when the fork node lists the account, since it would fail on the live network. Send with `execute` or `tx`.

In a test with `createTestEnvironment`, a fork run with an account given by key now reaches the mock node as `eth_sendTransaction` instead of `eth_sendRawTransaction`, and fails with `impersonation: 'fail'`. To keep testing what is signed, set `whenForked: {signTransactions: {onRealChainId: 'allow'}}`.
