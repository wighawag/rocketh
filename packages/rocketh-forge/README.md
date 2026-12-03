# @rocketh/forge

Foundry support for rocketh, through the `rocketh-forge` command:

- `rocketh-forge artifacts`: typed artifacts from forge's `out/`, the same module hardhat-deploy generates for a Hardhat project (`artifacts.Counter`, typed `as const`), so a deploy script's constructor arguments and calls are checked against the ABI.
- `rocketh-forge solidity`: Solidity that lets `forge test` and `forge script` read what rocketh deployed, by name and typed (`deployer.Counter()` returns a `Counter`), with a fixture for `forge test` made by running your deploy scripts on a fresh chain.

Deploy scripts stay TypeScript, run by rocketh; the Solidity side reads deployments and never makes them.

## Installation

```bash
pnpm add -D @rocketh/forge
# or
npm install --save-dev @rocketh/forge
```

`rocketh` and `@rocketh/node` are peer dependencies. Making the fixture needs `anvil` (Foundry) on the `PATH`.

## Typed artifacts

```bash
forge build
npx rocketh-forge artifacts
```

It reads `foundry.toml` (its active profile, `FOUNDRY_PROFILE`, else `default`) for `src` and `out`, and writes `generated/artifacts/` and `generated/abis/` for every contract of `src/`: test (`.t.sol`) and script (`.s.sol`) contracts and the library folders (`lib/`, forge-std) are left out. Two contracts of the same name are exported under their full names (`src_Counter_sol_Counter`); every artifact keeps the solc metadata and its source path.

```typescript
// rocketh/deploy.ts
export * as artifacts from '../generated/artifacts/index.js';
```

| Option              | Meaning                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------ |
| `--root <folder>`   | The project root, holding `foundry.toml` (default: the current folder).                          |
| `--out <folder>`    | forge's output folder (default: `foundry.toml`'s `out`, else `out`).                             |
| `--src <folder>`    | The sources' folder (default: `foundry.toml`'s `src`, else `src`).                               |
| `--sources <paths>` | Folders or files whose contracts are generated, instead of `src` (for a proxy from `lib/`, say). |
| `--output <folder>` | Where to write (default `generated`).                                                            |
| `--mode <mode>`     | `javascript` (`.js` with `.d.ts`, the default, as hardhat-deploy) or `typescript`.               |

### Verification needs the sources in the metadata

Set `use_literal_content = true` in `foundry.toml` before you deploy: forge's solc metadata otherwise lists each source by hash and URL only, rocketh records that metadata with each deployment, and `rocketh-verify` cannot verify a deployment whose metadata lacks its sources. A deployment keeps the metadata it was made with (rocketh reuses it while its bytecode is unchanged), so setting it afterwards helps only new deployments. `rocketh-forge artifacts` warns when the metadata has no source content.

```toml
[profile.default]
use_literal_content = true
```

## Deployments in Solidity

```bash
forge build --skip test --skip script   # tests and scripts import the generated Solidity, which does not exist yet
npx rocketh-forge artifacts
npx rocketh-forge solidity
forge test
```

`rocketh-forge solidity` runs your deploy scripts on a fresh anvil (chain 31337), takes the resulting state, and writes into `generated/solidity/`:

