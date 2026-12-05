---
title: 'The rocketh-deploy skill links `#checking-the-export-against-the-chain---verify`, which the docs site likely slugs with one dash'
type: observation
status: spotted
spotted: 2026-12-05
---

`skills/rocketh-deploy/SKILL.md` (lines 168 and 176) links `https://rocketh.dev/documentation/exporting-and-verifying/#checking-the-export-against-the-chain---verify`. The heading is "Checking the export against the chain (`--verify`)", and VitePress's slugify collapses repeated dashes, so the anchor is probably `#checking-the-export-against-the-chain-verify` (the form other in-repo links to headings with a code span use, e.g. `#through-hardhat-deploy-hardhat_fork`). Unverified: the docs build (which checks anchors) was not run. Noticed while linking that heading from the new `--export` section.
