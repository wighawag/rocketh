---
'@rocketh/test-utils': patch
---

`createTestEnvironment` no longer defaults `saveDeployments` to `true` for a fork run (an `executionParams.environment` given as `{fork: ...}`): a fork run asked to save is now an error in `rocketh`, so the harness leaves a fork to core's default, which is not saving. Every other test environment still saves by default.
