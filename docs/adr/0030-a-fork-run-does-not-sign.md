---
status: accepted
---

# A fork run does not sign, unless its config says so

A fork run inherits the accounts of the network it simulates (ADR 0019), so rocketh used to sign the rehearsal with the production keys. A fork node such as anvil reports the forked network's chain id, and that id is all that ties a signed transaction to one network: whoever runs the node can broadcast the rehearsal on the live network (THREAT-MODEL T-17, reproduced with two anvil nodes, down to the same transaction hash). We decided that on a fork rocketh does not sign: the node sends as the account by impersonating it, and `environments.<name>.whenForked.signTransactions` is what makes rocketh sign there.

- **`false`, the default.** The address still comes from the secret, and rocketh fills the nonce, the gas and the fees exactly as it does before signing, so the rehearsal orders and prices its transactions as the live run will. It then sends the fields its own signer would sign and no other, and refuses what that signer refuses, by running that signer up to the signature: viem's own checks, such as the checksum of an address, are then the live run's. A node would otherwise accept, or read differently, what the live run does not send. A signer protocol of the user's own gets no such check, since only it knows what it can sign. Only the signature is missing. The account stays what it is everywhere else: signability `local`, never lent its gas, its real signer in `env.namedSigners`.
- **`{onRealChainId: 'refuse'}`.** rocketh signs, and refuses the run, before any secret is read, when the chain id is not a dev one by the rule every dev chain follows (ADR 0020). There is no exception for a node on this machine: a host name does not say who runs a node (a tunnel, a container, a shared machine).
- **`{onRealChainId: 'allow'}`.** rocketh signs whatever the id, and prints one notice when it is a real one.

`onRealChainId` is required, because choosing to sign is choosing this, and the setting exists in `whenForked` only, because off a fork it means nothing. The CLI does not type-check the config, so any other value is refused by name.

This is separate from `autoImpersonate`, which is about accounts rocketh holds no key for (ADR 0006): turning that off still exercises the unknown-signer path, and still does not sign.

## Considered Options

- **Signing by default, and an error when the fork reports the real chain id.** Rejected: a plain `anvil --fork-url` on one's own machine does report it, so the ordinary rehearsal would stop with an error whose easiest fix is to allow the signing.
- **Changing the chain id for the user** (`anvil_setChainId`). Rejected: contracts read the id (an EIP-712 domain, a bridge), so the rehearsal would run something else than the live network without having been asked to, on a node that is not ours.
- **A command-line flag.** Rejected: it would be missing under Hardhat, in a test and in a script, and what a rehearsal of this network should sign is a property of the project, not of one run.
- **A plain boolean.** Rejected: `signTransactions: true` hides the one thing to decide, and either answer given to it silently is wrong for somebody.
- **Falling back to signing when the node cannot impersonate.** Rejected: the setting would then say one thing and the run do another. The run stops instead.

## Consequences

- **A script that sends through the provider from such an account is refused** (`env.network.provider`, `@rocketh/viem`'s `getWritableContract(..., {account})`). It fails on the live network, whose node holds no key, and a rehearsal must not start to pass because the fork node can send as anyone. It is refused when the fork node lists the address in `eth_accounts` too: that list cannot tell a dev account from an impersonation another client left, and the live node has neither. Previously such a script passed on a fork that lists the account, so this can turn a green rehearsal red. A fork run that signs is as before.
- **A provider that signs by itself is refused.** Hardhat turns what is sent through an `http` network with `accounts` into a signed transaction, before the node sees it. A provider does not show that it does, so whoever hands it over says so (`providerSigns`, which hardhat-deploy sets), and rocketh refuses to send through it from an account it holds the key of, with the fix, which is one line (`accounts: 'remote'`). Opening a second connection to the same node, without the accounts, was rejected: it would work around a setting the user can correct. Accounts only Hardhat has the key of are Hardhat's to sign for, as before.
- **An impersonation lasts as long as the transactions it is for**: rocketh stops it after the last concurrent send of the account, so that another client of the node cannot go on sending as it. A node that has no way to stop keeps it. It is counted per connection and in this process, so two processes that rehearse on one node at the same moment, from the same account, can end each other's: one of them then stops with the node's error and can be run again.
- **What the user's account signs elsewhere is still real.** A script that signs a message itself (a permit) gets a real signature, which can be replayed like any other: refusing it would break scripts that need one. A `wallet` signer sends through its own provider, which rocketh does not decide for, so it is as before.
- **The published pre-signed transaction of a deterministic-deployment factory is still relayed**: it is not a signature of the user's account, and anyone may broadcast it already.
- **A fork that rocketh is not told about still gets signatures.** An environment of its own for a long-lived fork, or a `localhost` that points at `anvil --fork-url`, is an ordinary run. Such a node should be given a dev chain id, or its own keys.
