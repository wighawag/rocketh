---
title: 'Scaffold-ETH 2 on native rocketh: an encrypted-keystore signer and a deployedContracts export'
slug: scaffold-eth-2-on-native-rocketh
humanOnly: true
needsAnswers: true
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) + the code; remaining work: `work/tasks/ready/` tasks.

<!-- open-questions -->

## Open questions

1. **Does the Scaffold-ETH 2 team want this shape?** Their maintainers said they would like Scaffold-ETH 2 to lean on native rocketh deployments and exports under the hood, as long as the top-level commands (`yarn deploy`, `yarn verify`, `yarn generate`) do not change. This spec is rocketh's half of that. Confirm the two pieces below with them before tasking, so we build what their wrappers would actually call.
2. **Keystore format.** Scaffold-ETH 2 stores `DEPLOYER_PRIVATE_KEY_ENCRYPTED` as an ethers v6 encrypted JSON wallet (`Wallet.fromEncryptedJson`), which is a Web3 Secret Storage (keystore v3) document. Support exactly that format (scrypt and pbkdf2 KDFs), or also Foundry's keystore files (`~/.foundry/keystores/<name>`, the same v3 format on disk)? Leaning: one protocol that takes the JSON either from an environment variable or from a file path, since both are v3.
3. **Where the password comes from.** At a terminal, rocketh's prompt executor can ask for it (hidden input). Without a terminal there is nobody to ask: fail naming the variable, or read a password variable? Leaning: fail, as the confirmation prompt does, and never read a password from the environment by default, because a password next to its keystore in `.env` is a plaintext key with extra steps.
4. **Where the frontend export runs.** As a new `rocketh-export` output (`--scaffold-eth <file>`, or a general `--format` with a named target) that Scaffold-ETH 2's wrapper or a final `runAtTheEnd` deploy script calls, or as a library function only? A deploy script would make `npx rocketh` and `hardhat deploy` both produce the file; a CLI flag keeps the export out of the deployment. Possibly both, one built on the other.
5. **Inherited-function metadata.** Scaffold-ETH 2's `generateTsAbis.ts` reads Hardhat's build info to record, per contract, which functions are inherited and from where (`inheritedFunctions`). rocketh's deployment records carry the ABI and metadata but not that map. Derive it from the solc metadata stored in the record, or require the build info, or leave that field out?

## Problem Statement

Scaffold-ETH 2's Hardhat flavor runs hardhat-deploy v2 on rocketh, but behind wrapper scripts of its own. `yarn deploy` decrypts the deployer key and hands it to Hardhat through an environment variable, then a wrapped deploy task regenerates `packages/nextjs/contracts/deployedContracts.ts`. Because those steps live outside rocketh, running rocketh's own commands in a Scaffold-ETH 2 project (`npx hardhat deploy`, `npx rocketh`, `rocketh-export`) silently does something different: Hardhat's default account signs, the frontend file is not updated, or the export has another shape. That makes rocketh's documentation and agent skill wrong for Scaffold-ETH 2 unless they special-case it, and it leaves Scaffold-ETH 2 maintaining code rocketh could own.

## Solution

Two rocketh features, each useful beyond Scaffold-ETH 2, that let its wrappers shrink while `yarn deploy` stays the same command:

1. **An encrypted-keystore signer protocol in `@rocketh/signer`**, registered in `signerProtocols` like `privateKey`, so a named account can be `keystore:env:DEPLOYER_PRIVATE_KEY_ENCRYPTED` (or a file path). rocketh decrypts it when the account is first used, prompting for the password through its prompt executor. Then `hardhat deploy` and `rocketh` both deploy with the project's own key, and the key never passes through an environment variable in plaintext.
2. **A Scaffold-ETH 2 output in `@rocketh/export`**: `deployedContracts.ts` in its `GenericContractsDeclaration` shape (chain id, then per contract its address, ABI, `inheritedFunctions` and `deployedOnBlock`), written from the deployment records, so the wrapped task can call it and a final deploy script can too.

Scaffold-ETH 2 then replaces `runHardhatDeployWithPK.ts` with a `keystore:` account in `rocketh/config.ts`, and `generateTsAbis.ts` with the export, in a pull request to scaffold-eth-2 opened once these ship and its maintainers agree.

## User Stories

1. As a Scaffold-ETH 2 developer, I want `npx hardhat deploy --network sepolia` and `yarn deploy --network sepolia` to deploy with the same key, so no command silently uses Hardhat's default account.
2. As an agent in a Scaffold-ETH 2 project, I want rocketh's own commands to produce the same result as the yarn scripts, so the rocketh-deploy skill needs no special case to be correct.
3. As a rocketh user outside Scaffold-ETH 2, I want to keep my deployer key in an encrypted keystore rather than as a plaintext private key in `.env`.
4. As a Scaffold-ETH 2 maintainer, I want to delete wrapper code that rocketh can own, without changing `yarn deploy`, `yarn verify` or `yarn generate`.

## Out of Scope

- Changing Scaffold-ETH 2's top-level commands, its Foundry flavor, or its account-management scripts (`yarn generate`, `yarn account`).
- Hardware wallets and remote signers (other protocols, later).
- The pull request to scaffold-eth-2 itself: it follows this spec, with its maintainers.

## Further Notes

Facts verified at scaffold-eth-2 `fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2`: `templates/solidity-frameworks/hardhat/packages/hardhat/scripts/runHardhatDeployWithPK.ts` (decrypts with `Wallet.fromEncryptedJson`, sets `__RUNTIME_DEPLOYER_PRIVATE_KEY`, runs `hardhat deploy --no-compile --skip-prompts`), `hardhat.config.ts.template.mjs` (`overrideTask("deploy")` calling `generateTsAbis()`), `scripts/generateTsAbis.ts` (reads `deployments/` and `artifacts/build-info`). The interim fix on rocketh's side, a Scaffold-ETH 2 reference in the `rocketh-deploy` skill, is task `scaffold-eth-2-page-and-skill-section`.
