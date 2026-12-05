---
status: accepted
---

# The all-environment export is keyed by chain id, then by environment name

`rocketh-export --all` (and the writer behind it, `exportAllDeployments` / `collectAllDeployments` in `@rocketh/node`, which the deploy commands' `--export-all` and a config formatter will use) writes every environment into one file with the shape `{[chainId]: {[environmentName]: entry}}`. Each `entry` is exactly what the single-environment export writes for that environment (`chain`, `name`, `contracts`), and the chain id key is the decimal id recorded in the environment's `.chain`. A frontend reads the connected chain's environments with `deployments[chainId]`, and, when one chain carries several environments (a staging and a production on one testnet), lists them with `Object.values(deployments[chainId])` or picks one by name.

This shape is now a published format: frontends and formatters will be written against it, so changing it later breaks them.

**Why not hardhat-deploy v1's final shape, a list per chain id (`{[chainId]: Export[]}`).** The export is emitted `as const` so that viem infers every ABI. A keyed object gives `deployments[11155111].staging.contracts.Token` its literal type directly; a list needs a `find` by name and then narrowing a union of every environment on that chain, which is the boilerplate the typed export exists to remove. The keyed object also states in its structure that an environment name is unique, which it is: it is a folder name under the deployments folder.

**History.** v1 started with this keyed shape (hardhat-deploy 0.9.x to 0.10.3). It switched to the list in 0.10.4 (commit `ee100366da`, "simplify the export all format") after an issue asking for a list (wighawag/hardhat-deploy#248), and kept the chain-id key when asked to drop it, because a frontend looks up the connected chain (wighawag/hardhat-deploy#325). The list suited untyped JSON consumers iterating every network; the typed export makes the keyed object the better fit, and `Object.values` gives the list back where a consumer wants one.

## Considered Options

- **A list per chain id (v1 since 0.10.4).** Rejected for the typing reason above.
- **A flat object keyed by environment name.** Rejected: a frontend knows the chain its wallet is connected to, not an environment name, and v1's users asked to keep the chain-id key for exactly that lookup (wighawag/hardhat-deploy#325).
- **A list of every environment, no key.** Rejected for both reasons at once.

## Consequences

- Which environments are included: every folder under the deployments folder, skipping dotfiles and folders that hold no deployment record (a folder holding only a `.migrations.json` counts as none), so a consumer never depends on rocketh's folder layout. No environment holding a deployment is the existing `NoDeploymentsError` condition, with an empty `environmentName`, not an empty file.
- Only the object forms (`.ts`, `.js`, `.json`) exist for it. The named-export forms (`--named-exports`, `--tsm`, `--jsm`) are refused: they take the deployments' names, which collide across environments. One named export per environment would be a new format.
- The TypeScript output applies the single export's chain widening (`WidenChainOf`) to every entry, so an endpoint can still be injected at run time.
