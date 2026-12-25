# CLI

Every command rocketh ships, with all its options. Each section names the file it mirrors, so a change to a command can be checked against this page.

All of them read `rocketh/config.ts` (or `rocketh.ts`) from the current directory. `rocketh`, `rocketh-verify` and `rocketh-forge` load `.env` and `.env.local` first, so an endpoint or an API key can live there.

## `rocketh`

From `@rocketh/node` (`packages/rocketh-node/src/cli-options.ts`). Runs the deploy scripts against an environment and records the deployments.

```bash
npx rocketh -e sepolia
npx rocketh -e sepolia --tags Token
npx rocketh -e mainnet --is-fork --write-transactions ./batch.json
```

| Option                                                     | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-e, --environment <name>`                                 | Required. The environment to deploy to (see [Environments and chains](../../environments/)). `memory` [needs no node](../../in-process-chain/).                                                                                                                                                                                                                                                                                                                         |
| `-t, --tags <list>`                                        | Comma-separated tags: only scripts carrying one of them run, with their dependencies. Spaces around commas are ignored; empty means all.                                                                                                                                                                                                                                                                                                                                |
| `-s, --scripts <folder>`                                   | The folder of deploy scripts, instead of `scripts` in the config (default `deploy`).                                                                                                                                                                                                                                                                                                                                                                                    |
| `-d, --deployments <folder>`                               | The folder of deployment records, instead of `deployments` in the config (default `deployments`).                                                                                                                                                                                                                                                                                                                                                                       |
| `--reset`                                                  | Delete the environment's deployment records first (refused on a fork).                                                                                                                                                                                                                                                                                                                                                                                                  |
| `--save-deployments`                                       | Save the records. They are saved by default, except by a `memory` run on [its own chain](../../in-process-chain/), and except on a fork, where nothing is saved and this flag is an error.                                                                                                                                                                                                                                                                              |
| `--is-fork`                                                | The node is a fork of the environment named by `-e`: read its records, write none, impersonate. Refused when the node does not confirm it is a fork. See [Rehearse on a fork](../../fork-runs/).                                                                                                                                                                                                                                                                        |
| `--write-transactions <file>`                              | Write the transactions the run broadcast, in order, as JSON. Only when the run succeeds. See [Captured transactions](../../captured-transactions/).                                                                                                                                                                                                                                                                                                                     |
| `--export <paths>`                                         | After a successful run that saved its deployments, export this environment's deployments to these comma-separated paths, as `rocketh-export --out` does (`.ts`, `.js` or `.json` picks the format). Skipped on a fork, an in-memory run, a failed run. See [Exporting at the end of a deploy run](../../exporting-and-verifying/#exporting-at-the-end-of-a-deploy-run-export).                                                                                          |
| `--export-all <paths>`                                     | After a successful run that saved its deployments, export every environment's deployments into one file keyed by chain id then environment name, as `rocketh-export --all --out` does (object forms only). Same skips as `--export`; both can be given. Both add to the `export` entries of the config, never replace them. See [Every environment at the end of a deploy run](../../exporting-and-verifying/#every-environment-at-the-end-of-a-deploy-run-export-all). |
| `--named-exports`                                          | Write the `--export` `.ts` / `.js` paths as one named export per deployment (refused with a `.json` path, and whenever `--export-all` is given).                                                                                                                                                                                                                                                                                                                        |
| `--on-unknown-signer <policy>`                             | `throw`, `ask` or `auto` (default `auto`): what to do with a transaction from an account rocketh cannot sign for. See [Unknown signers](../../unknown-signers/).                                                                                                                                                                                                                                                                                                        |
| `--skip-prompts`                                           | Ask nothing: no confirmation, and `--on-unknown-signer throw`. The one exception is the password of [Hardhat's keystore](../configuration/#hardhat-keystore), when the run needs a secret from it.                                                                                                                                                                                                                                                                      |
| `--gas-price <wei>` (alias `--gasprice`)                   | Legacy gas price for every transaction whose call sets no fee option. See [Fees for a whole run](../../environments/#fees-for-a-whole-run).                                                                                                                                                                                                                                                                                                                             |
| `--max-fee-per-gas <wei>` (alias `--maxfee`)               | EIP-1559 max fee, same rule. Cannot be combined with `--gas-price`.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `--max-priority-fee-per-gas <wei>` (alias `--priorityfee`) | EIP-1559 priority fee, same rule. Cannot be combined with `--gas-price`.                                                                                                                                                                                                                                                                                                                                                                                                |
| `--skip-gas-report`                                        | Do not print the gas used at the end.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `--log-events`                                             | Print the events of each transaction, by name, with their arguments.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `--log-level <level>`                                      | `error`, `warn`, `info` (default), `debug`, `trace`, or 1 to 5.                                                                                                                                                                                                                                                                                                                                                                                                         |

A value the command cannot accept (an unknown policy, a fee that is not decimal digits, an empty `--write-transactions` path, an `--export` or `--export-all` path that is not `.ts`, `.js` or `.json`, `--named-exports` with a `.json` path, without `--export` or with `--export-all`, `--save-deployments` with `--is-fork`) is refused before anything runs, with a message and exit code 1. So is a named account that cannot be resolved, a run with `--is-fork` whose [node does not confirm it is a fork](../../fork-runs/#the-node-has-to-confirm-it-is-a-fork), and an `--export` or `--export-all` that failed after the deployment succeeded (the message names the path and says the deployment was saved). A transaction the node refuses (the deployer has no funds, say) or a node that cannot be reached stops the run with the node's message and its code, the endpoint redacted, and exit code 1 too.

### Before the run: the confirmation

On a live chain, unless `--skip-prompts` is given, the run first prints the environment, its chain and its tags, then the current range of gas prices, and asks whether to proceed; with `--reset` it asks first whether to delete the environment's deployment records (`packages/rocketh/src/executor/index.ts`).

A local dev chain asks neither question: a node reporting 31337, 1337 or an id of the [local dev range](../../environments/#a-dev-chain-id-that-changes-on-each-start) that `chains` does not describe is your own machine, so `rocketh -e localhost` and `rocketh -e localhost --reset` go ahead without asking. To get the questions back on such a node (a long-running one whose state you care about), set `confirm: true` on its chain, `chains[31337]` (which also covers a fresh id of the range during a dev run), or `confirm: {reset: true}` to be asked only before `--reset`. `confirm: false` on any other chain stops it asking there. See [Asking before a run: `confirm`](../../environments/#asking-before-a-run-confirm). A fork run (`--is-fork`) does not read `confirm`: it asks nothing, unless `whenForked.confirm` says otherwise. That its node is a fork is not a question: a node that does not confirm it is [refused](../../fork-runs/#the-node-has-to-confirm-it-is-a-fork), with `--skip-prompts` or without. See [A fork run does not ask for confirmation](../../fork-runs/#a-fork-run-does-not-ask-for-confirmation).

`hardhat deploy` asks the same questions, except on a plain in-memory network (`type: 'edr-simulated'`, Hardhat's default network), where it asks nothing and forces `--on-unknown-signer throw`, as `--skip-prompts` does (`packages/hardhat-deploy/src/tasks/deploy.ts`). A `HARDHAT_FORK` run is not treated as in-memory, although Hardhat builds its network as `edr-simulated`: the fork rule above decides, and the unknown-signer policy resolves as on any run. With no terminal on stdin there is nobody to answer, so the run stops with an error that repeats the question and names `--skip-prompts`, rather than guessing an answer (`packages/rocketh-node/src/environment/prompt.ts`). `--skip-prompts` skips every one of these questions, whatever `confirm` says, so `--reset` with it deletes the records without asking. Only `--skip-prompts` also forces `--on-unknown-signer throw`: a chain that does not ask (a dev chain, `confirm: false`) still pauses for an account rocketh cannot sign for when a terminal is attached.

## `rocketh keystore` {#rocketh-keystore}

From `@rocketh/node` (`packages/rocketh-node/src/keystore-cli.ts`). Stores the secrets that [`configVariable('<name>')`](../configuration/#configuration-variables) names, encrypted, in [Hardhat's keystore](../configuration/#hardhat-keystore), with no Hardhat in the project. The commands are named and behave as `npx hardhat keystore`'s, on the same files.

```bash
npx rocketh keystore set DEPLOYER_MNEMONIC
npx rocketh keystore list
npx rocketh keystore delete DEPLOYER_MNEMONIC
npx rocketh keystore path
```

| Command         | Meaning                                                                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `set <name>`    | Ask for a secret and store it. Creates the keystore the first time, and asks you to choose its password. A name that already exists is refused, unless `--force`. |
| `list`          | Print the names, without asking for the password.                                                                                                                 |
| `delete <name>` | Delete a secret. A name that is not there is an error, unless `--force`.                                                                                          |
| `path`          | Print where the keystore is.                                                                                                                                      |

`--dev`, on each of them, is for the development keystore, which asks for no password: it is kept in a file next to it, so use it only for keys that hold nothing of value.

- **A password or a secret is only ever typed**, at a prompt that shows nothing. One given as an argument is refused, and without a terminal `set` and `delete` stop and say so (`delete --dev` needs none). There is no command that shows a stored secret.
- **Paste it as one line of plain text.** More than one line, a control character, a terminal escape sequence (such as the markers of a bracketed paste) or an emoji is refused and nothing is written, because the prompt could store another text than the one you pasted. One line break at the end is fine: it is the Enter key.
- **The keystore is shared by all your projects**, so nothing is written unless the password is right and the file is intact, and it is replaced in one step: a failure leaves the previous one. When it is a symbolic link, the file it points to is the one replaced (Hardhat's own command replaces the link).
- **A name** has letters, digits and `_`, at most 64, and does not start with a digit.
- **An environment named `keystore`** is still deployed to with `rocketh -e keystore`: the command is `keystore` as the first word only.

## `hardhat deploy`

From hardhat-deploy (`packages/hardhat-deploy/src/index.ts`). The same run through Hardhat: it compiles first, takes the network (and so the environment) from `--network`, and the accounts from the environment's [`localAccounts`](../configuration/#local-accounts), else from the hardhat network. Its options, how they map to the `rocketh` command, and what it does not have are on [The `hardhat deploy` task](/hardhat-deploy/deploy-task/).

```bash
npx hardhat deploy --network sepolia --tags Token
```

## `rocketh-verify`

From `@rocketh/verifier` (`packages/rocketh-verifier/src/cli.ts`). Submits the source of every deployment of an environment (or of those `--names` lists) to a block explorer. `-e` comes before the explorer.

```bash
npx rocketh-verify -e sepolia etherscan
npx rocketh-verify -e sepolia sourcify
npx rocketh-verify -e sepolia blockscout
npx rocketh-verify -e sepolia metadata --out ./metadata
```

| Option                       | Meaning                                                |
| ---------------------------- | ------------------------------------------------------ |
| `-e, --environment <name>`   | Required. The environment whose deployments to verify. |
| `-d, --deployments <folder>` | The folder of deployment records.                      |

`etherscan` reads the API key from `ETHERSCAN_API_KEY` and uses Etherscan's V2 API (`https://api.etherscan.io/v2/api`) with the environment's chain id, so one key covers every chain that API supports:

