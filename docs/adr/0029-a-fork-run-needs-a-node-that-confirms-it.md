---
status: accepted
---

# A fork run needs a node that confirms it is a fork

`--is-fork`, `HARDHAT_FORK` and a `{fork}` environment are claims about the node, and `whenForked.rpcUrl` can point at a live endpoint by mistake. A fork run inherits the forked environment's `localAccounts` (ADR 0019), so there it would sign with the production keys and broadcast, and it saves nothing (ADR 0023), so nothing would show it. We decided that such a run is refused unless its node confirms that it is a fork (`anvil_nodeInfo` or `hardhat_metadata`), whatever `--skip-prompts` and `confirm` say, and before any account is resolved. `createEnvironment` does it, since every path to a script goes through it.

It replaces a question: an unconfirmed fork used to ask as the live network would, and `--skip-prompts`, which rehearsals on CI use, skipped both the question and the check.

The price is that a fork service whose node answers neither method cannot be used as a fork run, although it is one. It can be declared as an environment of its own and deployed to as an ordinary run, without the forked network's records.

ADR 0030 has since made a fork run not sign by default, so on a live endpoint the run described above would sign nothing. The check stays: a run may be told to sign, a live node may hold keys of its own, and a claim that is wrong is better refused before a secret is read than at the first transaction.

## Considered Options

- **Keep the question, and refuse only when nobody can be asked.** Rejected: the user already said it was a fork, so a prompt repeating it is answered yes by habit, and the cost of a wrong yes is real transactions from production accounts.
- **Check only the runs that sign with local accounts.** Rejected: a `privateKey:` account has the same risk, and one rule for every fork run is easier to rely on.
- **A setting to trust a node that cannot confirm.** Rejected for now: it would be set once and then cover the day the endpoint is wrong. It can be added if a fork service needs it.