- `Deployments.g.sol`: the `Deployer` type and `getDeployer()`, with `has`, `getAddress` and `get` by name (as forge-deploy's `Deployer` has them, `get` returning a `RockethDeployment`) and one typed accessor per deployment;
- `DeploymentInterfaces.g.sol`: an interface for each deployment that has no contract type to return (a diamond, typed with the merged ABI of its facets; a contract that is not in your build);
- `fixture/`: the state of the run and its deployment records.

```solidity
import {Deployer, getDeployer} from "../generated/solidity/Deployments.g.sol";
import {Counter} from "../src/Counter.sol";

contract CounterTest {
    Deployer deployer;

    function setUp() public {
        deployer = getDeployer();
    }

    function test_counter() public {
        Counter counter = deployer.Counter(); // a compile error if "Counter" is renamed or removed
        counter.inc();
    }
}
```

`getDeployer()` picks the deployments a test or script reads:

- `ROCKETH_ENVIRONMENT=<name>` reads `deployments/<name>/`, the records `rocketh -e <name>` saved, and refuses a chain other than theirs; `ROCKETH_ENVIRONMENT=fixture` names the fixture (chain 31337 only);
- otherwise, on chain 31337 (a plain `forge test`), the fixture: its state is loaded with `vm.loadAllocs`, and the block number and timestamp are set to the fixture's;
- otherwise the environment whose records were made on the current chain, so `forge test --fork-url <mainnet>` and a `forge script` against a network find their contracts by name. Each environment's chain is read at test time from its `.chain` file (or the older `.chainId`), so an environment deployed after `rocketh-forge solidity` ran is found without running it again; only a new deployment NAME needs a regeneration, for its accessor. Two environments on the same chain make the test ask for `ROCKETH_ENVIRONMENT`.

The fixture is a `memory` run of your deploy scripts on chain 31337: a script that branches on the environment's name or tags sees `memory`, as it does in any run without an environment, so the fixture is what such a run deploys.

What each accessor returns:

- the contract a deployment was made from, when forge builds it (`deployer.Counter()` returns a `Counter`);
- for a proxy, the implementation's contract at the proxy's address;
- for a diamond, an interface generated from its merged ABI (in `DeploymentInterfaces.g.sol`, `IDiamond` for "Diamond");
- for a library, its `address`: Solidity cannot use a library as a type;
- for a contract that is not in your build, an interface generated from its ABI; and also for a contract compiled by another solc version than `Deployments.g.sol` (one pinned to an exact version, say) or by one older than 0.8.13, since `Deployments.g.sol` imports every contract it returns into one compilation unit. That version is `--solc` when given, else `solc` (or `solc_version`) in `foundry.toml`'s active profile (`FOUNDRY_PROFILE`, else `default`), else the version most deployed contracts were compiled by. `rocketh-forge solidity` says which contracts get an interface, and why.

An interface never renames a function, event or error, since that would change its selector: one Solidity cannot declare under its name is left out, with a warning. That is a reserved keyword, or a name Solidity does not let one interface use twice: a function and an event (or an error) of the same name, which a diamond's merged ABI can have from two facets, keep the function; an event and an error keep the event; two errors of one name (errors cannot be overloaded) keep the first; and a function named after the interface itself is left out. A struct meeting one of those names is renamed instead, since its name is in no selector. A deployment name that is not a Solidity identifier is mapped predictably (`My-Token` is `My_Token`, `1inch` is `_1inch`), and two names mapping to the same identifier are an error naming both. The names the generated code uses, and the ones typed deploy calls would add to `Deployer` later (forge-deploy's: `deploy`, `save`, `newDeployments`, `ignoreDeployment`, `isTagEnabled`, `activatePrank`, `deactivatePrank`, `prankStatus`, `setAutoBroadcast`, `autoBroadcasting`), are reserved: a deployment named after one gets a trailing `_` (`deployer.save_()`), and one starting with `deploy_` a leading `_`.

An accessor reads the records with cheatcodes only, never with a call, so cheatcodes that apply to the next call apply to the call made on what it returns: `vm.prank(alice); deployer.Counter().inc();` sends `inc` from `alice`, and `vm.expectRevert(...); deployer.Greeter().init("again");` expects `init` to revert.

