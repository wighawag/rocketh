---
'@rocketh/node': minor
'@rocketh/core': minor
'rocketh': minor
---

The `rocketh` command finds a configuration variable of `localAccounts` in Hardhat's keystore, with no Hardhat in the project: a secret stored with `npx hardhat keystore set DEPLOYER_MNEMONIC` serves `rocketh`, `rocketh-forge solidity` and `loadEnvironmentFromFiles` as it serves `hardhat deploy`. The order is Hardhat's: the environment variable, then the development keystore, then the production one, whose password is asked for on the terminal, hidden, at most once per run and only when a needed variable is in it. No keystore is read on CI.

A wrong password, a keystore that was changed, one of another version than `hardhat-v3-keystore-1`, a symbolic link to no keystore, a home folder that is not an absolute path, and a password needed without a terminal are reported in `UnresolvableAccountsError`, never with the password or the secret. After a wrong password the message says to run again. `--skip-prompts` still asks for that password, as `hardhat deploy --skip-prompts` does.

`PromptExecutor` gains an optional `promptSecret`, which asks for a text without showing it. `@rocketh/node` now depends on `@noble/ciphers`, loaded only to decrypt a keystore's secret.
