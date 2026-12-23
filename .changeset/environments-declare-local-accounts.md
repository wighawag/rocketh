---
'rocketh': minor
'@rocketh/core': minor
---

An environment can declare the accounts rocketh signs with: `localAccounts`, a mnemonic (`{mnemonic, passphrase?, count?, path?, initialIndex?}`, as in a Hardhat network's `accounts`) or a list of private keys, with or without their `0x`. A named account given by index (`deployer: 0`) is then that local account, on a live network as on a dev node, with no signer protocol to register; with nothing declared, an index is the node's account, as before.

It is a chain setting: `chains[<id>]`, then `environments.<name>.overrides`, then `whenForked` on a fork, the most specific one replacing the others. A fork inherits the accounts of the network it simulates, and `null` at any layer means "none here". An unset or unusable secret, or an index beyond the declared accounts, stops the run before any script, in the same `UnresolvableAccountsError` as the other accounts, and no value is printed.

A mistake that would silently give other accounts is refused too: an option `localAccounts` does not have, a `passphrase` that is declared but unset, not found or empty (`''` means none), and an English mnemonic with a word that is not in the BIP-39 list (the message gives its position, never the word) or a wrong checksum. A mnemonic in another language is not checked.

What cannot be detected can be seen: before a run asks for confirmation, or before its first script when it asks nothing, it prints each named account that is a local account with its address (`Local accounts of 'sepolia', which rocketh signs with:`). Check it before you fund it. A local dev chain prints none.
