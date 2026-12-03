---
title: 'A Scaffold-ETH 2 page, and a rocketh-deploy reference that works through its yarn commands'
slug: scaffold-eth-2-page-and-skill-section
spec: agent-skill-for-rocketh-users
blockedBy: []
covers: [1, 4, 5]
---

## What to build

The `rocketh-deploy` skill claims the Hardhat flavor of Scaffold-ETH 2 (its description says so), but its setup references send an agent around Scaffold-ETH 2's wrappers. Scaffold-ETH 2 runs hardhat-deploy v2 on rocketh, behind its own top-level commands. An agent that follows `references/hardhat-deploy.md` there deploys with the wrong key, never regenerates the frontend's contract file, and looks for env variables and network names that do not exist. Write the page first, then the reference that cites it.

1. **`hardhat-deploy/scaffold-eth-2/index.md`** (title "Scaffold-ETH 2"), added to `hardhat-deploy/_sidebar.yaml` under "Using hardhat-deploy", and linked from `hardhat-deploy/index.md`. It says what Scaffold-ETH 2's Hardhat flavor wraps and which command to use for what, with each claim cited to the Scaffold-ETH 2 source at a commit.
2. **`skills/rocketh-deploy/references/scaffold-eth-2.md`**, and in `SKILL.md`'s list of setup references a FIRST entry: "the project has `packages/hardhat/scripts/runHardhatDeployWithPK.ts` (Scaffold-ETH 2's Hardhat flavor): [references/scaffold-eth-2.md]". The reference carries the decision rules (which command, what to confirm with the user, what not to run) and links the page. Every rule in `SKILL.md` still applies; only the commands and names change.

## Facts to build on (verified at scaffold-eth-2 `fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2`; re-check each before citing it)

