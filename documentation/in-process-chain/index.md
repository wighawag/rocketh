# Run and test without a node

A run of the environment `memory` needs no node: rocketh creates a chain inside its own process, runs your deploy scripts on it from block 0, and it is gone when the process ends. There is no anvil to start, no port and no Hardhat. It is the quick way to see that your scripts work, and the way to test your contracts **as deployed**, wired and initialized by your scripts, from any test runner.

A Hardhat project does not need it: `hardhat deploy` and [tests with Hardhat fixtures](/hardhat-deploy/tests/) run on Hardhat's own in-memory network.

## Install

The chain is [webevm](https://github.com/wighawag/webevm), in three packages that `@rocketh/node` does not install by itself:

```bash
pnpm add -D webevm @webevm/devnode evm2-wasm
```

A run that needs them and does not find them stops, and says which to install. No other run looks for them.

## From the command line

```bash
npx rocketh -e memory
```

It asks nothing and writes nothing to `deployments/`. `memory` needs no entry in `environments` (if you give it one with a `chain` other than 31337 or 1337, the run asks before it starts, as on any network); its settings are those of chain 31337, `chains[31337]`, as for a local anvil.

## In a test

`loadAndExecuteDeploymentsFromFiles`, called with no `provider` and no `environment`, does the same and returns the environment. Import it from your [`rocketh/environment.ts`](../getting-started/#the-rocketh-folder), which binds it to your extensions.

A [vitest](https://vitest.dev) test of the `Counter` of [Get started without Hardhat](../getting-started/) is:

> file: `test/Counter.test.ts`

```typescript
import {expect, it} from 'vitest';
import type {Counter} from '../generated/artifacts/index.js';
import {loadAndExecuteDeploymentsFromFiles} from '../rocketh/environment.js';

it('counts from where the deployment left it', async () => {
	const env = await loadAndExecuteDeploymentsFromFiles({});
	const counter = env.get<(typeof Counter)['abi']>('Counter');
	const before = await env.read(counter, {functionName: 'x'});

	await env.execute(counter, {account: env.unnamedAccounts[0], functionName: 'inc'});

	expect(await env.read(counter, {functionName: 'x'})).toBe(before + 1n);
});
```

```bash
pnpm add -D vitest
npx vitest run
```

Every call starts a chain of its own, so tests that each make the call share nothing. The scripts and the config are found from the working directory, which has to be the project's. The chain goes on answering after the scripts, through `env` or through its provider, `env.network.provider`, which viem and other clients take. Among what it answers are `evm_snapshot` and `evm_revert`, `evm_increaseTime`, `evm_mine` and `hardhat_setBalance`.

### One deployment for many tests {#load-fixture}

Deploying again for each test takes time. `createFixtureLoader` gives the `loadFixture` Hardhat's users know, on any node that can take a snapshot: this chain, webevm-node, anvil or Hardhat. The function you give it runs once, and each later call puts the chain back in the state it left and returns the same result.

> file: `test/Counter.test.ts`

```typescript
import {createFixtureLoader} from '@rocketh/node/fixtures';
import {createInProcessChain} from '@rocketh/node/in-process-chain';
import {expect, it} from 'vitest';
import type {Counter} from '../generated/artifacts/index.js';
import {loadAndExecuteDeploymentsFromFiles} from '../rocketh/environment.js';

const {provider} = await createInProcessChain();
const loadFixture = createFixtureLoader(provider);

async function deployAll() {
	const env = await loadAndExecuteDeploymentsFromFiles({provider, saveDeployments: false});
	return {env, counter: env.get<(typeof Counter)['abi']>('Counter')};
}

it('counts', async () => {
	const {env, counter} = await loadFixture(deployAll);
	const before = await env.read(counter, {functionName: 'x'});
	await env.execute(counter, {account: env.unnamedAccounts[0], functionName: 'inc'});
	expect(await env.read(counter, {functionName: 'x'})).toBe(before + 1n);
});

it('starts again from the deployment', async () => {
	const {env, counter} = await loadFixture(deployAll);
	await env.execute(counter, {account: env.unnamedAccounts[0], functionName: 'inc'});
});
```

Pass the same function each time, not one written in the call. A fixture loaded for the first time runs on the chain as it is then, on top of the last one loaded. Going back to an older fixture drops the newer ones, which run again when asked. Only the chain goes back: the returned object is the same one each time, so a contract a test deployed through `env` keeps its record there. Deploy it under a name no other test uses. To use anvil instead, give both functions a provider of it.

## `console.log` in a contract {#console-log}

A contract that logs with Hardhat's library (`hardhat/console.sol`) or forge-std's (`forge-std/console.sol`) prints on this chain as it does under Hardhat, on the standard output, where `node --test` and vitest show it:

```solidity
import {console} from "forge-std/console.sol";

function inc() external {
    console.log("x was", x);
    x++;
}
```

The rules are Hardhat's too:

- a transaction and an `eth_call` (`env.read`, viem's `simulateContract`) print, and one that reverts prints what it logged before;
- estimating the gas of a transaction prints nothing, so its lines come once, when it runs. An estimate that fails because the contract does prints, since the transaction is then never sent;
- simulating a transaction and then sending it prints twice: the contract ran twice.

To turn it off, or to get the lines instead, create the chain yourself:

```typescript
const quiet = await createInProcessChain({consoleLog: false});

const lines: string[] = [];
const chain = await createInProcessChain({consoleLog: (line) => lines.push(line)});
```

Hand its `provider` to the run, as in [One deployment for many tests](#load-fixture).

## Several transactions in one block {#one-block}

Each transaction gets a block of its own. To put several in one, turn mining off, send them, mine, and turn it on again:

```typescript
const provider = env.network.provider as any;
await provider.request({method: 'evm_setAutomine', params: [false]});
try {
	// Send them here with a gas limit and a nonce of their own, and do not wait for their receipts.
	await provider.request({method: 'evm_mine', params: []});
} finally {
	await provider.request({method: 'evm_setAutomine', params: [true]});
}
```

It needs webevm 0.20 or later. Turned on again, it mines what still waits. One that cannot run does not stop the others: it waits for its nonce, or is dropped. While mining is off, `env.execute` and `env.deploy` wait for a receipt that does not come, and say so after ten seconds.

## Traces {#traces}

The chain answers `debug_traceTransaction` and `debug_traceCall`: every step with its gas, stack and storage, or the calls with `{tracer: 'callTracer'}`, in the format geth gives. It can trace the transactions of the last 16 blocks, and reads the state at any of them.

```typescript
const {structLogs} = await env.network.provider.request({
	method: 'debug_traceTransaction',
	params: [receipt.transactionHash, {}],
} as any);
```

It needs webevm 0.19 and evm2-wasm 0.3, or later. [What it takes and gives](https://github.com/wighawag/webevm#traces-debug_tracetransaction-debug_tracecall).

## Where a call failed in the Solidity source {#solidity-trace}

In a project compiled with forge, with [`@rocketh/forge`](../foundry/) installed, the error of a failed call says which Solidity functions it went through, above the JavaScript lines of its stack:

```
Error: Game.nestedRequire(500) reverted with Error("Vault: too much")
    at Vault._check (src/Vault.sol:63:9)
    at Vault.take (src/Vault.sol:58:9)
    at Game.nestedRequire (src/Game.sol:147:9)
    at async file:///my-project/test/Game.test.ts:12:3
```

A failure that comes with no message, such as a call to an address without code or a function that does not exist, gets a last line in its message: `Reason: ...`. It works for what `env.execute`, `env.read` and a deployment throw, with nothing to set up. A call that succeeds costs nothing more. One that fails is run a second time, to see where.

The error also has the lines as `solidityTrace` and the reason as `solidityReason`, for a test that wants them.

- **The names of internal functions** need `ast = true` in `foundry.toml`. Without it the lines are the same, but an internal function has only the name of its contract. The bytecode does not change.
- **With the optimizer or `via_ir`**, the compiler merges and moves code. Every line is then followed by `, approximately`: it is most often the right one, and may be a neighbour, or another place that fails the same way. An internal function may be missing. With `via_ir`, many functions have a name and no line.
- **A contract that is not in forge's output**, or whose source changed since `forge build`, has its address or its name and no line.
- **A transaction that was mined and ran out of gas**, or reached an `INVALID` instruction, has no line, nor one that cost no more than the least its data is charged. It takes a `gas` you gave: without one, the failure is found by the estimate, before the transaction is sent, and has its lines.
- **The reason of a mined transaction is reported as not found** when it may have run out of gas, or when it has an access list or authorizations and replaying it does not tell why it failed.
- **viem's own errors**, from its clients or `@rocketh/viem`, keep the lines in the innermost of their causes. vitest prints them. `node --test` and Node itself do not print causes that deep: catch the error and look for the cause that has a `solidityTrace`, with viem's `error.walk((e) => 'solidityTrace' in (e as object))`.

[webevm-node](https://github.com/wighawag/webevm/tree/main/packages/node#readme), the same chain on a port, shows these lines in its log with `--hook @rocketh/forge/webevm-node`, run where `foundry.toml` is.

To turn it off, create the chain yourself with `createInProcessChain({solidityTrace: false})`. When `foundry.toml` is not in the working directory, name its folder: `{solidityTrace: {root: 'contracts'}}`.

## The accounts

The chain holds the ten accounts anvil starts with, with 10,000 ETH each, so `deployer: {default: 0}` is the same address on both. When the environment declares [`localAccounts`](../environments/#local-accounts), in `environments.memory.overrides` or in the entry of its chain, the chain holds those instead, funded the same way. To do so it reads their secrets on every such run, whether or not a named account uses them.

An account with a key of its own (`privateKey:...`) and an account given by address start with nothing. The chain can send as an account nobody holds the key of, such as a Safe, but this is off by default, as on every environment that is not a fork: without it the step is an [unknown signer](../unknown-signers/). Turn it on for the chain, with the setting that pays the gas of such an account:

```typescript
export const config = {
	accounts: {deployer: {default: 0}, safe: {default: '0x1111111111111111111111111111111111111111'}},
	chains: {31337: {autoImpersonate: true, fundImpersonatedAccounts: true}},
	data: {},
} as const satisfies UserConfig;
```

`environments.memory.overrides` takes the same two settings, to leave your local node out of it.

## Which run gets this chain

Only a run named `memory`, or naming no environment, with nothing that says where to connect. A `provider` wins, and so does an endpoint in `environments.memory.overrides.rpcUrl` (declare the `chain` with it): such a run is an ordinary one on that node, and saves its records. The endpoint in `chains[31337].rpcUrl` is your local node's and does not count. A [fork run](../fork-runs/) never uses it, and any other name still needs an endpoint: forgetting one is an error, not a deployment to nowhere.

Its chain id is 31337, or the one `environments.memory.chain` declares.

## Another environment name: `createInProcessChain` {#create-in-process-chain}

To run an environment of another name on this chain, create the chain and hand over its provider:

> file: `deploy-ephemeral.ts`

```typescript
import {createInProcessChain} from '@rocketh/node/in-process-chain';
import {loadAndExecuteDeploymentsFromFiles} from './rocketh/environment.js';

const chain = await createInProcessChain();
await loadAndExecuteDeploymentsFromFiles({provider: chain.provider, environment: 'ephemeral'});
await chain.close();
```

```bash
pnpm add -D tsx
npx tsx deploy-ephemeral.ts
```

A run given a provider saves its records, unless its environment is named `memory`, `hardhat` or `default`. This one writes `deployments/ephemeral/`: a project that commits no deployment can [export](../exporting-and-verifying/) those to type-check its frontend, and delete them.

`createInProcessChain` takes `chainId` (31337 by default), `consoleLog` and `solidityTrace` (above: [the first](#console-log), [the second](#solidity-trace)) and `localAccounts`, in the shape an environment declares them. It does not read your config, so when the environment you run declares `localAccounts`, give it the same ones, or they have no funds. If they come from Hardhat's keystore, the chain and the run each ask for its password.

### Its state, for forge

`chain.dumpState()` gives the state your scripts left, `{allocs, blockNumber, timestamp}`. `allocs`, written as JSON, is what forge's `vm.loadAllocs` reads:

```typescript
const {allocs} = await chain.dumpState();
fs.writeFileSync('allocs.json', JSON.stringify(allocs));
```

For the whole hand-off to forge (typed accessors, the head block, a check that the state is not stale), use [`rocketh-forge solidity`](../foundry/), which makes its own fixture on anvil.

## Records saved by such a run

Nothing is saved unless you ask (`--save-deployments`, `saveDeployments: true`). The next run starts on an empty chain, so it moves the saved records to `deployments/memory/.previous/` and deploys again, as after any [restart of a dev chain](../environments/#local-development-chains). If `environments.memory.chain` is not 31337 or 1337, the next run stops instead, and `deleteDeploymentsIfDifferentGenesisHash: true` in its `overrides` makes it move them.

## What differs from anvil

- **It does not fork.** Rehearsing against a live network's state needs anvil or Hardhat: [Rehearse on a fork](../fork-runs/).
- **It follows mainnet's current rules** (the Osaka hardfork), so a transaction may use 16,777,216 gas at most. anvil 1.7.1, with its default settings, accepts more.
- **It answers for the last 16 blocks only**: a balance or a call at an older block is refused. Logs, blocks and receipts are kept.
- **Mining can be turned off** with `evm_setAutomine`, as on anvil, with webevm 0.20 or later: [Several transactions in one block](#one-block). There is no `evm_setIntervalMining`.
- **Transactions of one block are mined in the order they were sent**, whatever they pay. Hardhat puts the highest tip first.
- **A transaction whose nonce skips one is refused while automine is on.** anvil keeps it until the missing one comes.
- **It has no filters** (`eth_newFilter`), no `eth_getProof`, no `hardhat_reset`, and none of anvil's methods for dumping the state. Use `dumpState()`, and a new chain instead of a reset.
- **Block 0 has a date in the past**, a different one for each chain. An empty block with the current time follows it, so your first transaction is in block 2.
