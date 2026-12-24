# Get started without Hardhat

rocketh does not compile anything: it deploys from **artifacts**, the ABI and bytecode a compiler produces, and any compiler will do. This page sets up a project with the `rocketh` command line and [Foundry](https://getfoundry.sh)'s `forge` as the compiler, and deploys a contract to a local [anvil](https://getfoundry.sh/anvil/overview) node. `@rocketh/forge` turns what forge compiles into typed artifacts; swap `forge` for solc or another tool and only the artifacts change.

Using Hardhat? [Get started with hardhat-deploy](/hardhat-deploy/getting-started/) instead: hardhat-deploy compiles, generates typed artifacts, and runs the same scripts through `hardhat deploy`.

Already have a Foundry project? [Use rocketh with Foundry](../foundry/) starts from `forge init` and goes further: `forge test` and `forge script` reading what your deploy scripts deployed, by name and typed.

## The project

```bash
# set the current directory
mkdir my-project
cd my-project
mkdir src rocketh deploy
```

`src` holds the contracts, `rocketh` the configuration, and `deploy` the deploy scripts. A `package.json` makes the folder an ES module package:

> file: `package.json`

```json
{
	"name": "my-project",
	"version": "0.0.0",
	"type": "module"
}
```

Then install rocketh, its command line (`@rocketh/node`), the two extensions every project uses (`deploy`, and `read` / `execute`), and `@rocketh/forge`, which reads what forge compiles:

::: code-group

```bash [pnpm]
pnpm add -D rocketh @rocketh/node @rocketh/deploy @rocketh/read-execute @rocketh/forge --allow-build=esbuild --allow-build=@parcel/watcher
```

```bash [npm] skip
npm install -D rocketh @rocketh/node @rocketh/deploy @rocketh/read-execute @rocketh/forge
```

:::

The two `--allow-build` flags answer a question pnpm 11 asks: it will not finish an install while a dependency's build script is neither allowed nor denied, and stops at `ERR_PNPM_IGNORED_BUILDS` instead, as does every later `pnpm` command in the project. esbuild and @parcel/watcher are the two here, and their scripts only make sure the native binary each one needs is in place. pnpm records the answer, in `pnpm-workspace.yaml` (pnpm 11) or as `onlyBuiltDependencies` (pnpm 10), so you only give it once.

## A contract, compiled

> file: `src/Counter.sol`

```solidity
// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

contract Counter {
    uint256 public x;

    event Increment(uint256 by);

    function inc() public {
        x++;
        emit Increment(1);
    }
}
```

A `foundry.toml` tells forge where the sources are and where to write what it compiles. It also marks the project's root: without one, forge inside a git repository (a monorepo with a frontend, say) builds from the root of that repository instead.

> file: `foundry.toml`

```toml
[profile.default]
src = "src"
out = "out"
# put the sources in the solc metadata, which rocketh records with each deployment and verification needs
use_literal_content = true
```

`use_literal_content = true` matters for verification later: by default forge's solc metadata lists each source by hash and URL only, and a block explorer needs the sources themselves. rocketh records the metadata with each deployment, and a deployment keeps the metadata it was made with, so set it before the first deployment. `rocketh-forge artifacts` warns when it is missing.

```bash
forge build
```

forge writes `out/Counter.sol/Counter.json`, with the ABI, the bytecode and the solc metadata. rocketh deploys from **typed artifacts**: a module exporting each contract's artifact `as const`, so that its ABI has literal types and a deploy script's constructor arguments and function names are checked against it. `rocketh-forge artifacts` generates that module from forge's `out/`:

```bash
npx rocketh-forge artifacts
```

It writes `generated/artifacts/` (and `generated/abis/`), with one export per contract of `src/` (test and script contracts, and libraries such as forge-std, are left out), the same module hardhat-deploy generates for a Hardhat project. Run it after every `forge build`; it rewrites only what changed. `generated/` is rebuilt from your sources, so it does not belong in git:

> file: `.gitignore`

```text
out
cache
generated
```

## The `rocketh` folder

rocketh reads its configuration from `rocketh/config.ts` (or `rocketh.ts` at the root). It declares the named accounts, the environments, and the extensions your scripts use:

> file: `rocketh/config.ts`

```typescript
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {
		deployer: {default: 0},
		admin: {default: 1},
	},
	environments: {
		// the node anvil starts, see Deploy below
		localhost: {chain: 31337},
	},
	data: {},
} as const satisfies UserConfig;

import * as deployExtension from '@rocketh/deploy';
import * as readExecuteExtension from '@rocketh/read-execute';

const extensions = {...deployExtension, ...readExecuteExtension};
export {extensions};

type Extensions = typeof extensions;
type Accounts = typeof config.accounts;
type Data = typeof config.data;
export type {Extensions, Accounts, Data};
```

`deployer: {default: 0}` is the node's first account, which anvil holds the key for; a real network's node holds none, so its environment declares accounts of its own and this line stays as it is, see [Named accounts and signers](../named-accounts/#named-accounts-on-a-real-network). An environment names a chain: `localhost` is chain 31337, and its endpoint, `http://127.0.0.1:8545`, comes from the chain's public information. See [Environments and chains](../environments/).

Each generated artifact is a plain object with `abi`, `bytecode` and `metadata` (the `Artifact` type of `rocketh/types`), so a project compiled with another tool can write that module itself.

Last, the file your deploy scripts import: it binds `deployScript` to your extensions, and re-exports the generated artifacts.

> file: `rocketh/deploy.ts`

```typescript
import {type Accounts, type Data, type Extensions, extensions} from './config.js';
import {setupDeployScripts} from 'rocketh';

export * as artifacts from '../generated/artifacts/index.js';

export const {deployScript} = setupDeployScripts<Extensions, Accounts, Data>(extensions);
```

`rocketh/deploy.ts` imports nothing from Node, so the same scripts can also run [in a browser](../browser/). Tests and scripts that need the filesystem get a loader from `@rocketh/node` instead, in a third file:

> file: `rocketh/environment.ts`

```typescript
import {type Accounts, type Data, type Extensions, extensions} from './config.js';
import {setupEnvironmentFromFiles} from '@rocketh/node';

export const {loadAndExecuteDeploymentsFromFiles, loadEnvironmentFromFiles} = setupEnvironmentFromFiles<
	Extensions,
	Accounts,
	Data
>(extensions);
```

## A deploy script

> file: `deploy/001_deploy_counter.ts`

```typescript
import {deployScript, artifacts} from '../rocketh/deploy.js';

export default deployScript(
	async ({deploy, namedAccounts}) => {
		const {deployer} = namedAccounts;

		await deploy('Counter', {
			account: deployer,
			artifact: artifacts.Counter,
		});
	},
	{tags: ['Counter']},
);
```

## Deploy

Start a local node. It keeps running until you stop it, so give it a terminal of its own:

> async: anvil keeps running, in a terminal of its own

```bash
anvil
```

and, in the project folder, run the scripts against it:

```bash sleep:2
npx rocketh -e localhost --skip-prompts
```

```text
- Executing deploy/001_deploy_counter.ts
  - Deploying Counter  with tx:
      0x9f56...6477
    => 0x5fbdb2315678afecb367f032d93f642f64180aa3
```

rocketh runs every script in `deploy/` and records what it deployed in `deployments/localhost/`. On a local node it asks nothing, so `--skip-prompts` is not needed there; on a real network it first shows the gas price and waits for you to confirm, which `--skip-prompts` skips (see [Asking before a run](../environments/#asking-before-a-run-confirm)). Run it again and it finds the contract deployed with the same code and does nothing:

```bash
npx rocketh -e localhost --skip-prompts
```

```text
reusing "Counter" at 0x5fbdb2315678afecb367f032d93f642f64180aa3
```

The TypeScript files are loaded as they are: the `rocketh` command runs them without a build step.

## Next

- [Use rocketh with Foundry](../foundry/): forge tests and scripts that read these deployments (`deployer.Counter()`), and a fixture made by your deploy scripts.
- [Run and test without a node](../in-process-chain/): the same scripts with no anvil, and in a vitest test.
- [Deploy scripts, tags and dependencies](../deploy-scripts/): how scripts are found, ordered, selected and parameterised.
- [Deploy contracts](../deploy-contracts/): `deploy`, re-deployment, libraries, linked data.
- [Environments and chains](../environments/) and [Named accounts and signers](../named-accounts/): deploying to a real network.
- [The `rocketh` command](../reference/cli/#rocketh): every option.
- [Export, verify and document](../exporting-and-verifying/): what a frontend and a block explorer need.
- [Working with an AI agent](../agent-skills/): the skills that teach a coding agent to deploy with rocketh, and how to install them.
