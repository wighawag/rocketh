---
status: accepted
---

# `rocketh keystore` writes Hardhat's keystore files, and only what it has verified

A project without Hardhat could read a secret from Hardhat's keystore (ADR 0027) and had no way to put one there. `@rocketh/node` now has `rocketh keystore set`, `list`, `delete` and `path`, which mirror the tasks of `@nomicfoundation/hardhat-keystore` and write its files, in its format (`hardhat-v3-keystore-1`). That file belongs to the user and may hold the secrets of every project of theirs, so rocketh changes it only after its password opened it and its HMAC matched, and replaces it in one step.

## Considered Options

- **A keystore of rocketh's own for projects without Hardhat.** Rejected as in ADR 0027: two stores for one name.
- **Asking the user to run `npx hardhat keystore` from a throwaway Hardhat project.** The status quo, and what this removes.
- **Offering `get`, as Hardhat does.** Rejected: nothing in rocketh needs a secret on the screen.
- **A subcommand of the `rocketh` program.** Rejected: its `-e` is required, and commander asks a parent's required options of a subcommand too. `keystore` as the FIRST word starts a program of its own. A deploy run takes no word there, so no run that worked before changes, `rocketh -e keystore` included.

## Consequences

- rocketh must write what Hardhat can read. hardhat-deploy's tests run the real plugin on what rocketh wrote, and rocketh on what the plugin wrote.
- The file is read again just before it is replaced, and a change made while the user was typing is a refusal. There is no lock, because Hardhat takes none: a write by another process between that read and the rename is still lost.
- A keystore that is a symbolic link stays one: the file it points to is replaced, from a temporary file in that file's folder. Hardhat replaces the link itself, which leaves the linked copy stale.
- What the user typed on the command line is never repeated in a message, since it may be the secret. A name that looks like a key is refused, although Hardhat accepts it.
- The files are created readable by their user only, where Hardhat leaves that to the umask.