A contract changed since the fixture was made fails `setUp()` with the command to run: the `rocketh-forge` commands as they were last run, with their command-line options (`rocketh-forge artifacts` records its own in forge's `cache/`). Under `forge coverage`, which builds without the optimizer and so never builds the code the fixture deployed, that check is skipped, and the tests run against the fixture's code. The generated files are in coverage's table and lower its totals; `forge coverage --no-match-coverage generated` leaves them out (checked with forge 1.7.1, which has no `foundry.toml` setting for it).

### In a forge script

```solidity
import {Script} from "forge-std/Script.sol";
import {getDeployer} from "../generated/solidity/Deployments.g.sol";

contract IncrementCounter is Script {
    function run() external {
        vm.startBroadcast();
        getDeployer().Counter().inc();
        vm.stopBroadcast();
    }
}
```

`getDeployer()` uses cheatcodes only, never a transaction, so it may be called before or after `vm.startBroadcast()`: the script broadcasts only its own calls. Against a network, the environment whose records were made on its chain is read. A local node on chain 31337 is the exception: without `ROCKETH_ENVIRONMENT`, chain 31337 means the fixture, which is not that node's state, so a script that broadcasts there is refused and has to name the environment (`ROCKETH_ENVIRONMENT=localhost forge script ... --broadcast`). A script that does not broadcast (`forge script` without `--rpc-url`) reads the fixture, as a test does.

On a live network, `forge script --broadcast` can set a gas limit too low: forge takes it from its own local simulation, not from the node. In one observation on Sepolia, a call forge gave a 247,778 limit used 579,901 gas on chain, and the transaction was mined and failed out of gas. `--skip-simulation` makes forge ask the node to estimate; `--gas-estimate-multiplier <percent>` (default 130) raises forge's own estimate. Deploys made by `rocketh` are not affected: rocketh asks the node.

The generated code reads files, so `foundry.toml` has to allow it (`rocketh-forge solidity` says so when it does not, and a test or script that reads without it fails with forge's own error saying which path it may not read):

```toml
[profile.default]
fs_permissions = [{access = "read", path = "./generated"}, {access = "read", path = "./deployments"}]
```

`generated/` is regenerated from your build and your deployments: keep it out of git.

| Option                      | Meaning                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--root <folder>`           | The project root, holding `foundry.toml` and the rocketh config (default: the current folder).                                                         |
| `--out <folder>`            | forge's output folder.                                                                                                                                 |
| `--output <folder>`         | Where to write (default `generated/solidity`).                                                                                                         |
| `--deployments <folder>`    | The folder of the environments' records (default `deployments`).                                                                                       |
| `-e, --environments <list>` | Only these environments' records, and only these are selected by chain (default: every environment, listed at test time).                              |
| `--solc <version>`          | The solc version `Deployments.g.sol` is compiled by (default: `foundry.toml`'s `solc`, else the version most deployed contracts were compiled by).     |
| `--no-fixture`              | Do not run the deploy scripts; read saved records only.                                                                                                |
| `--anvil <path>`            | The anvil executable the fixture is made on.                                                                                                           |
| `--verbose`                 | Print the deployment's progress while the fixture is made (by default only its warnings and errors; a deploy script's own `console.log` always shows). |

### Under `hardhat test solidity`

None of `rocketh-forge solidity` is supported there yet. It reads forge's build (`out/`), which a Hardhat project does not have, and it has not been run against Hardhat's Solidity test runner (EDR), which does not implement every cheatcode forge does. The typed artifacts are not affected: hardhat-deploy generates them for a Hardhat project. For a Solidity test in Hardhat that sees a deployment, the routes today are to fork a node your deploy scripts deployed to, or to replay the [captured transactions](https://rocketh.dev/documentation/captured-transactions/) in `setUp()`.

### From code

`generateForgeArtifacts` and `generateSolidity` do the same; `generateSolidity` takes a `fixtureChain`, so the chain the fixture is made on can be something other than anvil.

## Project options

Options a project always gives can live in its `package.json`, under `"rocketh-forge"`, one object per command, keyed by the option's name in camel case (`--no-fixture` is `"fixture": false`; a list is an array or a comma-separated string). An option given on the command line wins. `--root` cannot be set there, since it is where `package.json` is read from.

```json
{
	"rocketh-forge": {
		"artifacts": {"mode": "typescript"},
		"solidity": {"solc": "0.8.28", "environments": ["sepolia"]}
	}
}
```

`foundry.toml` is not used for them: forge warns about any table it does not know.

## Documentation

- [Use rocketh with Foundry](https://rocketh.dev/documentation/foundry/): from `forge init` to a `forge test` and a `forge script` reading your deployments
- [Get started without Hardhat](https://rocketh.dev/documentation/getting-started/)
- [rocketh-forge, every option](https://rocketh.dev/documentation/reference/cli/#rocketh-forge)

The whole documentation is at [rocketh.dev](https://rocketh.dev).

## License

[MIT](https://github.com/wighawag/rocketh/blob/main/LICENSE)
