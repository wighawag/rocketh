---
title: 'Local accounts per environment: one account config for every chain, signed by rocketh'
slug: environment-accounts
---

> Launch snapshot: records intent at creation, NOT maintained. Current truth: `docs/adr/` (decisions) and the code; remaining work: `work/tasks/ready/` tasks. (The technical-detail sections below are trimmed by `to-task` once the work is tasked: they move into tasks or ADRs, and this spec settles to its durable framing of Problem, Solution, User Stories and Out of Scope.)

> Tasked into the tasks of `work/tasks/` whose `spec:` is `environment-accounts`. Checked against the code first; three things were corrected or added: a secret may be a CONFIGURATION VARIABLE (stories 23 to 25, asked for by the maintainer), a mnemonic or key may be typed `undefined` (`process.env.X` is, so the example below did not compile under `strict`), and an explicit `undefined` at one layer does not undo a broader one. Story 19 is delivered by spec `in-process-chain`, which consumes this setting and is `taskedAfter` this one.

## Problem Statement

A named account given by index (`deployer: 0`) means the node's own account at that index, the ones it lists in `eth_accounts`. That works on a dev node, which holds keys, and fails on a real network, whose RPC endpoint holds none. To deploy outside Hardhat, a user therefore gives every account a per-network signer string (`sepolia: \`privateKey:${process.env.DEPLOYER_PRIVATE_KEY}\``) and registers the `privateKey` protocol from `@rocketh/signer`; forgetting the registration is its own error (`private-key-without-protocol`). There is no way to give a mnemonic at all: `@rocketh/signer` has only `privateKey`. A Hardhat user does it the other way round, in `hardhat.config.ts` (`accounts: {mnemonic}` on the network), and gets indices that work on every network, but the config then lives in Hardhat and does not carry over to a run without it.

So the same project configures its accounts in two places with two models, and the one that works without Hardhat is the more verbose and the less capable. The in-process chain (spec `in-process-chain`) adds a third: `@webevm/devnode` takes its own `accounts` option, and nothing says how rocketh's config would reach it.

## Solution

An environment can declare its **local accounts**: the accounts rocketh holds the keys of and signs for itself, given as a mnemonic (with optional `passphrase`, `count`, `path`, `initialIndex`) or a list of private keys, in the shape Hardhat's network config and `@webevm/devnode` use. When it does, index `i` is local account `i`, signed by rocketh; when it does not, index `i` is the node's `eth_accounts[i]`, exactly as today. The setting, `localAccounts`, is a chain setting, so it is declared per environment (`environments.<name>.overrides`), on a chain for every environment on it (`chains[<id>]`), or for forks only (`environments.<name>.whenForked`), with the usual most-specific-wins layering, and `null` at any layer means "none here: an index is the node's account".

```ts
export const config = {
	environments: {
		sepolia: {chain: 11155111, overrides: {localAccounts: {mnemonic: process.env.MNEMONIC_SEPOLIA}}},
		mainnet: {chain: 1, overrides: {localAccounts: [process.env.DEPLOYER_KEY]}},
	},
	accounts: {
		deployer: 0, // the same line on every network
		admin: {default: 1, mainnet: '0x1111111111111111111111111111111111111111'}, // a Safe
	},
	data: {},
} as const satisfies UserConfig;
```

