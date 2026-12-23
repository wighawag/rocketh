---
'rocketh': minor
'@rocketh/core': minor
'@rocketh/node': minor
---

A mnemonic, its passphrase or a private key in `localAccounts` can be a configuration variable, as in Hardhat: `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}`. The secret is looked up by name, only when a run on that environment has an account given by index, and once per run. `rocketh` exports `configVariable` (with Hardhat's optional format), and the one from `hardhat/config` is accepted as it is. A key is accepted as Hardhat accepts it, without its `0x` or with blanks around it.

The runtime does the lookup, through `resolveConfigurationVariable` in the run parameters. `@rocketh/node`, and so the `rocketh` command, reads the environment variable of that name. A variable that is not found, or a runtime that looks up none (a browser), is reported in the same `UnresolvableAccountsError` as the other accounts, by the variable's name and never its value; `UnresolvableAccountReason` gains `configuration-variable-not-found` and `configuration-variable-unreadable`.

Only `localAccounts` takes one. `accounts: {deployer: configVariable('DEPLOYER_KEY')}` type-checks, as a per-network map would, so it is refused by name with `localAccounts` as the fix (the reason `configuration-variable-as-account`).

The error of a signer protocol that quotes a URL with the key in it no longer shows the rest of that URL.
