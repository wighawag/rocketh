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

It reads `foundry.toml` (its default profile) for `src` and `out`, and writes `generated/artifacts/` and `generated/abis/` for every contract of `src/`: test (`.t.sol`) and script (`.s.sol`) contracts and the library folders (`lib/`, forge-std) are left out. Two contracts of the same name are exported under their full names (`src_Counter_sol_Counter`); every artifact keeps the solc metadata and its source path.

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

## Deployments in Solidity

```bash
forge build --skip test   # the tests import the generated Solidity, which does not exist yet
npx rocketh-forge artifacts
npx rocketh-forge solidity
forge test
```

`rocketh-forge solidity` runs your deploy scripts on a fresh anvil (chain 31337), takes the resulting state, and writes into `generated/solidity/`:

- `Deployments.g.sol`: the `Deployer` type and `getDeployer()`, with one typed accessor per deployment;
- `DeploymentInterfaces.g.sol`: an interface for each deployment that has no contract type to return (a diamond, typed with the merged ABI of its facets; a contract that is not in your build);
- `RockethDeployer.sol`: the contract that answers `has`, `getAddress` and `get` by name;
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

- `ROCKETH_ENVIRONMENT=<name>` reads `deployments/<name>/`, the records `rocketh -e <name>` saved, and refuses a chain other than theirs;
- otherwise, on chain 31337 (a plain `forge test`), the fixture: its state is loaded with `vm.loadAllocs`, and the block number and timestamp are set to the fixture's;
- otherwise the environment whose records were made on the current chain, so `forge test --fork-url <mainnet>` and a `forge script` against a network find their contracts by name.

A proxy's accessor returns the implementation's contract at the proxy's address. A contract changed since the fixture was made fails `setUp()` with the command to run.

The generated code reads files, so `foundry.toml` has to allow it (`rocketh-forge solidity` says so when it does not):

```toml
[profile.default]
fs_permissions = [{access = "read", path = "./generated"}, {access = "read", path = "./deployments"}]
```

`generated/` is regenerated from your build and your deployments: keep it out of git.

| Option                      | Meaning                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| `--root <folder>`           | The project root, holding `foundry.toml` and the rocketh config (default: the current folder). |
| `--out <folder>`            | forge's output folder.                                                                         |
| `--output <folder>`         | Where to write (default `generated/solidity`).                                                 |
| `--deployments <folder>`    | The folder of the environments' records (default `deployments`).                               |
| `-e, --environments <list>` | Only these environments' records (default: every environment with records).                    |
| `--no-fixture`              | Do not run the deploy scripts; read saved records only.                                        |
| `--anvil <path>`            | The anvil executable the fixture is made on.                                                   |

From code, `generateForgeArtifacts` and `generateSolidity` do the same; `generateSolidity` takes a `fixtureChain`, so the chain the fixture is made on can be something other than anvil.

## Documentation

- [Get started without Hardhat](https://rocketh.dev/documentation/getting-started/)
- [rocketh-forge, every option](https://rocketh.dev/documentation/reference/cli/#rocketh-forge)

The whole documentation is at [rocketh.dev](https://rocketh.dev).

## License

[MIT](https://github.com/wighawag/rocketh/blob/main/LICENSE)
