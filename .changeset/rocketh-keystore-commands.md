---
'@rocketh/node': minor
'rocketh': patch
---

`rocketh keystore set <name>` stores a mnemonic or a key in Hardhat's keystore, encrypted, with no Hardhat in the project: a Foundry project can now keep the secrets of its `localAccounts` there and name them with `configVariable('<name>')`. `list`, `delete <name>` and `path` come with it, and `--dev` for the development keystore. They behave as `npx hardhat keystore` does, on the same files and in the same format, so each tool reads what the other stored.

A password or a secret is typed at a prompt that shows nothing, and refused as an argument. One that is pasted with more than one line, a control character, a terminal escape sequence or an emoji is refused too, rather than stored as something else, and so is such a password when a deploy run asks for it. The keystore is shared by all of a user's projects, so nothing is written when the password is wrong, when the file was changed or is of another version, or when another command changed it meanwhile, and the file is replaced in one step. When it is a symbolic link, the file it points to is the one replaced and the link stays; a link that points nowhere is refused. So is an empty or relative `HOME` or a relative `XDG_CONFIG_HOME`, which would put the keystore in the project. A name that already exists needs `--force`.

`rocketh -e keystore` still deploys to an environment of that name. The message for a configuration variable that was not found now names the command.
