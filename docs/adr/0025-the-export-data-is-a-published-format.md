---
status: accepted
---

# The export data is a published format, with a listed shape and a stability promise

A config export entry may give a `format` function (`UserConfig.export[].format`), which receives the export data and returns the file's contents. A project with its own frontend schema then keeps only the code for that schema, instead of a scraper of `deployments/`, which depends on rocketh's folder layout, an internal detail (a run-once script's `.migrations.json` in the same folder breaks a scraper that takes every `.json` file for a contract). For that to hold, the data handed to a formatter has to be something a project can write code against and keep: so the export data is a PUBLISHED format (maintainer decision), in the manner of the deployment record (ADR 0015). The commitment is the DATA, not a function: `loadDeploymentsFromFiles` and the export's internal on-chain verify helper are not part of the formatter's contract, and the layout of `deployments/` stays an internal detail.

The data is exactly what the built-in formats serialize, so the same promise covers the files `rocketh-export`, `--export`, `--export-all` and a configured export without `format` write (their object forms; the named-export form, one `export const` per deployment plus `chain`, carries the same `chain` and per-deployment fields).

## The promise

For every field listed below: **it is not removed, renamed, or given a different meaning in any 0.x release.** As in ADR 0015, every package is 0.x and the release tooling keeps it there, so "without a major version" would promise nothing; the listed fields are FROZEN for the whole 0.x line, and such a change can only come with 1.0 or a later major. The promise binds `@rocketh/node`, which builds the data (`packages/rocketh-node/src/export.ts`, `assembleEnvironmentExport` and `collect`), and `@rocketh/core`, which defines its types. Adding a field is not breaking. Turning an "always" field into an optional one is a removal for the data that loses it, so it is breaking.

**No version field in the data** (maintainer decision): the promise is the version. A formatter does not branch on a version, because within 0.x there is only one shape, and a change that needs a version is a major.

**Absent means absent, or `undefined`.** An optional field with nothing to say is never `null`, an empty string or a placeholder. In the object a formatter receives it may be present with the value `undefined` (`bytecode` without `bytecode: true`, for instance); a serialized format omits it, as `JSON.stringify` does.

This is the maintainer's current policy. If it changes, it changes through a new ADR that supersedes this one and is published before the release that relies on it.

## Shape

The types are `ExportedDeploymentsByChain`, `ExportedDeployments` and `ContractExport`, defined in `@rocketh/core` (`packages/rocketh-core/src/types.ts`) and re-exported by `@rocketh/node` and `@rocketh/export`. They are defined in core, not beside the writer, because `UserConfig` types `format` with them and core cannot import from `@rocketh/node` (the dependency runs the other way). `format` is typed `ExportFormatter = (deployments: ExportedDeploymentsByChain, context: ExportFormatterContext) => string | undefined | Promise<string | undefined>` (`undefined`: write nothing for that call), with `ExportFormatterContext = {environment?: ExportedDeployments}`. (Amended by ADR 0026. As first written, `format` took one argument, `ExportFormatter<Data> = (data: Data) => ...`, with `Data` chosen by the entry's `all`, which ADR 0026 removed.)

### What a formatter receives

| Received                                | Data                                                                                                                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deployments` (first argument)          | `ExportedDeploymentsByChain`: `{[chainId]: {[environmentName]: ExportedDeployments}}`, keyed by the decimal chain id as recorded, then by environment name (ADR 0024); every environment holding a record |
| `context.environment` (second argument) | `ExportedDeployments`: the environment the export is written for (the deploy run's, or `rocketh-export -e`'s), the same object as its entry in `deployments`; `undefined` when there is none (ADR 0026)   |
| `bytecode`, `devChainName`              | applied as for a built-in format (`rocketh-export --bytecode`, `--dev-chain-name`)                                                                                                                        |

### `ExportedDeployments` (one environment)

| Field       | Asserts                                                                            | Presence |
| ----------- | ---------------------------------------------------------------------------------- | -------- |
| `chain`     | The chain the environment's records were written on, see below                     | always   |
| `name`      | The environment's name                                                             | always   |
| `contracts` | Every deployment of the environment, keyed by deployment name (a `ContractExport`) | always   |

### `ContractExport` (one deployment)

| Field        | Asserts                                                                                  | Presence                      |
| ------------ | ---------------------------------------------------------------------------------------- | ----------------------------- |
| `address`    | The record's `address` (ADR 0015)                                                        | always                        |
| `abi`        | The record's `abi` (the merged ABI on a proxy, diamond or router record)                 | always                        |
| `linkedData` | The record's `linkedData`                                                                | when the record has it        |
| `startBlock` | The block number of the record's `receipt`, as a number: where an indexer starts syncing | when the record has a receipt |
| `bytecode`   | The record's `bytecode`                                                                  | only with `bytecode: true`    |
| `argsData`   | The record's `argsData`                                                                  | only with `bytecode: true`    |

### `chain`

| Field                                                             | Asserts                                                                                                                                                                               | Presence                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `id`                                                              | The chain id recorded for the environment (for a dev folder, ADR 0020, its own recorded id)                                                                                           | always                               |
| `name`                                                            | The configured chain's name, or `devChainName` for a dev folder with an id in the local dev range                                                                                     | always                               |
| `nativeCurrency`                                                  | As configured                                                                                                                                                                         | always                               |
| `rpcUrls`                                                         | Only the urls the config states (a public default only with `includeDefaultRPCUrlsInChainInfos`); for an id in the local dev range, each default url carries the query `chainId=<id>` | always (`default.http` may be empty) |
| `properties`                                                      | The chain's configured `properties` (or `defaultChainProperties`)                                                                                                                     | always (may be empty)                |
| `genesisHash`                                                     | The genesis hash recorded for the environment                                                                                                                                         | when recorded                        |
| `blockExplorers`, `contracts`, `sourceId`, `testnet`, `chainType` | As configured (viem's chain entry with the user's on top)                                                                                                                             | when the chain's config has them     |

**Chain data only.** A field whose value held a function anywhere in it (viem's `formatters`, `serializers`, `fees`, `extend` on OP-stack, Celo and zkSync chains) is never in the data; any other field viem's chain entry carries passes through but is promised nothing unless listed here.

## Considered Options

- **Expose `loadDeploymentsFromFiles` (the reader of `deployments/`) or the verify helper as the formatter's input.** Rejected: that publishes the folder layout and the record reading, which is exactly what a project should stop depending on, and it hands the formatter records where it wants the export's shape.
- **A version field in the data.** Rejected (maintainer decision): within 0.x there is one shape, frozen by this ADR, so a version would be a constant nobody can branch on.
- **Define the types beside the writer, in `@rocketh/node`.** Not possible: `UserConfig` in `@rocketh/core` types `format` with them, and core cannot depend on `@rocketh/node`. `@rocketh/node` and `@rocketh/export` re-export them, so their existing importers see no change.
- **A synchronous `format` only.** Rejected: a project's exporter commonly pretty-prints its file with prettier, whose `format` is async since prettier 3, and the end-of-run step is already async; the result is awaited.

## Consequences

- `format` is a config entry field only. A failed `format` (it throws, rejects or returns no string) is an export failure of the end-of-run step: every export is attempted, then the run exits non-zero, naming the entry and its path, with the previous file untouched. (Amended by ADR 0026: `rocketh-export` writes the configured exports, `format` functions included, so the fix is `rocketh-export -e <environment>`, not another deploy. As first written, this said `rocketh-export` had no way to run a `format` function, and that re-running the deploy was the way to rewrite its file.)
- With `format`, the path's extension picks nothing: the string is written as is, to every path. (As first written: `namedExports` with `format` was refused when the config was loaded; ADR 0026 removed `namedExports` from configured exports altogether.)
- A field added to the export later (by a new option or a new record field) reaches formatters too; that is why adding is not breaking, and why a formatter should ignore fields it does not know.
