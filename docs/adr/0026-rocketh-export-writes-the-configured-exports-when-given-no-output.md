---
status: accepted
---

# `rocketh-export` writes the configured exports when given no output flag

The exports declared in `rocketh/config.ts` (`UserConfig.export`) were written only at the end of a deploy run, so a project whose generated contracts file is not committed (a fresh clone, a web build, a script attaching a frontend to an environment) had to repeat the file's path on a `rocketh-export` command line, or deploy, to get it back, and a `format` function could not be run at all outside a deploy. `rocketh-export` already loads the config module, so the functions are in hand: with NO output flag (`--out`, `--ts`, `--js`, `--json`, `--tsm`, `--jsm`) and at least one configured export, it writes every configured export, through the deploy step's own renderer (`renderExportJob` in `@rocketh/node`), so for the same records and entry the two write byte-identical files, `format` functions included. The path then lives only in the config, and a build script is `rocketh-export` (or `rocketh-export -e <environment>`).

## The rules, and why

- **An output flag REPLACES the configured exports** (where a deploy command's `--export` / `--export-all` ADD to them). `rocketh-export -e <env> --ts <path>` already exists in projects' scripts and writes that one file; making the flags add would make every such script also rewrite the configured files, a silent behaviour change. A deploy run regenerates the standing files because the deployment changed them; an explicit `rocketh-export` invocation names what it wants. Writing both is two commands; no combining flag was added.
- **An entry with `all: false` needs `-e`, and its absence is REFUSED, not skipped.** Such an entry is the file of one environment; without one, skipping it would end a build green while the file is missing or stale, the silence `rocketh-export` refuses everywhere else. The refusal names the entry and comes before any record is read or any `format` called. `-e` is accepted, and unused, by an entry that exports every environment, so `rocketh-export -e <environment>` fits every config: it is what a failed deploy step's message suggests. (It can still fail where the deploy step skipped, for an environment holding no deployment: see below.)
- **All or nothing.** Every entry is rendered (and, with `--verify`, checked against each environment's chain) before any file is written; one failure writes nothing and names every failed entry (`configured export[<index>]`, its scope and paths), as every other `rocketh-export` refusal leaves the previous files untouched. The deploy step stays per entry: there the deployment already happened, and the other files should follow it.
- **Nothing to export is a failure**, where the deploy step skips it with a notice: there is no run whose outcome a skip would protect, and an export that writes nothing is refused by `rocketh-export` in every other form.
- **`--all`, `--named-exports`, `--bytecode` and `--dev-chain-name` are refused without an output flag.** Each entry declares its own scope and shape (`all`, `namedExports`, `bytecode`, `devChainName`); applying a flag to every entry, or ignoring it, would each surprise someone.
- **With no output flag and no configured export, nothing changes**: no `-e` and no `--all` is still the usage error, and `-e` alone is still "no output file specified".

## Considered Options

- **The flags ADD, as on the deploy commands.** Rejected: it changes what every existing `rocketh-export --ts` script writes, and an explicit export command naming its output has no standing file to keep fresh.
- **An explicit switch (`--configured`) instead of "no output flag".** Rejected: the configured exports are the only sensible meaning of a bare `rocketh-export` in a project that declares them, and the switch would be one more thing every build script carries.
- **Skip an `all: false` entry without `-e`, with a notice.** Rejected for the stale-file reason above; a project that wants only its all-environment files regenerated without naming an environment declares no `all: false` entry, or passes `-e`.

## Consequences

- A failed configured export at the end of a deploy run (a `format` function included) is fixed with `rocketh-export -e <environment>`, not by deploying again; the deploy step's message says so. This amends ADR 0025, whose consequences said `rocketh-export` could not run a `format` function.
- `@rocketh/node` exports `exportConfiguredDeployments` and `ConfiguredExportError`; `@rocketh/export` exports `runConfigured`, which connects `--verify` over JSON-RPC as `run` and `runAll` do.
