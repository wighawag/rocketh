# In Scaffold-ETH 2: the `yarn` commands

Read this when the project has `packages/hardhat/scripts/runHardhatDeployWithPK.ts`: it is the Hardhat flavor of Scaffold-ETH 2, which runs hardhat-deploy v2 behind its own `yarn` commands, run from the project's root ([Scaffold-ETH 2](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/)). The deploy scripts in `packages/hardhat/deploy/` and every rule of `SKILL.md` are unchanged; the commands, the network names and the variables are Scaffold-ETH 2's, and they replace the ones in `references/hardhat-deploy.md`.

## Deploying: `yarn deploy`, and the user's yes first

```bash
yarn deploy --network sepolia
yarn deploy --network sepolia --tags YourContract
```

- Write `--network <name>`, never `--network=<name>`: the wrapper refuses that form. Without `--network` it deploys to `HARDHAT_NETWORK` when that variable is set, else to `default`, so always name the network ([`yarn deploy`](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#yarn-deploy)).
- `yarn deploy` always passes `--skip-prompts`, so rocketh's own confirmation never runs. Before any `yarn deploy` other than `--network hardhat` (in memory), tell the user the network and its chain (`sepolia` is 11155111; `default` is the node on `127.0.0.1:8545`, `yarn chain` or `yarn fork`) and wait for their yes, as `SKILL.md` asks ("Running and re-running"). `--reset` deletes the records without asking: only when the user asked for it.
- On a network other than `default` and `hardhat`, the wrapper asks for the password of the encrypted deployer key. The password is a secret under the guardrail of `SKILL.md`: never ask for it, read it or type it. Once the user said yes, ask them to run the command in their terminal, and read its output afterwards. Never run `yarn account:reveal-pk`.
- For the same reason, an unsignable step throws instead of pausing: it is deferred, the deployment is not finished, and `SKILL.md` ("When rocketh cannot sign") says what to report and where to continue.

Do not deploy with `npx hardhat deploy`: it skips the wrapper, so the live networks fall back to Hardhat's first test account, whose key is public. Do not deploy with `npx rocketh` either: it skips Hardhat, its networks and the frontend step ([The frontend's contract file](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#the-frontends-contract-file)).

## The frontend's contract file

After every deployment, `yarn deploy` regenerates `packages/nextjs/contracts/deployedContracts.ts` from `deployments/`; the frontend reads its addresses and ABIs there. Never edit that file, and do not write it with `rocketh-export --ts`, whose format is not the one the frontend reads: run `yarn deploy` ([The frontend's contract file](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#the-frontends-contract-file)). A run that threw did not regenerate it; the run that finishes the deployment does.

A script with an `id` that returns `true` writes `deployments/<network>/.migrations.json`, which Scaffold-ETH 2's generator reads as a contract and fails on: every later `yarn deploy` then fails after its deployments landed, without regenerating the file ([A script that runs once breaks the frontend step](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#a-script-that-runs-once-breaks-the-frontend-step)). Prefer a `guard`. When a step genuinely has to run once, tell the user this before writing the script.

## Networks, keys and endpoints

The networks are those of `packages/hardhat/hardhat.config.ts`, in camelCase: `default`, `hardhat`, `mainnet`, `sepolia`, `optimism`, `optimismSepolia`, `base`, `baseSepolia`, `arbitrum`, `arbitrumSepolia`, `scroll`, `celo`, `celoSepolia`, `polygon`, `polygonAmoy`, `gnosis`, `chiado`, plus any the user added; read the file for the list. A missing network is added there, with `accounts: [deployerPrivateKey]` like the others ([Networks and keys](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#networks-and-keys)).

- The deployer's key is `DEPLOYER_PRIVATE_KEY_ENCRYPTED` in `packages/hardhat/.env`, written by `yarn generate` (a new key) or `yarn account:import` (an existing one). Both ask for a password, and `account:import` for the key: the user runs them. When `yarn deploy` stops because the key is missing, name these two commands.
- The endpoints read `ALCHEMY_API_KEY`, and verification reads `ETHERSCAN_API_KEY`; both fall back to shared, rate-limited keys. Name these variables to the user when one is needed.
- `ETH_NODE_URI_<network>` and `MNEMONIC_<network>` mean nothing here, and the kebab-case names of `references/hardhat-deploy.md` (`base-sepolia`) are not networks: it is `baseSepolia`.

## Verifying: `yarn verify`

```bash
yarn verify --network sepolia
yarn verify --network sepolia sourcify
```

It runs `rocketh-verify -e <network> etherscan`, or the explorer named after the network (`sourcify`, `blockscout`, `metadata`). The same `--network <name>` form; without it, it verifies `default` ([`yarn verify`](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#yarn-verify)).

## The finished check on a fork

`yarn deploy` cannot make the check of `SKILL.md`; the `rocketh` command can, from `packages/hardhat`, with no `environments` entry ([Checking that a live deployment is finished, on a fork](https://rocketh.dev/hardhat-deploy/scaffold-eth-2/#checking-that-a-live-deployment-is-finished-on-a-fork)). One change comes first: `rocketh/config.ts` declares `deployer: {default: 0}`, which on a fork node is the node's own test account, not the user's deployer, so the re-run would deploy from another address and never come back empty. Ask the user for the deployer's address (`yarn account` prints it), add it for that network (`deployer: {default: 0, sepolia: '0x…'}`), and tell them you did and that it must follow the key if they change it. Without that change, the check could not be made.

```bash
yarn compile
anvil --fork-url "$SEPOLIA_URL"
cd packages/hardhat
npx rocketh -e sepolia --is-fork --write-transactions ./fork-rerun.json --skip-prompts
```

`$SEPOLIA_URL` stands for the network's `url` in `hardhat.config.ts`. When it carries `ALCHEMY_API_KEY`, ask the user to start the fork node themselves. Use anvil, not `yarn fork`: that one forks mainnet only, reports chain 31337, and deletes `deployments/default`. The fork node takes port 8545, which `yarn chain` uses: one at a time. A script that calls `env.getHardhatConnection()` throws under the `rocketh` command; in such a project, tell the user the check could not be made.
