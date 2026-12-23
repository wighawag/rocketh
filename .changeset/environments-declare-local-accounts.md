---
'rocketh': minor
'@rocketh/core': minor
---

An environment can declare the accounts rocketh signs with: `localAccounts`, a mnemonic (`{mnemonic, count?, path?, initialIndex?}`) or a list of private keys. A named account given by index (`deployer: 0`) is then that local account, on a live network as on a dev node, with no signer protocol to register; with nothing declared, an index is the node's account, as before.

It is a chain setting: `chains[<id>]`, then `environments.<name>.overrides`, then `whenForked` on a fork, the most specific one replacing the others. A fork inherits the accounts of the network it simulates, and `null` at any layer means "none here". An unset or unusable secret, or an index beyond the declared accounts, stops the run before any script, in the same `UnresolvableAccountsError` as the other accounts, and no value is printed.