The defaults are Hardhat's, anvil's and devnode's (derivation path `m/44'/60'/0'/0`, `count` 10, `initialIndex` 0), so mnemonic index `i` is the same address in rocketh, on anvil, on Hardhat and in-process. Core rocketh does the deriving and the signing, so the same `rocketh/config.ts` works under the `rocketh` CLI, under `hardhat deploy`, in vitest, in a browser and in-process, with no `signerProtocols` entry. Signer protocols remain for external signers (a hardware wallet, a KMS). And because core can now sign locally, a bare private key in a named account, or a `privateKey:` string, no longer needs the `privateKey` protocol registered either.

## User Stories

1. As a rocketh CLI user, I want to give an environment a mnemonic and have `deployer: 0` resolve to its first account, so that I configure a live network the way I configure a dev node.
2. As a rocketh CLI user, I want to give an environment a list of private keys instead, so that a project without a mnemonic works the same way.
3. As a user, I want to write no `signerProtocols` entry for this, in any runtime (CLI, hardhat-deploy, vitest, browser), so that a config that type-checks works wherever rocketh runs.
4. As a user, I want a bare private key or a `privateKey:` string in a named account to work without registering the `privateKey` protocol, so that the existing per-account form loses its registration step too.
5. As a user who registered my own `privateKey` protocol, I want it to keep winning, so that nothing changes for me.
6. As a user, I want the same index to be the same address in rocketh, on anvil, on Hardhat and in-process when they share a mnemonic, so that addresses do not change with the tool.
7. As a user, I want the setting per environment, so that a staging and a production environment on one chain use different keys.
8. As a user, I want to declare it once on a chain and override it in one environment, so that it follows the same layering as every other chain setting.
9. As a user rehearsing on a fork, I want the forked environment's local accounts inherited by default, so that the rehearsal deploys from the same addresses as the real run, as `HARDHAT_FORK` already does with the forked network's mnemonic.
10. As a user rehearsing on a fork without the production secret, I want `whenForked: {localAccounts: null}` to make an index the node's account again, so that I can rehearse with the node's accounts and impersonation.
11. As a user, I want `null` to undo a broader declaration at any layer (`chains[<id>]` under `overrides`, say), so that one environment can opt out.
12. As a user, I want an environment with no such setting to behave exactly as today, so that nothing changes for a project that does not use it.
13. As a user, I want per-account definitions (an address, a `privateKey:` string, a protocol string, a reference, `null`) to keep working alongside it, so that a Safe on mainnet or a Ledger deployer is still one line.
14. As a user, I want a missing mnemonic or key (an unset environment variable) to stop the run before any script runs, naming the environment and the layer and never printing the value, so that a typo in `.env.local` is not a silent fallback to the node's accounts.
15. As a user, I want an index beyond the declared list to fail with the same collected error as the other unresolvable accounts, so that I see every problem in one run.
16. As a user, I want a notice when the node also lists accounts and they differ from the declared ones, so that I know which ones the run used.
17. As a hardhat-deploy user, I want the same setting to work under `hardhat deploy`, winning over the hardhat network's `accounts`, so that one config file serves both commands.
18. As a hardhat-deploy user who sets nothing, I want my hardhat network's accounts to keep working, so that the change costs me nothing.
19. As a user of the in-process chain, I want it created with the environment's local accounts when declared, funded at genesis, so that the in-process run and the live run use the same addresses.
20. As a user, I want transactions from these accounts recorded as locally signed (`signerOnly`) in captured transactions and treated as signable without the node, so that the unknown-signer and fork logic reason from the truth.
21. As a browser user who never declares local accounts, I want my bundle not to carry the derivation code, so that the feature costs nothing when unused.
22. As a maintainer, I want no layer in front of the RPC that intercepts `eth_sendTransaction`, so that fees, nonces and transaction types keep one home in rocketh's broadcast path.

23. As a Hardhat user, I want to write `localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}` with Hardhat's own `configVariable`, so that a secret in `hardhat-keystore` never has to be in an environment file.
24. As a user, I want a configuration variable resolved only when the run is on that environment and one of its accounts needs a key, so that another environment's secret is never asked for.
25. As a `rocketh` CLI, vitest or CI user, I want the same config line to read the environment variable of that name, so that one `rocketh/config.ts` serves every runtime.

### Autonomy notes

- **`humanOnly`:** not set. The tasks are agent-buildable.
- **`needsAnswers`:** not set. The three launch questions (where derivation lives, the name, fork behaviour) were answered by the maintainer on 2026-11-21 and are recorded below.

## Implementation Decisions

- **Core rocketh derives and signs.** The setting is declared in `@rocketh/core`'s types, so every runtime honours it, with no registration. `rocketh` declares `viem` as its own dependency (already shipped in every rocketh bundle: `@rocketh/core` imports it at runtime) and uses `viem/accounts` (`mnemonicToAccount`, `privateKeyToAccount`) through a DYNAMIC import, made only when a local account or a private key has to be resolved, so a bundle that never declares one does not carry the BIP-39/BIP-32 code (ADR 0002). Each local account resolves to a `signerOnly` signer: an EIP-1193 signer answering `eth_accounts` and `eth_signTransaction`, the contract the broadcast path already uses for `privateKey`.
- **The lazy import targets a rocketh-owned module, never the `viem/accounts` namespace.** A bundler cannot tree-shake a dynamically imported barrel, so `import('viem/accounts')` would cost the whole namespace. Measured on 2026-11-21 with esbuild 0.28.2, viem 2.55.13, minified and gzipped: core `rocketh` alone is 26.2 KB; a lazy chunk made from `import('viem/accounts')` is 77.6 KB; a lazy chunk from a small rocketh module that statically imports only `mnemonicToAccount` and `privateKeyToAccount` adds about 28 KB in total (54.8 KB against 26.2 KB when bundled eagerly, 28.6 KB for both functions and 22.0 KB for `privateKeyToAccount` alone), and leaves the entry chunk unchanged (21.6 KB against 21.5 KB). So the derivation and signing live in one internal module, imported dynamically only from the resolution branches that need a key, and a web app that declares no local account pays nothing. One task should add a check that keeps it that way (the entry chunk of a browser build not growing when the module is added). For comparison, `@eip-1193/signer`, which the playground already registers through `@rocketh/signer`'s `privateKey`, is 31.7 KB on its own, so core signs with viem's account directly rather than through it.
- **viem, not the noble and scure libraries directly.** rocketh asks a local signer for `eth_accounts` and `eth_signTransaction` only, so a minimal signer on `@noble/curves`, `@noble/hashes`, `@scure/bip32` and `@scure/bip39` was measured too (same conditions, marginal over core's 26.2 KB): secp256k1 signing and keccak +11.9 KB, plus mnemonic derivation +18.3 KB, plus viem's `serializeTransaction` +25.0 KB, against +28.6 KB for viem's two account functions. With viem's serializer the saving is 3.6 KB, on a lazy chunk, bought with four direct dependencies whose versions must track viem's (viem 2.55.13 pins `@noble/curves` 1.9.1, while 2.3.0 is also in the tree, through `@webevm/devnode`), or a dapp that also uses viem bundles both. The larger saving, about 10 KB, needs rocketh's own encoding of every transaction type it sends (legacy, EIP-1559, and EIP-7702 authorization lists), which is new code exactly where a mistake costs funds. Rejected on both counts; a dapp already using viem's accounts shares the whole chunk instead.
- **The built-in `privateKey`.** With local signing in core, a bare 64-hex key and a `privateKey:<key>` string resolve without registration; a user-registered `signerProtocols.privateKey` still wins. The `private-key-without-protocol` failure reason is retired. `@rocketh/signer`'s `privateKey` stays exported, for compatibility.
- **The name is `localAccounts`**, viem's term for an account whose key the client holds and signs with, and distinct from the top-level `accounts` (the named accounts). The named-accounts page says in its first paragraph which is which.
- **It is a chain setting.** A new optional key on `ChainUserConfig` (a `@rocketh/core` type change, approved by the maintainer with this spec). Because `overrides` and `whenForked` are `Omit<ChainUserConfig, 'info'>`, it is accepted at all three layers with no new layering code, and resolved like `rpcUrl`: the most specific layer that sets it wins, replaced whole, never merged.
- **Its value:** `{mnemonic: Secret, passphrase?: Secret, count?: number, path?: string, initialIndex?: number}`, a readonly list of `Secret`s (32-byte private keys in hex, the `0x` optional, as in Hardhat, and blanks around them ignored), or `null`, where `Secret` is `string | undefined | ConfigurationVariable`. `undefined` is in the type only because `process.env.X` has it; an undefined or empty secret is an error, never "nothing declared", except that an explicit `passphrase: ''` means no passphrase. `localAccounts: undefined` itself means "not set at this layer" and leaves a broader layer's value in place. `null` is an explicit "none at this layer", which overrides a declaration at a broader layer, as `null` means "absent on this network" for a named account. Defaults: `passphrase` `''`, `count` 10, `path` `m/44'/60'/0'/0`, `initialIndex` 0, account `i` at `<path>/<initialIndex + i>`, as in Hardhat, anvil and `@webevm/devnode` 0.1.0 (its README, "Options").
- **A secret may be a configuration variable**, in EXACTLY the shape Hardhat's `configVariable(name, format?)` returns: `{_type: 'ConfigurationVariable', name, format?}` (`hardhat/types/config`, 3.12.0). It is plain data, so rocketh's types accept Hardhat's value structurally with no dependency on Hardhat, and rocketh exports a `configVariable` of its own for projects without it. A plain `process.env.X` cannot do this job: it is read when the config module loads, before rocketh knows the environment and before anything can ask for a password.
- **The RUNTIME resolves it, core only asks.** Core cannot read files or the process environment in a browser (ADR 0002), so `ExecutionParams` carries an optional resolver (name in, value or "not found" out), as it carries `promptExecutor`. `@rocketh/node` supplies one that reads the environment variable of that name; hardhat-deploy supplies one that asks Hardhat's own configuration-variable hook, so whatever plugin the project uses (`hardhat-keystore` or another) answers, with its own precedence and its own password prompt. With no resolver, a variable that is needed is an unresolvable account.
- **Resolved lazily, once.** Only the winning layer's secrets, only when a named account of the run resolves to an index, and once per variable per run. Resolution happens with the other accounts, so before the run's confirmation question.
- **Reading Hardhat's keystore from the `rocketh` CLI, without Hardhat, is not in this spec**: it is task `rocketh-cli-reads-hardhats-keystore`, another resolver behind the same seam (its dependency, `@noble/ciphers`, is approved by the maintainer).
- **Index resolution.** When the resolved chain config declares local accounts, index `i` resolves to local account `i` as a `signerOnly` signer and the node's `eth_accounts` is not consulted for it; otherwise (nothing declared, or `null`) index resolution is unchanged (`packages/rocketh/src/environment/index.ts`, the `typeof accountDef === 'number'` branch of `getAccount`). Every other definition form is unchanged.
- **Forks inherit it**, like every chain setting (ADR 0014's layering: `chains[<forked id>]`, then `overrides`, then `whenForked`). This matches hardhat-deploy today: `addForkConfiguration` (`packages/hardhat-deploy/src/helpers.ts`) copies the forked network's mnemonic into the fork network, so `HARDHAT_FORK=mainnet` already deploys from the production addresses when `MNEMONIC_mainnet` is set. The declared accounts hold their real balances on the fork, so nothing needs funding. `whenForked: {localAccounts: null}` opts out.
- **Errors join the existing collected error** (`UnresolvableAccountsError`, `packages/rocketh/src/environment/unresolvableAccounts.ts`): new reasons for an index beyond the declared list and for an empty or invalid mnemonic or key, with remedies that name the environment and the layer. Nothing secret is ever printed, per the existing rule there.
- **The notice** for a node listing different accounts is printed once per run on the console (ADR 0009).
- **Funding: none.** rocketh never sets a balance for these accounts on a node it did not create: on anvil or Hardhat with a different mnemonic they start empty, and the user funds them or uses the node's. The in-process chain is the exception only because rocketh creates that node, and it passes the declared accounts to `createDevNode`, which funds them at genesis.
- **Under hardhat-deploy** the declared setting wins over the hardhat network's `accounts`, and with none declared the hardhat network's accounts are the node's `eth_accounts`, as today. hardhat-deploy's `MNEMONIC_<network>` helpers stay, and the docs present `localAccounts` as the recommended way for new projects.
- **No RPC front layer.** The rationale, and the meaning of an index this establishes, is ADR 0019 (`docs/adr/0019-an-index-names-the-environments-account-and-rocketh-signs-for-it.md`).

## Testing Decisions

- Integration tests through `createTestEnvironment` (the real environment against the mock provider): a mnemonic resolves index 0 to the anvil address `0xf39f...2266` and the transaction leaves through the `signerOnly` path (`eth_sendRawTransaction`), with the node's `eth_accounts` ignored; a list of keys; the layering (`chains` under `overrides` under `whenForked`); `null` undoing a broader layer; a fork run inheriting, and `whenForked: {localAccounts: null}` opting out; an index beyond `count`; an unset mnemonic, asserting the value is absent from the message; the notice; no declaration behaving as before.
- A bare private key and a `privateKey:` string resolving with no `signerProtocols`, and a registered `privateKey` protocol still being the one called.
- hardhat-deploy: one test that a declared setting wins over the hardhat network's accounts.
- A type-level test that a wrong value shape fails `tsc`.
- A configuration variable: resolved through the injected resolver; not asked for when it belongs to another environment, to a layer that lost, or when no account is an index; asked for once for two indices; "not found" reported by variable NAME, with the value absent from every message; Hardhat's real `configVariable()` accepted by the type and by the run.

## Out of Scope

- Configuration variables anywhere but `localAccounts` (`rpcUrl`, a named account's own definition). The seam allows it later.
- Funding declared accounts on a node rocketh did not create (decided: nothing for now).
- A `mnemonic:` per-account signer protocol: the environment setting covers the need.
- Changing Hardhat's own account mechanism or hardhat-deploy's network helpers.
- The in-process chain itself: spec `in-process-chain`, which consumes this setting.

## Further Notes

Spec `in-process-chain` is `taskedAfter` this one: its devnode is created from `localAccounts`, which settles the two points its tasking had left open (how named accounts declared otherwise than by index are funded in-process, and where devnode options live in the config). This spec replaces the earlier idea of a `mnemonic:` signer protocol (a mnemonic is now an environment setting, not a protocol), and carries its one remaining point: `@rocketh/signer`'s `package.json` description says "Attach private-key and mnemonic signers" while it ships only `privateKey`. A task here should correct that sentence. A signing front for any RPC, configured outside rocketh, is the separate idea `work/notes/ideas/local-accounts-rpc-front.md`. Docs to update when it lands: `documentation/named-accounts/` (the definition table, the `privateKey` registration, and "Named accounts on a real network", including the `UnresolvableAccountsError` remedy text), `documentation/environments/`, `documentation/fork-runs/` (what a fork inherits), `documentation/reference/configuration/`, the hardhat-deploy migration page, the `rocketh-deploy` agent skill, and the `index` sense in `CONTEXT.md`.