| Option                | Meaning                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| `--endpoint <url>`    | another Etherscan-compatible API                                       |
| `--license <id>`      | the source license to declare (an SPDX id such as `MIT`)               |
| `--force-license`     | force the license given with `--license`                               |
| `--min-interval <ms>` | minimum time between requests (default 350, `0` for none)              |
| `--fix-mispell`       | use the corrected spelling of a form field some explorers expect       |
| `--names <list>`      | comma-separated names of the deployments to verify (all by default)    |
| `--no-proxy-marking`  | do not mark a verified `<name>_Proxy` as a proxy of its implementation |

A rate-limited request is retried, and so is a submission for a contract Etherscan has not indexed yet, a bounded number of times. A proxy's `<name>` record (at the proxy's address, with the implementation's ABI) is never submitted, and a verified `<name>_Proxy` is marked as a proxy of the implementation that record names (unless `--no-proxy-marking`). A `--names` list that names nothing is refused. See [Contract verification](../../exporting-and-verifying/#contract-verification).

`sourcify` (default `https://sourcify.dev/server`) and `blockscout` (a default API is known for Ethereum, Sepolia, Optimism, Base, Gnosis and others) take `--endpoint <url>`, `--min-interval <ms>` and `--names <list>`. `metadata` writes each deployment's metadata into `--out <folder>` (default `_metadata`), for verifying by hand.

