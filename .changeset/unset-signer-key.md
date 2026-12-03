---
'rocketh': patch
---

A named account whose signer string has no value (`privateKey:undefined`, `privateKey:null` or `privateKey:`, what `` `privateKey:${process.env.DEPLOYER_PRIVATE_KEY}` `` becomes when the variable is not set) now fails through `UnresolvableAccountsError` with the new reason `empty-signer-value`, naming the account and the environment and pointing at the unset variable, instead of a stack trace from inside the `privateKey` protocol. The protocol is still called first, so a signer protocol of your own that accepts an empty value (`ledger:` for a default path, say) keeps working: the new reason is reported only when the protocol throws. Any other error a signer protocol throws while resolving an account is reported the same way with the new reason `signer-protocol-failed` and the protocol's message (the value is never shown), collected with the other accounts that cannot be resolved.
