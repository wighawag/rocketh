---
'rocketh': patch
---

A mnemonic or a key of `localAccounts` whose environment variable is set to `SECRET`, as hardhat-deploy's network helpers allow (`MNEMONIC_sepolia=SECRET`), now stops the run with how to move the secret, instead of "is not a phrase of 12, 15, 18, 21 or 24 words". `localAccounts` does not follow that word: a variable that is not set is already looked up in Hardhat's keystore.
