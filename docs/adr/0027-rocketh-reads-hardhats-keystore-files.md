---
status: accepted
---

# `@rocketh/node` reads Hardhat's keystore files, a format Hardhat does not publish

A configuration variable in `localAccounts` is looked up by `@rocketh/node` as Hardhat looks up its own: the environment variable, then, outside CI, the development keystore, then the production one. Hardhat exports no function to read a keystore, and a Foundry project has no Hardhat to ask, so rocketh reads the FILES of `@nomicfoundation/hardhat-keystore`, from Hardhat's config folder, with its own implementation of their format. The files name their version, and any other than `hardhat-v3-keystore-1` is refused by name.

## Considered Options

- **A keystore of rocketh's own.** Rejected: a user of both tools would store each secret twice, under two passwords, and `configVariable('X')` would mean two things.
- **Calling the plugin when it is installed.** Rejected: the project this is for has none, its reading code is internal, and under `hardhat deploy` Hardhat's own hook already answers (ADR 0019).
- **`node:crypto` alone.** Not possible: the secrets are encrypted with AES-256-GCM-SIV, which Node does not offer. `@noble/ciphers`, the library the plugin uses, is a dependency of `@rocketh/node` only and is loaded when a secret is decrypted. The version is the one `viem` already installs.

## Consequences

- Writing the same files, for a project that has no Hardhat to create them, is ADR 0028.
- A new version of the format stops working until rocketh learns it, with a message naming both versions. It never falls through to another source, which could sign with another key.
- The HMAC over the file is checked before a secret is used. The names in it are read before that, to not ask for the password of a keystore that does not hold the variable; the worst a changed name does is "not found".
- Two places where Hardhat goes on are refusals here: a config folder that is relative (an empty `HOME`, a relative `XDG_CONFIG_HOME`), which would be in the project, and a keystore that is a symbolic link to nothing, or whose folder is one, which Hardhat takes as no keystore.
- The password is asked through `promptSecret`, an optional ability of `PromptExecutor` whose absence means that nobody can be asked (ADR 0007). `--skip-prompts` does not withhold it: a password is an input the run cannot go on without, and `hardhat deploy --skip-prompts` asks for it too.
- Tests that look up a configuration variable must point Hardhat's config folder at a temporary one, or they read the developer's own keystore.
