# The `hardhat deploy` task

hardhat-deploy adds one task to Hardhat, `deploy`. It compiles your contracts, then runs the scripts of your `deploy` folder against the network you name, exactly as the `rocketh` command does, and records the deployments in `deployments/<network>/`.

```bash
npx hardhat deploy --network sepolia
npx hardhat deploy --network sepolia --tags GreetingsRegistry
npx hardhat deploy                  # Hardhat's in-memory network: a dry run, nothing kept
```

The network is Hardhat's global `--network` option, and it is also the rocketh environment: its name selects the deployment folder, the `accounts` and `data` entries, and `environments.<name>` in `rocketh/config.ts`. Its endpoint and its accounts come from `hardhat.config.ts`. Without `--network`, the task runs on Hardhat's default network. On an in-memory network (`type: 'edr-simulated'`, as the default one is) it saves nothing and asks nothing, which makes it a quick check that the scripts run.

## Options

From `packages/hardhat-deploy/src/index.ts` and `src/tasks/deploy.ts`:

| Option                              | Meaning                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--tags <list>`                     | Comma-separated tags: only scripts carrying one of them run, with their dependencies. See [Tags](/documentation/deploy-scripts/#tags-running-part-of-the-scripts).                                                                                                                                                                                                                             |
| `--reset`                           | Delete the network's deployment records first.                                                                                                                                                                                                                                                                                                                                                 |
| `--no-compile`                      | Do not compile before deploying (the watcher of the [development workflow](../development-workflow/) uses it, having just compiled).                                                                                                                                                                                                                                                           |
| `--default-build-profile <profile>` | The build profile the compilation uses (default `production`). Hardhat's global `--build-profile` overrides it.                                                                                                                                                                                                                                                                                |
| `--save-deployments <true\|false>`  | Save the records, or not. By default they are saved, except on an in-memory network (`true` writes them there) and on a fork (where `true` is an error).                                                                                                                                                                                                                                       |
| `--on-unknown-signer <policy>`      | `throw`, `ask` or `auto` (default): what to do with a transaction from an account rocketh cannot sign for. See [Unknown signers](/documentation/unknown-signers/).                                                                                                                                                                                                                             |
| `--skip-prompts`                    | Ask nothing: no confirmation, and `--on-unknown-signer throw`. Implied on a plain in-memory network, not on a `HARDHAT_FORK` run (see below).                                                                                                                                                                                                                                                  |
| `--gas-price <wei>`                 | Legacy gas price for every transaction whose call sets no fee option. See [Fees for a whole run](/documentation/environments/#fees-for-a-whole-run).                                                                                                                                                                                                                                           |
| `--max-fee-per-gas <wei>`           | EIP-1559 max fee, same rule. Cannot be combined with `--gas-price`.                                                                                                                                                                                                                                                                                                                            |
| `--max-priority-fee-per-gas <wei>`  | EIP-1559 priority fee, same rule. Cannot be combined with `--gas-price`.                                                                                                                                                                                                                                                                                                                       |
| `--export <paths>`                  | After a successful run that saved its deployments, export the network's deployments to these comma-separated paths (`.ts`, `.js` or `.json` picks the format), as `rocketh --export` does. Skipped on a fork, on an in-memory network and after a failed run. See [Exporting at the end of a deploy run](/documentation/exporting-and-verifying/#exporting-at-the-end-of-a-deploy-run-export). |
| `--named-exports`                   | Write the `--export` `.ts` / `.js` paths as one named export per deployment (refused with a `.json` path).                                                                                                                                                                                                                                                                                     |
| `--polling-interval <seconds>`      | How often to poll for a transaction, over the config's `defaultPollingInterval`.                                                                                                                                                                                                                                                                                                               |
| `--report-gas-used`                 | Print the gas used at the end.                                                                                                                                                                                                                                                                                                                                                                 |

The fee options are spelled as on the `rocketh` command. hardhat-deploy v1's `--gasprice`, `--maxfee` and `--priorityfee` are not accepted, since a Hardhat task option has no alias.

On a fork run (`HARDHAT_FORK`, see [Rehearse on a fork](/documentation/fork-runs/#through-hardhat-deploy-hardhat_fork)) nothing is written: a rehearsal must not write into the forked network's records. `--save-deployments true` there is an error, raised before compiling: to keep the deployments of a long-lived fork, deploy to it as a network of its own, without `HARDHAT_FORK` (see [Keeping the deployments of a long-lived fork](/documentation/fork-runs/#keeping-the-deployments-of-a-long-lived-fork)).

A fork run is not treated as an in-memory network either, although Hardhat builds the `HARDHAT_FORK` network as `edr-simulated`: the task does not imply `--skip-prompts` there. The fork rule of rocketh decides instead: Hardhat's fork confirms it is one (`hardhat_metadata` reports a `forkedNetwork`), so the run asks nothing by default, and `environments.<network>.whenForked.confirm: true` in `rocketh/config.ts` makes it ask (see [A fork run does not ask for confirmation](/documentation/fork-runs/#a-fork-run-does-not-ask-for-confirmation)). Since `--skip-prompts` is no longer implied, `--on-unknown-signer throw` is not either: the policy resolves as on any run, so a Safe step pauses for you when a terminal is attached. Pass `--skip-prompts` to get the previous behaviour.

## The same run with the `rocketh` command

The task and the command run the same executor, so a project can use either; only the Hardhat side differs:

| `hardhat deploy`                                                              | `rocketh`                                           |
| ----------------------------------------------------------------------------- | --------------------------------------------------- |
| `--network sepolia`                                                           | `-e sepolia`                                        |
| compiles first (`--no-compile` to skip)                                       | compiles nothing: compile first                     |
| accounts from the hardhat network                                             | accounts from the node, or from `rocketh/config.ts` |
| `HARDHAT_FORK=sepolia`                                                        | `-e sepolia --is-fork` against a node you started   |
| `--tags`, `--reset`, `--skip-prompts`, `--on-unknown-signer`, the fee options | the same                                            |
| `--export`, `--named-exports`                                                 | the same                                            |
| `--save-deployments true\|false`                                              | `--save-deployments` (set only)                     |
| `--report-gas-used` (off by default)                                          | gas reported by default, `--skip-gas-report`        |
| `--polling-interval`, `--default-build-profile`                               | not on the command line                             |
| not on the task                                                               | `--scripts`, `--deployments`, `--log-level`         |
| not on the task                                                               | `--write-transactions <file>`                       |

The task has no `--write-transactions`: to write a rehearsal's transactions to a file, run it with the `rocketh` command against a node you started, as the [Safe-owned project](/documentation/safe-owned-project/#4-rehearse-on-a-fork) does, or read `env.capturedTransactions` in a [`runAtTheEnd` script](/documentation/script-lifecycle/#the-batch-proposer-what-runattheend-is-really-for). Every option of the command is in [the CLI reference](/documentation/reference/cli/#rocketh).

## When a project wraps the task

Some projects deploy through a script of their own, a `deploy` entry in `package.json` that runs more than `hardhat deploy`: it may decrypt the deployer's key and hand it to Hardhat, regenerate a file the frontend reads after the deployment, or always pass `--skip-prompts`. In such a project the script is how it deploys. Running `hardhat deploy` or `rocketh` directly skips whatever the script adds, so a live network may fall back to another account, or the frontend keep the previous addresses. Read the script before deploying, run it rather than the bare command, and when it passes `--skip-prompts`, confirm the network and its chain yourself before running it, since rocketh will not ask.

## Other commands

Verifying, exporting and documenting are commands of their own (the export can also be written by the run itself, with `--export`), run after a deployment the same way whether it was deployed by the task or by `rocketh`: `rocketh-verify`, `rocketh-export` and `rocketh-doc`, see [Export, verify and document](/documentation/exporting-and-verifying/).
