---
'hardhat-deploy': minor
'rocketh': minor
'@rocketh/core': minor
---

`localAccounts` works under Hardhat, in `hardhat deploy` and `loadEnvironmentFromHardhat`: an environment that declares them signs with them, whatever `accounts` the Hardhat network configures. With none declared, the Hardhat network's accounts are used as before. A `HARDHAT_FORK` run inherits those of the network it forks, and `whenForked: {localAccounts: null}` goes back to the fork network's accounts.

A configuration variable in `localAccounts` is looked up as Hardhat looks up its own: the environment variable of that name, else the project's plugins. With `hardhat-keystore`, `npx hardhat keystore set DEPLOYER_MNEMONIC` is all `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}` needs, and one run asks for the password at most once.

An account given by index that cannot be resolved is reported with the fix for where the index comes from: `localAccounts` when it is declared, the Hardhat network otherwise. `formatUnresolvableAccountsMessage` takes `nodeAccountsName` and `configurationVariableSource` for an entry point to word it.

When the Hardhat network configures other accounts than the declared ones, a notice says that they are not used, naming that network. A run started another way says "the node's own accounts"; `nodeAccountsName` in the run parameters is what an entry point calls them.
