# Scaffold-ETH 2

[Scaffold-ETH 2](https://github.com/scaffold-eth/scaffold-eth-2) is a starter kit for apps on Ethereum: contracts, and a Next.js frontend that reads them. Its Hardhat flavor deploys with hardhat-deploy v2 on rocketh: the deploy scripts in `packages/hardhat/deploy/` use `deployScript` from `packages/hardhat/rocketh/deploy.ts`, exactly as on the rest of this site ([AGENTS.md][se2-agents], [rocketh/deploy.ts][se2-rocketh-deploy]). What it adds is a set of `yarn` commands that wrap the Hardhat tasks: they decrypt the deployer's key, regenerate the frontend's contract file after every deployment, and pick the networks from its own `hardhat.config.ts`. Use those commands in such a project, not the `hardhat deploy` and `rocketh` command lines shown elsewhere here; this page says what each one does and what it changes about the rest of this documentation.

Every claim below is cited to the Scaffold-ETH 2 source at commit [`875d351`][se2-commit] of its `main` branch, which ships `hardhat-deploy` 2.4.0 and `rocketh` 0.26.4 ([package.json][se2-hardhat-package]). A project is recognised by `packages/hardhat/scripts/runHardhatDeployWithPK.ts`. The root `package.json` of the project forwards each command below to the `@se-2/hardhat` workspace ([package.json][se2-root-package]).

## The commands

| Command                                     | Runs                                                                                                                        | Use it to                                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `yarn chain`                                | `hardhat node --network hardhat`: a local node at `http://127.0.0.1:8545`, chain 31337                                      | run the local chain the `default` network talks to                                                                                                         |
| `yarn compile`                              | `hardhat compile`                                                                                                           | compile, which also writes the [typed artifacts](../typed-artifacts/)                                                                                      |
| `yarn deploy [--network <name>] [--tags …]` | `hardhat compile`, then `scripts/runHardhatDeployWithPK.ts` (below)                                                         | deploy, and regenerate the frontend's contract file                                                                                                        |
| `yarn verify --network <name> [<explorer>]` | `scripts/runVerify.ts`, which runs `rocketh-verify`                                                                         | verify the deployed contracts on a block explorer                                                                                                          |
| `yarn generate`, `yarn account:import`      | `scripts/generateAccount.ts`, `scripts/importAccount.ts`: write `DEPLOYER_PRIVATE_KEY_ENCRYPTED` to `packages/hardhat/.env` | create or import the deployer's key, encrypted with a password; they ask for the password (and `account:import` for the key), so the key's owner runs them |
| `yarn account`                              | `scripts/listAccount.ts`: asks the password, prints the deployer's address and its balance on each network                  | find the deployer's address                                                                                                                                |
| `yarn fork`                                 | deletes `deployments/default`, then a local Hardhat node forking mainnet                                                    | develop locally against mainnet's state                                                                                                                    |

All of these are scripts of [packages/hardhat/package.json][se2-hardhat-package].

## `yarn deploy`

`yarn deploy` compiles, then runs [runHardhatDeployWithPK.ts][se2-deploy-wrapper], which starts `hardhat deploy --no-compile --skip-prompts` with the arguments you gave it. So `--tags`, `--reset` and the other [options of the task](../deploy-task/#options) pass through: `yarn deploy --network sepolia --tags YourContract`.

**Name the network as `--network <name>`, never `--network=<name>`.** The wrapper refuses the second form. Without `--network`, the network is the one in the `HARDHAT_NETWORK` environment variable, else `default`, so name the network every time.

**On a live network the deployer is the encrypted key.** For any network other than `default` and `hardhat`, the wrapper needs `DEPLOYER_PRIVATE_KEY_ENCRYPTED` in `packages/hardhat/.env` (written by `yarn generate` or `yarn account:import`, it stops and names them when it is missing), asks for its password in the terminal, and hands the decrypted key to Hardhat in `__RUNTIME_DEPLOYER_PRIVATE_KEY`, which `hardhat.config.ts` puts in each live network's `accounts` ([hardhat.config.ts][se2-hardhat-config]). The password unlocks the key, so it is a secret like the key itself: the person deploying types it, and an agent asks the user to run a live `yarn deploy` in their own terminal rather than handling it. `yarn account:reveal-pk` prints the decrypted key; it has no place in a deployment.

**Nothing asks before the run.** The wrapper always passes `--skip-prompts`, so rocketh never shows its [confirmation of the environment and the chain](/documentation/reference/cli/#before-the-run-the-confirmation), and `--reset` deletes the network's records without asking (pass it only when that is what you want). Make sure of the network and its chain before typing the command: on `sepolia` it is chain 11155111, and `default` is whatever node listens on `127.0.0.1:8545` (`yarn chain`, or `yarn fork`). An agent therefore tells the user the network and its chain, and waits for their yes, before any `yarn deploy` other than `--network hardhat`, which runs in memory and touches no node. `--skip-prompts` also forces `--on-unknown-signer throw`: a step whose account rocketh cannot sign for (a Safe, a multisig) does not pause, it throws `UnknownSignerError`. That step did not happen, nothing after it did, and the deployment is not finished; see [In CI it does not hang, it throws](/documentation/unknown-signers/#in-ci-it-does-not-hang-it-throws) for the transaction it reports and how a re-run picks it up.

### The frontend's contract file

`hardhat.config.ts` overrides the `deploy` task: after the deployment it runs `generateTsAbis()`, which writes `packages/nextjs/contracts/deployedContracts.ts` from every folder of `deployments/` and from `artifacts/build-info/` ([hardhat.config.ts][se2-hardhat-config], [generateTsAbis.ts][se2-generate-ts-abis]). The frontend's hooks read their addresses and ABIs from that file ([AGENTS.md][se2-agents]). So:

- Do not edit `deployedContracts.ts` by hand: the next `yarn deploy` overwrites it.
- Do not deploy with `npx hardhat deploy`: it skips the wrapper, so nothing decrypts the key, and `hardhat.config.ts` falls back to Hardhat's first test account, whose key is public ([hardhat.config.ts][se2-hardhat-config]).
- Do not deploy with `npx rocketh` either: it runs without Hardhat, so the networks of `hardhat.config.ts` and the frontend step are both absent, and `rocketh/config.ts` declares no `environments` for it to run against ([rocketh/config.ts][se2-rocketh-config]).
- [`rocketh-export --ts`](/documentation/exporting-and-verifying/#exporting-deployments) does not replace the file: it writes its own format, while `deployedContracts.ts` has the shape `generateTsAbis.ts` gives it (contracts keyed by chain id, with `inheritedFunctions` and `deployedOnBlock`).

A deployment that throws stops before `generateTsAbis()`, so the file is regenerated by the run that finishes it.

### A script that runs once breaks the frontend step

A script with an `id` that returns `true` is recorded in `deployments/<network>/.migrations.json` ([A script that returns `true` is never run again](/documentation/script-lifecycle/#a-script-that-returns-true-is-never-run-again)). At the pinned commit `generateTsAbis.ts` reads every file of a `deployments/` folder whose name ends in `.json` as a contract, dotfiles included ([generateTsAbis.ts][se2-generate-ts-abis]): it takes `.migrations.json` for a contract with an empty name, fails to read it, and `yarn deploy` fails after its deployments landed, on that network and every later run, without regenerating `deployedContracts.ts`. Until `generateTsAbis.ts` skips dotfiles, prefer a [`guard`](/documentation/execute-guard/) to a run-once script in a Scaffold-ETH 2 project, and when a step genuinely has to run once, know that `yarn deploy`'s frontend step stops working with it.

## Networks and keys

The networks are the ones `hardhat.config.ts` declares, with camelCase names: `default` (`http://127.0.0.1:8545`, the node `yarn chain` serves), `hardhat` (in memory), `mainnet`, `sepolia`, `optimism`, `optimismSepolia`, `base`, `baseSepolia`, `arbitrum`, `arbitrumSepolia`, `scroll`, `celo`, `celoSepolia`, `polygon`, `polygonAmoy`, `gnosis` and `chiado` ([hardhat.config.ts][se2-hardhat-config]). A network that is not there is added to that file, with `accounts: [deployerPrivateKey]` like the others, and to `packages/nextjs/scaffold.config.ts` for the frontend ([AGENTS.md][se2-agents]).

The Alchemy endpoints read `ALCHEMY_API_KEY`, and fall back to a shared, rate-limited key when it is unset; the others are public endpoints written in the file ([hardhat.config.ts][se2-hardhat-config]). The file does not use hardhat-deploy's [network helpers](../networks/), so `ETH_NODE_URI_<network>` and `MNEMONIC_<network>` mean nothing in such a project, and `--network base-sepolia` is not a network: it is `baseSepolia`.

`rocketh/config.ts` declares one account, `deployer: {default: 0}`: the first account of the network, which on a live network is the decrypted key above and on `default` is the local node's first account ([rocketh/config.ts][se2-rocketh-config], [What a definition can be](/documentation/named-accounts/#what-a-definition-can-be)). It declares no `environments`.

## `yarn verify`

`yarn verify --network <name>` runs [runVerify.ts][se2-verify], which calls `rocketh-verify -e <name> etherscan`; name another explorer after the network to use it instead (`yarn verify --network sepolia sourcify`; also `blockscout` and `metadata`). Like `yarn deploy`, it refuses `--network=<name>`. Without `--network` it verifies `default`, whatever `HARDHAT_NETWORK` says. It reads `ETHERSCAN_API_KEY` and, when it is unset, uses a shared rate-limited key and says so. What `rocketh-verify` does is in [Contract Verification](/documentation/exporting-and-verifying/#contract-verification).

## Checking that a live deployment is finished, on a fork

A live deployment is finished when re-running its scripts on a fork of the network sends nothing. `yarn deploy` cannot make that check: it has no fork mode, and `hardhat deploy` has no `--write-transactions` ([The same run with the `rocketh` command](../deploy-task/#the-same-run-with-the-rocketh-command)). The `rocketh` command can, from `packages/hardhat`, where `@rocketh/node` installs it ([package.json][se2-hardhat-package]). It needs no `environments` entry: with `--is-fork` it asks the node which chain it is ([From the command line: `--is-fork`](/documentation/fork-runs/#from-the-command-line---is-fork)). It does need one line in `rocketh/config.ts` first, because `deployer: {default: 0}` is the first account of whatever node the run talks to, and on a fork node that is the node's own test account, not your deployer: the rehearsal would deploy from another address, and the template's own script, which passes the deployer to the constructor, would deploy again ([00_deploy_your_contract.ts][se2-example-deploy]). Declare the deployer's address for that network, as `yarn account` prints it; without this line the check cannot be made:

```typescript
accounts: {
	deployer: {default: 0, sepolia: '0x…'}, // the address `yarn account` prints
},
```

On the live network the deployer is still the decrypted key, since that is the account Hardhat holds for that address; on a fork rocketh [impersonates](/documentation/fork-runs/#impersonation-is-on-by-default) it. If the deployer's key is ever replaced, update the address too: until then a live run cannot sign as `deployer` and throws.

Then start a fork node and re-run against it:

```bash
yarn compile
anvil --fork-url https://sepolia.example/rpc   # the network's url in hardhat.config.ts
cd packages/hardhat
npx rocketh -e sepolia --is-fork --write-transactions ./fork-rerun.json --skip-prompts
```

`fork-rerun.json` holding `[]` means the deployment is finished; anything it lists is a step still to do. The run reads `deployments/sepolia`, writes nothing back, and sends nothing to the live network ([A fork does not save](/documentation/fork-runs/#a-fork-does-not-save-and-you-do-not-have-to-remember-that)). Some points specific to Scaffold-ETH 2:

- anvil reports the forked network's chain id, so the rehearsal takes that chain's settings with nothing declared. `yarn fork` is not a substitute: it forks mainnet only, it is a Hardhat node, which reports 31337 (so a rehearsal against it needs `environments: {mainnet: {chain: 1}}`, see [the condition](/documentation/fork-runs/#what-a-fork-run-inherits-and-the-one-condition)), and it deletes `deployments/default` when it starts.
- The fork node listens on `127.0.0.1:8545`, the port of `yarn chain`: stop one before starting the other.
- The endpoint is the network's `url` in `hardhat.config.ts`. For the Alchemy ones it carries `ALCHEMY_API_KEY`, so whoever holds that key starts the fork node.
- `rocketh` compiles nothing, hence `yarn compile` first ([The same run with the `rocketh` command](../deploy-task/#the-same-run-with-the-rocketh-command)).
- A script that calls `env.getHardhatConnection()` throws under the `rocketh` command ([Requiring Hardhat](../scripts/#requiring-hardhat-envgethardhatconnection)); in such a project the check cannot be made this way.

## Agents in a Scaffold-ETH 2 project

Its `AGENTS.md` already says that the deploy scripts are hardhat-deploy v2 with rocketh and that `yarn deploy --tags <tag>` deploys one of them, and the project ships a set of skills for general Ethereum work, listed in `skills-lock.json` ([AGENTS.md][se2-agents], [skills-lock.json][se2-skills-lock]). Guidance for agents that is specific to Scaffold-ETH 2 belongs with those. The [rocketh skills](/documentation/agent-skills/) cover rocketh and hardhat-deploy in general, and their `rocketh-deploy` skill tells the agent to use a project's own deploy script when it has one ([When a project wraps the task](../deploy-task/#when-a-project-wraps-the-task)), which here is `yarn deploy`.

[se2-commit]: https://github.com/scaffold-eth/scaffold-eth-2/tree/875d3512576b04cb1a2debaba6530181ceafbd98
[se2-root-package]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/package.json
[se2-hardhat-package]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/package.json
[se2-deploy-wrapper]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/scripts/runHardhatDeployWithPK.ts
[se2-verify]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/scripts/runVerify.ts
[se2-generate-ts-abis]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/scripts/generateTsAbis.ts
[se2-hardhat-config]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/hardhat.config.ts.template.mjs
[se2-rocketh-config]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/rocketh/config.ts
[se2-rocketh-deploy]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/solidity-frameworks/hardhat/packages/hardhat/rocketh/deploy.ts
[se2-example-deploy]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/example-contracts/hardhat/packages/hardhat/deploy/00_deploy_your_contract.ts
[se2-agents]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/base/AGENTS.md.template.mjs
[se2-skills-lock]: https://github.com/scaffold-eth/scaffold-eth-2/blob/875d3512576b04cb1a2debaba6530181ceafbd98/templates/base/skills-lock.json