- **`yarn deploy`** (root `package.json` forwards to the `@se-2/hardhat` workspace) runs `hardhat compile && tsx scripts/runHardhatDeployWithPK.ts` ([package.json](https://github.com/scaffold-eth/scaffold-eth-2/blob/fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2/templates/solidity-frameworks/hardhat/packages/hardhat/package.json)). The wrapper ([runHardhatDeployWithPK.ts](https://github.com/scaffold-eth/scaffold-eth-2/blob/fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2/templates/solidity-frameworks/hardhat/packages/hardhat/scripts/runHardhatDeployWithPK.ts)) refuses `--network=<name>` (only `--network <name>`); without `--network` the network is `HARDHAT_NETWORK` or `default`. For any network other than `default` / `hardhat` it needs `DEPLOYER_PRIVATE_KEY_ENCRYPTED` (made by `yarn generate` or `yarn account:import`), prompts for its password, and passes the decrypted key to Hardhat as `__RUNTIME_DEPLOYER_PRIVATE_KEY`. It then runs `hardhat deploy --no-compile --skip-prompts` with the remaining arguments (so `--tags` works).
- **Always `--skip-prompts`.** So rocketh's confirmation of the environment and chain never runs, and an unsignable step throws (`--skip-prompts` forces `--on-unknown-signer throw`). The agent gets the user's yes to the network and its chain BEFORE running a live `yarn deploy`.
- **The frontend file.** `hardhat.config.ts` wraps the deploy task (`overrideTask("deploy")`) to run `generateTsAbis()` afterwards, which writes `packages/nextjs/contracts/deployedContracts.ts` from `deployments/` and the build info ([hardhat.config.ts.template.mjs](https://github.com/scaffold-eth/scaffold-eth-2/blob/fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2/templates/solidity-frameworks/hardhat/packages/hardhat/hardhat.config.ts.template.mjs), [generateTsAbis.ts](https://github.com/scaffold-eth/scaffold-eth-2/blob/fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2/templates/solidity-frameworks/hardhat/packages/hardhat/scripts/generateTsAbis.ts)). `npx rocketh` skips that wrapper, and `rocketh-export --ts` writes a different format, so neither replaces it. Do not edit `deployedContracts.ts` by hand.
- **Networks and keys.** Networks are declared in `hardhat.config.ts` with camelCase names (`default` = `http://127.0.0.1:8545`, which `yarn chain` serves; `hardhat` in-memory; `mainnet`, `sepolia`, `optimism`, `optimismSepolia`, `base`, `baseSepolia`, `arbitrum`, `arbitrumSepolia`, `scroll`, `celo`, `celoSepolia`, `polygon`, `polygonAmoy`, `gnosis`, `chiado`). Endpoints use `ALCHEMY_API_KEY` (a shared default if unset). It does NOT use hardhat-deploy's network helpers, so `ETH_NODE_URI_<network>` and `MNEMONIC_<network>` mean nothing there. `rocketh/config.ts` declares `deployer: {default: 0}` and no `environments`.
- **Verify.** `yarn verify --network <name>` runs [runVerify.ts](https://github.com/scaffold-eth/scaffold-eth-2/blob/fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2/templates/solidity-frameworks/hardhat/packages/hardhat/scripts/runVerify.ts): `rocketh-verify -e <name> etherscan` by default, other explorers as a subcommand, shared `ETHERSCAN_API_KEY` fallback.
- **Fork.** `yarn fork` is `hardhat node` with forking enabled against `forking.url` in `hardhat.config.ts` (mainnet by default); it takes no network argument and answers chain id 31337. Decide, by checking rocketh's code, whether the skill's finished check (`rocketh -e <network> --is-fork --write-transactions <file> --skip-prompts` against a fork node) works in a Scaffold-ETH 2 project whose `rocketh/config.ts` declares no `environments`. If it needs `environments.<network>.chain`, say that the user adds it; if it cannot work there, say the check could not be made, as `SKILL.md` already allows. Do not guess.
- **Run-once.** A script with an `id` writes `deployments/<network>/.migrations.json`; at this commit `generateTsAbis.ts` does not skip dotfiles in that folder (the Scaffold-ETH 2 maintainers said they will fix it). Check the current Scaffold-ETH 2 `main`; if it is still there, the reference says a run-once script breaks `yarn deploy`'s frontend step until it is fixed, without naming anyone.
- **Agents in Scaffold-ETH 2.** Its `AGENTS.md` already says deploy scripts are hardhat-deploy v2 with rocketh and use `deployScript` ([AGENTS.md.template.mjs](https://github.com/scaffold-eth/scaffold-eth-2/blob/fefd5debb7e1d25c5d06195d2cfb83a3a3da09d2/templates/base/AGENTS.md.template.mjs)), and it ships ethskills through `skills-lock.json`.

## Acceptance criteria

- [ ] The page exists, is in the sidebar and linked from `hardhat-deploy/index.md`, and cites every Scaffold-ETH 2 claim to a file at a pinned commit. If Scaffold-ETH 2's `main` has moved, pin the commit you checked and say which.
- [ ] `SKILL.md` lists the Scaffold-ETH 2 reference first among the setup references, keyed on `packages/hardhat/scripts/runHardhatDeployWithPK.ts`; the reference states: use `yarn deploy --network <name>` (never `--network=`), `yarn verify --network <name>`, `yarn generate` / `yarn account:import` for the key; get the user's yes to the network and chain before a live `yarn deploy` because the wrapper skips rocketh's confirmation; an unsignable step throws, routed as in `SKILL.md`; do not run `npx hardhat deploy` or `npx rocketh` to deploy, nor `rocketh-export --ts` for the frontend; use the camelCase network names and `ALCHEMY_API_KEY` / `ETHERSCAN_API_KEY`, not `ETH_NODE_URI_*` / `MNEMONIC_*`; the finished check as decided above.
- [ ] The page changes first: every rule the reference states is said on the page.
- [ ] The harness passes (links, anchors, flags; any TypeScript block is a fixture). No changeset (docs and `skills/` only).
- [ ] `pnpm format:check` passes, and `pnpm docs:build` passes when a rocketh-website checkout is available.

## Blocked by

- None, can start immediately.

## Prompt

Goal: an agent in a Scaffold-ETH 2 Hardhat project that loads `rocketh-deploy` uses Scaffold-ETH 2's commands and names, and still gets the user's yes before a live deploy. Scaffold-ETH 2 is a public project: cite its files at a commit, never its people.

Read `AGENTS.md`, `CONTEXT.md` and ADR 0017 first. The documentation in `documentation/` and `hardhat-deploy/` is the source of truth a skill must agree with: when a skill would say something no page says, the page changes first. The repository is public: no names of people, employers or funders. Never write em dashes; write Markdown paragraphs as single lines. Bound every exploratory shell command with `timeout` and cap its output; never grep recursively over node_modules, dist or .git.

FIRST, check this task against current reality: re-read the Scaffold-ETH 2 files above on its current `main`. If a fact here no longer holds, build on what the code says now and record the difference in the Decisions block.

RECORD non-obvious in-scope decisions in a `## Decisions` block at the end of your FINAL REPORT. Do not write the done record, commit message or PR body yourself.
