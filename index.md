---
# The site's home page: the `hero` and `features` of its home layout.
layout: home

hero:
  name: 'rocketh'
  text: 'Framework-agnostic deployment system for EVM smart contracts'
  tagline: 'Write your deploy scripts once, then run them anywhere: from the CLI, in your tests, even in the browser.'
  image:
    dark: /logo.svg
    light: /logo.svg
    alt: rocketh logo
  actions:
    - theme: brand
      text: Documentation
      link: /documentation/
    - theme: alt
      text: hardhat-deploy
      link: /hardhat-deploy/
    - theme: alt
      text: Foundry
      link: /documentation/foundry/
    - theme: alt
      text: GitHub
      link: https://github.com/wighawag/rocketh/#readme

features:
  - title: Declarative Deployments
    details: Define what state you want, rocketh takes care of the rest
  - title: Replicable Deployments
    details: Reuse your deployments in test or even in the browser
  - title: Modular
    details: At its core, rocketh only provide a save and read function for deployment, everything else is an external module
---
