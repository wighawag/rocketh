# Exporting, verifying and documenting

Once contracts are deployed, three packages turn the [deployment records](../deployment-records/) into things other people consume: verified source on a block explorer, addresses and ABIs for a frontend, and generated reference documentation. Each is a command of its own, run after `hardhat deploy` or `rocketh`, and they behave the same under both.

## Contract Verification

`@rocketh/verifier` publishes your contracts' source to a block explorer, so the code at each address can be read and audited. It needs nothing but the deployment records: they carry the solc metadata, sources included, so verification can run at any time after the deployment, from any machine that has the records. With forge, the sources are in the metadata only when `foundry.toml` sets `use_literal_content = true` before the contracts are built and deployed (see [Use rocketh with Foundry](../foundry/#foundry-toml)); without it, `rocketh-verify` reports that the metadata has no source content.

```bash
pnpm add -D @rocketh/verifier
```

```bash
# Etherscan (and every chain Etherscan's V2 API covers): one API key for all of them
ETHERSCAN_API_KEY=<your key> npx rocketh-verify -e sepolia etherscan

# Sourcify: no key
npx rocketh-verify -e sepolia sourcify

# Blockscout: a default endpoint is known for the main chains, give the API v2 url otherwise
npx rocketh-verify -e mychain blockscout --endpoint https://blockscout.example/api/v2
```

`-e` comes before the explorer. `ETHERSCAN_API_KEY` can live in `.env` or `.env.local`, which the command loads. Every deployment of the environment is submitted, or only those `--names A,B` lists; one that is already verified is reported as such, not as an error. An explorer outside Etherscan's V2 API that speaks its protocol takes `--endpoint`, and `--min-interval <ms>` spaces requests out under a rate limit.

On Etherscan, requests are 350 ms apart unless `--min-interval` says otherwise (`0` for none), which keeps under the free tier's 3 calls per second. A request answered by the rate limit is retried 3 times, after 1, 2 then 4 seconds. A submission answered "Unable to locate ContractCode" (Etherscan has not indexed the contract yet, which takes about a minute after the deployment, longer for one made by a factory) is retried 5 times over 2 minutes.

