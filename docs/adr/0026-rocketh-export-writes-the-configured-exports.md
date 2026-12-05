---
status: accepted
---

# `rocketh-export` writes the configured exports, and a configured export covers every environment

The exports declared in `rocketh/config.ts` (`UserConfig.export`) were written only at the end of a deploy run, so a project whose generated contracts file is not committed (a fresh clone, a web build, a script attaching a frontend to an environment) had to repeat the file's path on a `rocketh-export` command line, or deploy, to get it back, and a `format` function could not be run at all outside a deploy. `rocketh-export` already loads the config module, so the functions are in hand: it now writes every configured export, through the deploy step's own renderer (`renderExportJob` in `@rocketh/node`), so for the same records, entry and environment the two write byte-identical files, `format` functions included. The path then lives only in the config, and a build script is `rocketh-export`.

To make that simple, a configured export no longer has a scope (maintainer decision). The `all` field (default `true`) and `namedExports` (which required `all: false`) are REMOVED, and refused by name when the config is loaded, with what to write instead: an entry always covers every environment, and a `format` function receives, besides the keyed data, the environment the export is written for, `format(deployments, {environment})`. A file of one environment, named exports included, is a `format` over `environment`.

## The rules, and why

- **`environment` is the run's own environment at the end of a deploy, the one `rocketh-export -e` names, and `undefined` otherwise** (a bare `rocketh-export`, or a deploy whose environment holds no deployment). It is that environment's entry of the keyed data, the same object, so its chain id is `environment.chain.id`. What a `format` does without one is up to it.
- **A `format` that returns `undefined` writes nothing for that call**, and its entry's previous file stays (not a failure, no notice). A file of one environment returns it when handed none, so a bare `rocketh-export` regenerating the all-environment files leaves that file alone, where returning `''` would blank it and throwing would fail the whole export (all or nothing). Any other non-string is still a failure.
- **`--verify` asks the chain once, before any entry is rendered: with `-e`, that environment only; without, every environment the files hold.** The export is about the environment `-e` names, and requiring every other environment's node to be reachable would make a verified export of one network depend on the others (a reset local node, say). Without `-e`, nothing narrows it, so everything the files hold is checked. With `all: false` gone, no entry ever needs `-e`, so `rocketh-export` with no `-e` always works, and `rocketh-export -e <environment>` reproduces what a deploy to that environment wrote: it is what a failed deploy step's message suggests.
- **`-e` naming an environment that holds no deployment is refused**, before any `format` is called, as `-e` is everywhere in `rocketh-export`: a typo would otherwise hand every `format` `undefined` and ship a file for no network.
- **Output flags ADD to the configured exports, as on the deploy commands, and `--only` leaves them out.** Every `rocketh-export` keeps the project's standing files current, whatever else it is asked for; `--only` is the way to write a one-off file without touching them, and is refused without an output flag (it would write nothing).
- **All or nothing.** Every file (the output flags' and the configured exports') is rendered, and with `--verify` checked first, before any is written; one failure writes nothing and names every failed entry (`configured export[<index>]` and its paths), as every other `rocketh-export` refusal leaves the previous files untouched. The deploy step stays per entry: there the deployment already happened, and the other files should follow it.
- **Nothing to export is a failure**, where the deploy step skips it with a notice: there is no run whose outcome a skip would protect, and an export that writes nothing is refused by `rocketh-export` in every other form.
- **`--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` are refused without an output flag.** They shape an output flag's file; an entry declares its own `bytecode` and `devChainName` and always covers every environment, so applying a flag to the entries, or ignoring it, would each surprise someone.
- **With no output flag and no configured export, nothing changes**: no `-e` and no `--all` is still the usage error, and `-e` alone is still "no output file specified".

## Considered Options

- **Keep `all: false` (and `namedExports`) on entries.** Rejected (maintainer decision): an `all: false` entry needs an environment, so `rocketh-export` would need `-e` for some configs and not others, refuse or skip the entry without it, and could not combine `--all --out` with the configured exports. Handing the environment to `format` gives the same capability with one shape of entry; the built-in single-environment file remains on the command line (`rocketh-export -e <env> --out`, `--export`).
- **Output flags REPLACE the configured exports.** Rejected: the deploy commands' flags add, and the two commands should agree; with entries no longer scoped, adding has no case that cannot work. `--only` covers the one-off file.
- **An explicit switch (`--configured`) to write the configured exports.** Rejected: they are what a project that declares them wants from every export, and the switch would be one more thing every build script carries.

## Consequences

- `ExportFormatter` is no longer generic: `(deployments: ExportedDeploymentsByChain, context: ExportFormatterContext) => string | undefined | Promise<string | undefined>`, with `ExportFormatterContext = {environment?: ExportedDeployments}`. ADR 0025's data is unchanged; what a formatter receives is amended there.
- A config written for the previous shape (`all`, `namedExports`) is refused when loaded, naming the entry and how to rewrite it.
- A failed configured export at the end of a deploy run (a `format` function included) is fixed with `rocketh-export -e <environment>`, not by deploying again; the deploy step's message says so. This amends ADR 0025, whose consequences said `rocketh-export` could not run a `format` function.
- `@rocketh/node` exports `exportConfiguredDeployments`, `renderConfiguredExports` and `ConfiguredExportError`, and the render-then-write building blocks (`renderDeployments`, `renderAllDeployments`, `writeExportFiles`); `@rocketh/export` exports `runConfigured`. `run` and `runAll` write only the outputs they are given, as `--only` does.
