---
status: accepted
---

# A fork run does not save, and asking it to is an error

A fork run reads the forked network's deployment records (`deployments/<network>`), because that is the environment it simulates (ADR 0014). Its writes are a rehearsal: addresses deployed on a fork, executions only a fork saw. ADR 0014 made a fork not save by default, but kept an explicit `saveDeployments: true` (`rocketh --is-fork --save-deployments`) as an escape hatch that "has to stay expressible". That hatch writes the rehearsal into the live network's own folder, where the next real run, an export and a frontend trust it, and no use case for it was ever recorded. We now refuse it: an explicit `saveDeployments: true` together with a fork is an error, raised before any script runs, in core (so every caller gets it), on the `rocketh` command (`--is-fork --save-deployments`) and on `hardhat deploy` (`--save-deployments true` with `HARDHAT_FORK`, which the task's own guard currently ignores without a word).

The error says what to do instead. A long-lived fork whose deployments should be kept is not a rehearsal of the live network, it is another environment: declare one (for example `mainnet-fork`, with the forked chain's id and the fork node's `rpcUrl`) and deploy to it without `--is-fork`. Its records then live in `deployments/mainnet-fork`, honestly, and it starts from its own records rather than mainnet's.

This supersedes the "explicit `saveDeployments` still wins" paragraph of ADR 0014's refinement. The rest of ADR 0014 stands. It lets other rules treat every fork run as one that saves nothing, without an exception: a fork run never exports (spec `export-inside-the-run`) and, by default, never asks for confirmation.

## Considered Options

- **Keep the hatch (ADR 0014).** Rejected: the one thing it enables is corrupting a live network's records with a rehearsal, and the legitimate wish behind it (keep a fork's deployments) is better served by a separate environment.
- **Save a fork somewhere else** (`deployments/<network>-fork`). Rejected again, as in ADR 0014: a folder named after the network but holding a fork's records invites being read as the network's, and a separate declared environment already gives the same result explicitly.
