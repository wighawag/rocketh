---
'rocketh': patch
'hardhat-deploy': patch
---

A named account given by index that cannot be resolved, because the node holds no keys, is now reported with `localAccounts` as the fix: declare the environment's accounts in `rocketh/config.ts`, with the secret as a configuration variable. The message says where the run looks the variable up. Under Hardhat, the accounts of the Hardhat network are still named as the other way.

The documentation and the `rocketh-deploy` skill present `localAccounts` as the way to configure the accounts of a live network, and keep `privateKey:` strings and signer protocols for one account with a signer of its own.