A [proxied deployment](../proxies/) has three records. `MyContract` is at the proxy's address with the implementation's ABI and sources, which no explorer can match, so it is never submitted (named in `--names` or not): `MyContract_Proxy` and `MyContract_Implementation` are. Once `MyContract_Proxy` is verified, `etherscan` also marks it as a proxy of the implementation `MyContract` records (Etherscan's `verifyproxycontract`), so the explorer offers "Read as Proxy" and "Write as Proxy"; a record from an older `@rocketh/proxy`, without that `implementation` field, is not marked until the next `deployViaProxy` run rewrites it. A proxy Etherscan already shows with another implementation (upgraded outside rocketh, through a multisig for example) is left alone with a note, an explorer whose answer does not say whether the contract is a proxy is skipped in one line, and `--no-proxy-marking` turns the step off.

`rocketh-verify -e sepolia metadata --out ./metadata` writes the metadata files instead, for verifying by hand. Every option is in [the CLI reference](../reference/cli/#rocketh-verify).

From code, `run` verifies an environment, or some of its deployments:

```typescript
import {run} from '@rocketh/verifier';
import {readAndResolveConfig} from '@rocketh/node';

const config = await readAndResolveConfig({});
await run(config, 'sepolia', {
	verifier: {type: 'etherscan', apiKey: process.env.ETHERSCAN_API_KEY},
	deploymentNames: ['Token', 'TokenSale'],
});
```

`verifier` is `{type: 'etherscan', apiKey?, endpoint?, license?, forceLicense?, fixMispell?, proxyMarking?}`, `{type: 'sourcify', endpoint?}` or `{type: 'blockscout', endpoint?}`; `deploymentNames` is what `--names` gives, `minInterval` (milliseconds, 350 by default for Etherscan) and `logErrorOnFailure` are the other options.

## Exporting Deployments

`@rocketh/export` turns an environment's deployment records into one file a frontend imports: the chain, and each contract's address and ABI.

```bash
pnpm add -D @rocketh/export
npx rocketh-export -e sepolia --out ./src/contracts.ts
```

`--out` takes one or more comma-separated paths, and the extension of each picks what is written there: `.ts` a default-exported object `as const`, `.js` the same as JavaScript (with a `.d.ts` beside it), `.json` plain JSON. Any other extension is refused before anything is written, with a message naming the accepted ones. At least one output is required. The file looks like this:

```typescript
// src/contracts.ts (abridged)
export default {
	chain: {
		id: 11155111,
		name: 'Sepolia',
		nativeCurrency: {name: 'Sepolia Ether', symbol: 'ETH', decimals: 18},
		// only the urls your config states: a public default endpoint is left out
		rpcUrls: {default: {http: []}},
		genesisHash: '0x25a5cc106eea7138acab33231d7160d69cb777ee0c2c553fcddf5138993e6dd9',
		properties: {},
	},
	name: 'sepolia',
	contracts: {
		GreetingsRegistry: {
			address: '0x...',
			abi: [/* ... */],
			linkedData: {prefix: ''},
			startBlock: 7000000,
		},
	},
} as const;
```

`startBlock` (the block of the deployment transaction) is where an indexer starts syncing; `linkedData` is whatever the script attached. `-b, --bytecode` adds the bytecode. Because the file is `as const`, the ABIs are typed, and viem infers every function and argument from them:

```typescript
import {createPublicClient, http} from 'viem';
import deployments from './contracts.js';

const {chain, contracts} = deployments;
const client = createPublicClient({
	chain: {id: chain.id, name: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls},
	// the export carries an RPC url only when your config set one, so name the endpoint here
	transport: http('https://my-sepolia-endpoint.example/rpc'),
});

const message = await client.readContract({
	address: contracts.GreetingsRegistry.address,
	abi: contracts.GreetingsRegistry.abi,
	functionName: 'messages',
	args: ['0x0000000000000000000000000000000000000001'],
});
```

### One named export per deployment (`--named-exports`)

With `--named-exports`, a `.ts` or `.js` path is written as a module with one named export per deployment instead of one default-exported object: `export const chain = ...`, then `export const Token = ...` for each contract, so an app imports only what it uses.

```bash
npx rocketh-export -e sepolia --out ./src/contracts.ts --named-exports
```

```typescript
import {chain, GreetingsRegistry} from './contracts.js';
```

It applies to every `--out` path, so it is refused with a `.json` path (JSON has no named exports; write the JSON in a separate run) and refused when no `--out` path is given. Each deployment name becomes an identifier, see [the naming rule below](#exporting-from-a-contracts-package).

### Exporting at the end of a deploy run (`--export`) {#exporting-at-the-end-of-a-deploy-run-export}

Both deploy commands can write the export themselves, so the frontend's file is regenerated by the deployment that changed it, with no wrapper script and no second command:

```bash
npx rocketh -e sepolia --export ./web/src/contracts.ts
npx hardhat deploy --network sepolia --export ./web/src/contracts.ts
npx rocketh -e sepolia --export ./web/src/contracts.ts,./web/public/contracts.json
npx rocketh -e sepolia --export ./web/src/contracts.ts --named-exports
```

`--export` takes the same comma-separated paths as `rocketh-export --out`, and writes the same file `rocketh-export -e <environment> --out <path>` writes for the same records: the extension picks the format (`.ts`, `.js`, `.json`), and `--named-exports` writes the `.ts` / `.js` paths as one named export per deployment. A path with another extension, or `--named-exports` with a `.json` path, is refused before the run starts (before compiling, on `hardhat deploy`), so a typo never surfaces only after the deployments went out. `@rocketh/export` does not need to be installed: the writer is in `@rocketh/node`, which both commands already use.

The export is written once, at the end of the run, and only when there is something real to publish. It is skipped, with a line saying so and the previous file left exactly as it was, after:

- a run that failed (a script that threw, or a step deferred under the `throw` policy): the addresses of an unfinished deployment are not published. The run's own error is what the command reports. A run in which `catchUnknownSigner` caught a deferral returned normally, so it does export what is recorded (the proxy still on its old implementation, for example), and the deferral is printed where it was caught;
- a fork run (`--is-fork`, `HARDHAT_FORK`): its records are a rehearsal, and a fork run saves nothing anyway (see [Rehearse on a fork](../fork-runs/));
- a run that did not save its deployments: an in-memory network (Hardhat's default network, `-e memory`), or `hardhat deploy --save-deployments false`. Unlike hardhat-deploy v1, an in-memory run's unsaved deployments are not exported;
- a run after which the environment holds no deployment at all (nothing deployed, and nothing there before). This is about what the folder holds, not what the run deployed: adding `--export` to the re-run of an already-deployed environment that deploys nothing new still writes the file.

A skip is not a failure: the deploy's outcome is the one it would have had without `--export`. An export that fails (for example `--named-exports` over a deployment named `Token-V2`, which cannot be an identifier) is: every export and `--write-transactions` are attempted first, then the command exits non-zero with a message naming the path, saying that the deployment itself succeeded and was saved, and that the previous file was left untouched. Fix the cause and run `rocketh-export` for that path; there is no need to deploy again. On `hardhat deploy` the failure is a plugin error.

A deploy run does not check the export against the chain: right after a deployment a load-balanced RPC can still answer from a node that has not seen the new blocks, which would fail good deployments. Run `rocketh-export --verify` later for that (see [Checking the export against the chain](#checking-the-export-against-the-chain---verify)).

### Every environment in one file (`--all`) {#every-environment-in-one-file-all}

A frontend that supports several networks can take all of them from one file. `--all` exports every environment under the deployments folder, instead of the one `-e` names (give one or the other, not both):

```bash
npx rocketh-export --all --out ./src/contracts.ts
```

The file is keyed by chain id, then by environment name, and each entry is exactly what `rocketh-export -e <that environment>` writes (`chain`, `name`, `contracts`):

```typescript
// src/contracts.ts (abridged)
export default {
	'31337': {
		localhost: {chain: {id: 31337 /* ... */}, name: 'localhost', contracts: {/* ... */}},
	},
	'11155111': {
		production: {chain: {id: 11155111 /* ... */}, name: 'production', contracts: {/* ... */}},
		staging: {chain: {id: 11155111 /* ... */}, name: 'staging', contracts: {/* ... */}},
	},
} as const;
```

The app looks up the chain its wallet is connected to, and, when one chain carries several environments (a staging and a production on one testnet), lists them or picks one by name. Because the file is `as const`, each entry keeps its literal types, as a single export does:

```typescript
import deployments from './contracts.js';

const forChain = deployments[11155111];
const environments = Object.values(forChain); // [{chain, name: 'production', contracts}, {chain, name: 'staging', contracts}]
const token = forChain.staging.contracts.Token; // typed address and ABI

// with the chain id the wallet reports, known only at run time (undefined for a chain you did not deploy to)
const forConnected = deployments[chainId as keyof typeof deployments] as
	(typeof deployments)[keyof typeof deployments] | undefined;
```

Every folder under the deployments folder is an environment, except a dotfile and a folder holding no deployment record (an empty folder, or one with only a run-once script's `.migrations.json`). If no environment holds a deployment, the export fails and writes nothing, as for a single environment.

The extension of each `--out` path picks the form, and `--ts`, `--js` and `--json` work too. The named-export forms (`--named-exports`, `--tsm`, `--jsm`) are refused with `--all`: deployment names repeat across environments, so one file cannot hold one named export per deployment. `--dev-chain-name` applies to every dev folder it would apply to on its own, and `--verify` checks each environment against its own chain (each needs its endpoint) before anything is written.

From code, `runAll(config, {out, tots, tojs, tojson, includeBytecode, verify, devChainName})` in `@rocketh/export` does the same; the writer is `exportAllDeployments` in `@rocketh/node`, and `collectAllDeployments(config, options)` there returns the keyed object without writing it. Why the file is keyed this way, rather than a list per chain as hardhat-deploy v1's `--export-all` wrote, is recorded in [ADR 0024](https://github.com/wighawag/rocketh/blob/main/docs/adr/0024-the-all-environment-export-is-keyed-by-chain-id-then-environment-name.md).

### Every environment at the end of a deploy run (`--export-all`) {#every-environment-at-the-end-of-a-deploy-run-export-all}

Both deploy commands can also write the all-environment file themselves, as hardhat-deploy v1's `deploy --export-all` did:

```bash
npx rocketh -e sepolia --export-all ./web/src/contracts.ts
npx hardhat deploy --network sepolia --export-all ./web/src/contracts.ts
npx rocketh -e sepolia --export ./web/src/sepolia.ts --export-all ./web/src/contracts.ts
```

`--export-all` writes the same file `rocketh-export --all --out <path>` writes, every environment under the deployments folder included, not only the one the run deployed to. It takes the same comma-separated paths, and the extension picks the object form (`.ts`, `.js`, `.json`). `--export` and `--export-all` can be given together, and both files are written.

`--named-exports` is refused whenever `--export-all` is given, even alongside an `--export` path it could apply to: it is one switch for the whole run, and deployment names repeat across environments. To get named exports of one environment and the all-environment file, export the named one with `rocketh-export -e <environment> --out <path>.ts --named-exports`. That refusal, and a path with another extension, come before the run starts (before compiling, on `hardhat deploy`).

It runs at the same moment and under the same rules as [`--export`](#exporting-at-the-end-of-a-deploy-run-export): only after a successful run that saved its deployments, never after a failed run, a fork run, an in-memory run or a run with `--save-deployments false`, even though the other environments' records are already on disk. A skip prints a line and leaves the previous file untouched, and so does a deployments folder in which no environment holds a deployment (not a failure). A write that fails (a file-system error, for example) makes the command exit non-zero after every export was attempted, naming the path and suggesting `rocketh-export --all --out <path>`; the deployment itself was saved.

### Exports declared in the config (`export`) {#exports-declared-in-the-config-export}

A project whose frontend reads its contracts from a generated file can declare that file once, in `rocketh/config.ts`, instead of passing a flag on every deploy. Every deploy run then regenerates it, under `rocketh` and `hardhat deploy` alike, with no wrapper script and no task override, and [`rocketh-export`](#writing-the-configured-exports-without-deploying) writes it without deploying:

```typescript
// rocketh/config.ts
import type {UserConfig} from 'rocketh/types';

export const config = {
	accounts: {deployer: {default: 0}},
	export: [
		// every environment, keyed by chain id then environment name
		{path: './web/src/contracts.ts'},
	],
} as const satisfies UserConfig;
```

Each entry takes:

| Field          | Type                                     | Default | Meaning                                                                                                                                                             |
| -------------- | ---------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `path`         | `string` or `string[]`                   |         | The file(s) to write, relative to the working directory. The extension picks the form (`.ts`, `.js`, `.json`), as for `--out`.                                      |
| `bytecode`     | `boolean`                                | `false` | Include each deployment's bytecode, as `rocketh-export --bytecode`.                                                                                                 |
| `devChainName` | `string`                                 |         | The name a dev chain with a fresh id is exported under, as [`rocketh-export --dev-chain-name`](#a-dev-chain-with-a-fresh-chain-id). There is no deploy flag for it. |
| `format`       | `(deployments, {environment}) => string` |         | Write the file with your own function instead of a built-in format; it may return a promise. See [Your own schema](#your-own-schema-format).                        |

**An entry always covers every environment**: the built-in formats write the file [`rocketh-export --all --out`](#every-environment-in-one-file-all) writes, keyed by chain id then environment name. A configured export is the project's standing file, rewritten by every deploy: scoped to the run's environment, it would be overwritten by the next `localhost` deploy after a `sepolia` one, and the frontend would be back on the wrong network without anything saying so (the silence `rocketh-export` refuses everywhere else). The all-environment file holds every network at once, so the last deploy never hides the others. A file of one environment (one named export per deployment, say) is a [`format` function](#your-own-schema-format), which is handed the environment the export is written for.

An entry that could not be written is refused when the config is loaded, before anything runs, with a message naming the entry (`export[1]` and its path): a path with another extension, a blank `devChainName`, a `format` that is not a function, and the `all` and `namedExports` fields of earlier versions, with what to write instead. Any command that reads the config, `rocketh-export` included, refuses it.

The configured exports run in the same step and under the same rules as [`--export`](#exporting-at-the-end-of-a-deploy-run-export): only after a successful run that saved its deployments, with the previous file left untouched otherwise, and no check against the chain. A skip after a failed run, on a fork run, or with nothing to write prints a line naming the entry (`configured export[0], ...`). A skip because the run does not save (an in-memory network, `--save-deployments false`, or a `@rocketh/forge` test fixture) is logged at debug level only, since such a run is usually a test and a line per run would be noise; a run that throws without saving says nothing either. A write that fails makes the command exit non-zero after every export was attempted, naming the entry; the deployment itself was saved, and once the cause is fixed, [`rocketh-export -e <environment>`](#writing-the-configured-exports-without-deploying) writes the configured exports again without deploying.

`--export` and `--export-all` **add** to the configured exports; they never replace them, so a run that also asks for a one-off file still regenerates the frontend's. There is no flag to skip the configured exports for one deploy run.

### Writing the configured exports without deploying {#writing-the-configured-exports-without-deploying}

`rocketh-export` writes the exports declared in the config, exactly as the end of a deploy run does: the same files, byte for byte, for the same records, `format` functions included. A project that does not commit its generated contracts file regenerates it on a fresh clone, or in the web app's build, from the records alone, and the file's path lives only in `rocketh/config.ts`:

```bash
npx rocketh-export              # format functions get no environment
npx rocketh-export -e sepolia   # format functions get sepolia, as a deploy to sepolia hands them
```

```json
{
	"scripts": {
		"web:prepare": "rocketh-export"
	}
}
```

- **`-e` is optional.** It names the environment the exports are written for, which every `format` function receives as `context.environment`, as a deploy run of that environment hands it; without `-e`, `context.environment` is `undefined`. The built-in formats do not use it. An environment that holds no deployment is refused, as `-e` is everywhere in `rocketh-export`, before any `format` is called.
- **Output flags add to the configured exports**, as the deploy commands' `--export` does: `rocketh-export -e sepolia --ts ./sepolia.ts` writes `./sepolia.ts` and every configured export. **`--only`** writes just the output flags' files, leaving the configured exports out; it is refused without an output flag.
- **All or nothing.** Every file, the output flags' and the configured exports', is rendered before any is written. If one cannot be (no environment holds a deployment, a `format` function throws or returns something other than a string or `undefined`, `--verify` finds a problem), the command exits non-zero naming each failed entry (`configured export[1], ...`) and its paths, and writes nothing: every previous file is left as it was. Nothing to export is a failure here, unlike at the end of a deploy run, where it is a skip.
- **`--verify`** asks the chain once, before any entry is rendered or any file written, as [for an output flag](#checking-the-export-against-the-chain---verify): with `-e`, the environment it names only (the export is about it, and the other environments' nodes need not be reachable); without `-e`, every environment the files hold, each against its own chain.
- `--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` shape an output flag's file, and are refused without one: a configured entry declares its own `bytecode` and `devChainName`, and always covers every environment.

With no output flag and no configured export, nothing changes: the command asks for `-e` or `--all`, and for an output. From code, `runConfigured(config, {environmentName, verify})` in `@rocketh/export` writes the configured exports and returns the paths written (`run` and `runAll` write only the outputs they are given, as `--only` does); the writer is `exportConfiguredDeployments` in `@rocketh/node`, and the failure a `ConfiguredExportError`. Why every `rocketh-export` writes the configured exports, and why an entry always covers every environment, is recorded in [ADR 0026](https://github.com/wighawag/rocketh/blob/main/docs/adr/0026-rocketh-export-writes-the-configured-exports.md).

### Your own schema (`format`) {#your-own-schema-format}

A frontend with its own schema for the contracts file (a starter kit's `deployedContracts.ts`, say) does not need a script that reads `deployments/`: give the config entry a `format` function. rocketh hands it the export data and writes whatever string it returns, so the project keeps only the code for its own schema, and never depends on how rocketh lays out its folders.

```typescript
// rocketh/config.ts
import type {UserConfig, ExportedDeploymentsByChain} from 'rocketh/types';
import {format as prettier} from 'prettier';

/** {[chainId]: {[contractName]: {address, abi}}}, the shape this frontend reads. */
function deployedContracts(deployments: ExportedDeploymentsByChain) {
	const byChain: Record<string, Record<string, {address: `0x${string}`; abi: unknown}>> = {};
	for (const [chainId, environments] of Object.entries(deployments)) {
		for (const {contracts} of Object.values(environments)) {
			for (const [name, {address, abi}] of Object.entries(contracts)) {
				(byChain[chainId] ??= {})[name] = {address, abi};
			}
		}
	}
	return byChain;
}

export const config = {
	accounts: {deployer: {default: 0}},
	export: [
		{
			path: './web/src/contracts/deployedContracts.ts',
			// `deployments` is typed ExportedDeploymentsByChain
			format: (deployments) =>
				prettier(
					`const deployedContracts = ${JSON.stringify(deployedContracts(deployments))} as const;\n` +
						`export default deployedContracts;\n`,
					{parser: 'typescript'},
				),
		},
		{
			path: './scripts/addresses.env',
			// the environment the export is written for (typed ExportedDeployments | undefined);
			// with none, `undefined` leaves the previous file as it is
			format: (deployments, {environment}) =>
				environment
					? Object.entries(environment.contracts)
							.map(([name, {address}]) => `${name.toUpperCase()}_ADDRESS=${address}\n`)
							.join('')
					: undefined,
		},
	],
} as const satisfies UserConfig;
```

`format(deployments, {environment})` receives:

- `deployments`: every environment, keyed by chain id then environment name, `{[chainId]: {[environmentName]: {chain, name, contracts}}}`, exactly the [`--all` object](#every-environment-in-one-file-all) the built-in formats write for the same entry (type `ExportedDeploymentsByChain`);
- `environment`: the environment the export is written for, as `{chain, name, contracts}` (type `ExportedDeployments`), the same object as its entry in `deployments`, so its chain id is `environment.chain.id`. At the end of a deploy run it is the run's environment, and with `rocketh-export -e <environment>` the one named. It is `undefined` for a bare `rocketh-export`, and at the end of a run whose environment holds no deployment. What the function does then is up to it: write every environment, return `undefined` to write nothing and leave the previous file as it is, or throw (an export failure naming the entry).

**Returning `undefined` writes nothing** for that call, and the entry's previous file stays as it is: not a failure, and no notice. A file of one environment returns it when it is handed none, so a bare `rocketh-export` (a web build regenerating the all-environment file, say) leaves that file alone instead of blanking it, as the examples here do.

One named export per deployment (what `--named-exports` writes) is a `format` over `environment`, since deployment names repeat across environments:

```typescript
// rocketh/config.ts
export const config = {
	accounts: {deployer: {default: 0}},
	export: [
		{
			path: './scripts/current.ts',
			format: (deployments, {environment}) =>
				environment
					? `export const chain = ${JSON.stringify(environment.chain)} as const;\n` +
						Object.entries(environment.contracts)
							.map(([name, contract]) => `export const ${name} = ${JSON.stringify(contract)} as const;\n`)
							.join('')
					: undefined,
		},
	],
} as const satisfies UserConfig;
```

Each contract is `{address, abi, linkedData?, startBlock?}`, plus `bytecode` and `argsData` with `bytecode: true`; `devChainName` names a dev chain as it does for a built-in format. The types are exported by `rocketh/types` (and `@rocketh/core/types`, `@rocketh/node`, `@rocketh/export`), and the parameters are typed for you. This data is a published format: its fields are listed, and none is removed, renamed or given a new meaning in any 0.x release ([ADR 0025](https://github.com/wighawag/rocketh/blob/main/docs/adr/0025-the-export-data-is-a-published-format.md)). New fields may appear, so ignore the ones you do not use.

The returned string is written as it is to every path of the entry, so the extension is yours to choose: it picks no format, and no `.d.ts` is written beside a `.js` path. `format` may return a promise (prettier 3's `format` does), which is awaited. A `format` that is not a function is refused when the config is loaded.

A `format` entry runs in the same step and under the same rules as any configured export: it is not even called after a failed run, on a fork run, on a run that does not save, or when there is nothing to export, and the previous file is left untouched. A `format` that throws, returns a rejected promise or returns something other than a string or `undefined` is an export failure: every other export is still written, then the command exits non-zero naming the entry (`configured export[0], ...`) and its path, and the previous file is left untouched. Once the cause is fixed, run [`rocketh-export -e <environment>`](#writing-the-configured-exports-without-deploying): it runs your function with the same environment and writes every configured export, with no need to deploy again. The same command regenerates the file on a fresh clone.

### The older output flags

`--ts`, `--js`, `--json`, `--tsm` and `--jsm` still work, each taking comma-separated paths, and write exactly what `--out` does (byte for byte), whatever the path's extension:

| Flag             | Same as                            |
| ---------------- | ---------------------------------- |
| `--ts <paths>`   | `--out <paths>.ts`                 |
| `--js <paths>`   | `--out <paths>.js`                 |
| `--json <paths>` | `--out <paths>.json`               |
| `--tsm <paths>`  | `--out <paths>.ts --named-exports` |
| `--jsm <paths>`  | `--out <paths>.js --named-exports` |

### From code

The same from code is `run(config, environment, {out, namedExports, tots, tojs, tojson, totsm, tojsm, includeBytecode, verify, provider, devChainName})`, each output a list of paths:

```typescript
import {run} from '@rocketh/export';
import {readAndResolveConfig} from '@rocketh/node';

await run(await readAndResolveConfig({}), 'sepolia', {out: ['./src/contracts.ts']});
```

The writer itself is `exportDeployments` in `@rocketh/node` (which `run` calls), and `resolveExportPaths(paths, {namedExports})` there applies the extension rule without writing anything, to check a path list up front. `exportDeployments` connects to no RPC by itself: for `verify` it takes a `provider`, or a `connectProvider(endpoint)` function; `run` passes one that connects over JSON-RPC.

The configured exports are `runConfigured(config, {environmentName, verify})`, see [Writing the configured exports without deploying](#writing-the-configured-exports-without-deploying).

### Chain properties in the export

The chain's [`properties`](../environments/#chain-properties-properties) from `rocketh/config.ts` are exported as `chain.properties`. This is the place for what a frontend needs to know about the chain and cannot ask it: the average block time to schedule polling, the number of blocks to treat as final, the gas price to expect.

```typescript
const {averageBlockTimeMs, finality} = deployments.chain.properties as {averageBlockTimeMs?: number; finality?: number};
```

The export keeps the chain as data only: viem's function-valued fields (the formatters and serializers of OP-stack chains, Celo, zkSync) are dropped rather than written half-serialised.

### A dev chain with a fresh chain id

A dev node may start with a new chain id on each start (see [a dev chain id that changes on each start](../environments/#a-dev-chain-id-that-changes-on-each-start)). Exporting such an environment (`localhost` declaring 31337, records made on an id in the local dev range) gives the dev chain's own name and currency, from `chains[31337]`, with the recorded id, so a wallet's "add network" shows a sensible network.

For an id in that range every URL in `chain.rpcUrls.default.http` (that the `URL` API can parse) also gets the query `chainId=<id>`, for example `http://127.0.0.1:8545/?chainId=313370000000001`: MetaMask refuses to add a network whose RPC URL another network already uses, so each fresh id needs a URL of its own. The host, the path and any other query parameter are kept (the query is re-encoded by the `URL` API); a query rather than a path because a proxy in front of a dev node may route only fixed paths. Any other chain id keeps its URLs exactly. If your app replaces the exported URL with its own, apply the same rule to it.

Every such dev chain exports `chains[31337]`'s name, the same for every project, and MetaMask draws each network's avatar from the first letter of its name, so a wallet holding one dev network per project shows them all alike. Give the dev chain a name of your own with `--dev-chain-name` (`devChainName` when calling `run` directly):

```bash
npx rocketh-export -e localhost --ts ./src/contracts.ts --dev-chain-name "my-project (dev)"
```

The name is used exactly as given (nothing is appended), and only for a dev folder recorded with an id in the local dev range: a 31337 or 1337 export, any other network, and an in-range id you described in `chains` keep their configured name, so the flag can sit in an export script that serves every environment. An empty or blank name is refused. rocketh does not derive the name from your project (it reads no `package.json`); a common convention is your project's name followed by `(dev)`, computed by your own export step.

### Exporting from a contracts package

In a monorepo (the [template](https://github.com/wighawag/template-ethereum-contracts) is one), the contracts package writes the export into the app, after each deployment:

```bash
pnpm contracts:export sepolia --ts ../web/src/lib/deployments.ts
# runs: rocketh-export -e sepolia --ts ../web/src/lib/deployments.ts
```

During development the template's watcher does it after every redeploy, see [Development workflow](/hardhat-deploy/development-workflow/). An app can also import the contracts package itself (its generated ABIs and artifacts, its deployment records), see [Share contracts between projects](../sharing-contracts/).

If the named environment has no deployments (a misspelled name, or a network you have not deployed to yet), the export fails with a non-zero exit code and writes nothing. That is deliberate: the generated file is your app's source of truth for addresses, and it is usually already there from an export against another network, so succeeding without writing would leave the app pointing at that other network's contracts without saying so.

The module formats (`--named-exports`, `--tsm` / `--jsm`) emit one named export per deployment (`export const Token = ...`), so a deployment name has to be a valid JavaScript identifier there. A name like `Token-V2`, `My Registry` or `default` is refused with a message naming it, before any file is written, rather than writing a file that does not parse. The object formats (`--out` without `--named-exports`, `--ts`, `--js`, `--json`) keep names exactly as they are and have no such constraint.

### Checking the export against the chain (`--verify`)

Export reads files and writes files. It makes no network request, which is what lets it run in an offline CI build, and it also means it cannot tell that a deployment record is stale, that the chain it describes was reset, or that you are exporting an environment that is not the network your app will connect to. That failure usually surfaces much later, as a user's transaction reverting against an address holding no code.

`--verify` asks the chain first:

```bash
npx rocketh-export -e sepolia --ts ./src/contracts.ts --verify
```

It checks that the chain id the RPC reports matches the one recorded for the environment, and that every exported address has code. On failure it writes nothing and leaves the previous output alone, naming every contract at fault. A wrong chain id is reported on its own, because on the wrong network every address also looks empty. An unreachable node fails the export rather than skipping the checks: you asked for verification, and "could not check" is not "checked".

It is opt-in for exactly the reason above: an offline build must keep working, so verification is something you turn on before shipping, not something every build pays for. It needs an endpoint: the `rpcUrl` of the environment's `overrides`, else of its chain (or a provider passed to `run()` programmatically). When that is a [configuration variable](../reference/configuration/#configuration-variables), it is looked up then, and the password of a keystore is asked at most once. For a dev environment (declaring 31337 or 1337, with records made on a dev id), the endpoint is the one a `rocketh` run of that environment connects to: its `overrides.rpcUrl`, else the declared chain's `rpcUrl`, else the url in that chain's `info`.

### `linkedData` is public

Whatever you attach as `linkedData` on a deployment is stored in the deployment record and copied into every export, so it ends up in the frontend bundle you ship and in the repository if you commit your deployments. Treat it as public: it is a convenient place for a prefix, an admin address or a start block, and the wrong place for an API key, a private RPC URL with a token in it, or anything else you would not publish.

## Generating Documentation

The `@rocketh/doc` package generates reference documentation from your deployments, reading each one's ABI and the NatSpec carried in it:

```bash
npx rocketh-doc -e sepolia -o ./docs/contracts
```

A proxied contract saves three records (`MyContract`, `MyContract_Proxy`, `MyContract_Implementation`), so most projects want to filter the generated ones out:

```bash
npx rocketh-doc -e sepolia -o ./docs/contracts --except-suffix _Implementation,_Proxy
```

The suffixes are one comma-separated value.

Output is rendered through [Handlebars](https://handlebarsjs.com) templates. The bundled default is `public/default_templates/{{contracts}}.hbs` in the package: a file name containing `{{contracts}}` is expanded once per contract, so one template produces a page per contract. `-t` points at a folder of your own templates.

The text comes from the NatSpec in the artifacts the deployments were built from (`devdoc` and `userdoc`): compiler settings that drop it give pages with the right structure and no prose.

From code, `run(config, environment, {output, template, exceptSuffix})` does what the command does, `runFromFolder(folder, options)` reads a folder of records without a config, and `generateDocumentationData` builds the model only (methods, events and errors, with their signatures, selectors, ABI fragments and NatSpec), to render it with something other than Handlebars:

```typescript
import {run} from '@rocketh/doc';
import {readAndResolveConfig} from '@rocketh/node';

await run(await readAndResolveConfig({}), 'sepolia', {
	output: './docs/contracts',
	exceptSuffix: ['_Implementation', '_Proxy'],
});
```