## `rocketh-export`

From `@rocketh/export` (`packages/rocketh-export/src/cli.ts`). Writes an environment's deployments (or, with `--all`, every environment's) as one file for a frontend, and the exports declared in the config (unless `--only`). See [Exporting deployments](../../exporting-and-verifying/#exporting-deployments).

```bash
npx rocketh-export -e sepolia --out ./src/contracts.ts
npx rocketh-export -e sepolia   # only the config's `export` entries, as a deploy to sepolia writes them
```

| Option                       | Meaning                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-e, --environment <name>`   | The environment to export. Required with an output flag unless `--all` is given; refused with it. For the configured exports, the environment their `format` functions are written for (optional).                                                                                                                                                       |
| `--all`                      | Export every environment under the deployments folder into one file, keyed by chain id then environment name; dotfiles and folders with no deployment are skipped. Object forms only: `--named-exports`, `--tsm` and `--jsm` are refused with it. See [Every environment in one file](../../exporting-and-verifying/#every-environment-in-one-file-all). |
| `--only`                     | Write only the output flags' files, not the exports declared in the config. Refused without an output flag.                                                                                                                                                                                                                                              |
| `-d, --deployments <folder>` | The folder of deployment records.                                                                                                                                                                                                                                                                                                                        |
| `--out <paths>`              | Files to write (comma-separated); the extension picks the format: `.ts` a default-exported object `as const`, `.js` the same as JavaScript with a `.d.ts`, `.json` plain JSON. Any other extension is refused.                                                                                                                                           |
| `--named-exports`            | Write the `--out` paths as modules with one named export per deployment (names must be valid identifiers). Refused with a `.json` path, and without `--out`.                                                                                                                                                                                             |
| `--ts <paths>`               | Same as `--out` with `.ts` paths: one default-exported object.                                                                                                                                                                                                                                                                                           |
| `--js <paths>`               | Same as `--out` with `.js` paths.                                                                                                                                                                                                                                                                                                                        |
| `--json <paths>`             | Same as `--out` with `.json` paths.                                                                                                                                                                                                                                                                                                                      |
| `--tsm <paths>`              | Same as `--out` with `.ts` paths and `--named-exports`.                                                                                                                                                                                                                                                                                                  |
| `--jsm <paths>`              | Same as `--out` with `.js` paths and `--named-exports`.                                                                                                                                                                                                                                                                                                  |
| `-b, --bytecode`             | Include the bytecode.                                                                                                                                                                                                                                                                                                                                    |
| `--verify`                   | Check the chain id and that every address has code before writing (needs the RPC). With `--all`, each environment against its own chain.                                                                                                                                                                                                                 |
| `--dev-chain-name <name>`    | The name to export a dev chain under, as given, for a dev folder recorded with an id in the local dev range; other exports keep their name. An empty or blank name is refused.                                                                                                                                                                           |

With an output flag, exactly one of `-e` and `--all` is required; at least one output is required unless the config declares `export` entries (see below). An environment with no deployments (with `--all`, no environment holding one) fails rather than writing an empty file. Every refusal (no output, a bad `--out` path, a deployment name that cannot be a named export) exits 1 with a message on stderr and writes nothing.

With at least one `export` entry in the config, the command also writes every configured export, byte for byte what the end of a deploy run writes, `format` functions included (handed the `-e` environment, or none): the output flags add to them, `--only` leaves them out, and with no output flag the configured exports are all it writes (no `-e` or `--all` needed; `--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` are then refused, each entry declaring its own). `--verify` checks the chain before anything is written (for the configured exports, only the `-e` environment when one is given, else every environment); a `format` may return `undefined` to leave its file as it is. All or nothing: one file that cannot be written writes nothing. See [Writing the configured exports without deploying](../../exporting-and-verifying/#writing-the-configured-exports-without-deploying).

## `rocketh-forge`

From `@rocketh/forge` (`packages/rocketh-forge/src/cli.ts`). Foundry support, in two subcommands. Each subcommand also takes its options from the project's `package.json`, under `"rocketh-forge"` (`{"artifacts": {"mode": "typescript"}}`); the command line wins. See [Use rocketh with Foundry](../../foundry/) and the [package README](https://github.com/wighawag/rocketh/tree/main/packages/rocketh-forge#readme).

### `rocketh-forge artifacts`

Generates typed artifacts from forge's `out/`, the same module hardhat-deploy generates for Hardhat. Run it after `forge build`.

```bash
npx rocketh-forge artifacts
```

| Option              | Meaning                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `--root <folder>`   | The project root, holding `foundry.toml` (default: the current folder).                           |
| `--out <folder>`    | forge's output folder (default: `foundry.toml`'s `out`, else `out`).                              |
| `--src <folder>`    | The sources' folder (default: `foundry.toml`'s `src`, else `src`).                                |
| `--sources <paths>` | Folders or files whose contracts are generated, instead of `src` (repeatable or comma-separated). |
| `--output <folder>` | Where to write (default `generated`).                                                             |
| `--mode <mode>`     | `javascript` (the default) or `typescript`.                                                       |

### `rocketh-forge solidity`

Runs the deploy scripts on a fresh anvil (chain 31337) to make the fixture `forge test` reads, and generates the Solidity a forge test or script reads deployments through (`deployer.Counter()`). `ROCKETH_ENVIRONMENT` selects the environment a test or script reads (`fixture` for the fixture); without it, the fixture on chain 31337, else the environment whose records were made on the current chain. A `forge script` that broadcasts to a local node on chain 31337 has to set it. On a fresh clone, run `forge build --skip test --skip script` and `rocketh-forge artifacts` before it, since tests and scripts import the files it generates.

```bash
npx rocketh-forge solidity
```

`forge coverage` lists the generated files in its table; `forge coverage --no-match-coverage generated` leaves them out. On a live network, `forge script --broadcast` takes each gas limit from forge's local simulation, which can be too low (in one observation on Sepolia, a transaction failed out of gas): pass `--skip-simulation` for forge to ask the node, or raise forge's estimate with `--gas-estimate-multiplier`. Deploys made by `rocketh` ask the node and are not affected.

| Option                      | Meaning                                                                                                                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--root <folder>`           | The project root, holding `foundry.toml` and the rocketh config (default: the current folder).                                                                                                                                                |
| `--out <folder>`            | forge's output folder.                                                                                                                                                                                                                        |
| `--output <folder>`         | Where to write (default `generated/solidity`).                                                                                                                                                                                                |
| `--deployments <folder>`    | The folder of the environments' records (default `deployments`).                                                                                                                                                                              |
| `-e, --environments <list>` | Only these environments' records, and only these are selected by chain (default: every environment, listed at test time).                                                                                                                     |
| `--solc <version>`          | The solc version `Deployments.g.sol` is compiled by; a deployed contract compiled by another is returned as an interface (default: `foundry.toml`'s `solc` in its active profile, else the version most deployed contracts were compiled by). |
| `--no-fixture`              | Do not run the deploy scripts; read saved records only.                                                                                                                                                                                       |
| `--anvil <path>`            | The anvil executable the fixture is made on.                                                                                                                                                                                                  |
| `--verbose`                 | Print the deployment's progress while the fixture is made.                                                                                                                                                                                    |

## `rocketh-doc`

From `@rocketh/doc` (`packages/rocketh-doc/src/cli.ts`). Generates documentation from the deployments' ABIs and NatSpec. See [Generating documentation](../../exporting-and-verifying/#generating-documentation).

```bash
npx rocketh-doc -e sepolia -o ./docs/contracts --except-suffix _Implementation,_Proxy
```

| Option                       | Meaning                                                                |
| ---------------------------- | ---------------------------------------------------------------------- |
| `-e, --environment <name>`   | Required. The environment to document.                                 |
| `-d, --deployments <folder>` | The folder of deployment records.                                      |
| `-o, --output <folder>`      | Where to write the documentation.                                      |
| `-t, --template <file>`      | Your own Handlebars template.                                          |
| `--except-suffix <list>`     | Comma-separated suffixes of deployment names to leave out (one value). |

## `hardhat-deploy init`

From hardhat-deploy (`packages/hardhat-deploy/src/cli.ts`). Creates a new Hardhat project with hardhat-deploy, rocketh and a test, ready to compile and deploy.

```bash
npx hardhat-deploy init my-project --install
```

| Argument or option | Meaning                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `[folder]`         | The folder to create the project in. It must be empty or not exist. Without it, the command asks for one. |
| `--install`        | Install the dependencies with pnpm. Without a folder argument, the command asks instead.                  |

It refuses a folder that is not empty. The project's `package.json` takes the folder's name, and depends on the hardhat-deploy version that created it (as a caret range).
