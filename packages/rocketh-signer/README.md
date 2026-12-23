# @rocketh/signer

The `privateKey` signer protocol for rocketh: a named account written `privateKey:0x<64 hex>` (or the bare key) is signed for locally, with that key.

`rocketh` does this by itself for a config that registers no `privateKey` protocol, so most projects do not need this package. It stays for configs that register it, and for a protocol of your own that builds on it.

## Installation

```bash
pnpm add -D @rocketh/signer
# or
npm install --save-dev @rocketh/signer
```

## Example

```typescript
// rocketh/config.ts
import type {UserConfig} from 'rocketh/types';
import {privateKey} from '@rocketh/signer';

export const config = {
	accounts: {
		deployer: 0,
		// one account with a key of its own: read it from the environment, never from the file
		relayer: {default: 1, sepolia: `privateKey:${process.env.RELAYER_PRIVATE_KEY}`},
	},
	signerProtocols: {privateKey},
	data: {},
} as const satisfies UserConfig;
```

The deployer of a live network does not need it: declare the environment's `localAccounts`, see [Named accounts on a real network](https://rocketh.dev/documentation/named-accounts/#named-accounts-on-a-real-network).

A protocol of your own (a hardware wallet, a KMS) is a function registered the same way under another name.

## Documentation

- [Named accounts and signers](https://rocketh.dev/documentation/named-accounts/)
- [Signer protocols](https://rocketh.dev/documentation/named-accounts/#signer-protocols)

The whole documentation is at [rocketh.dev](https://rocketh.dev), the hardhat-deploy section at [rocketh.dev/hardhat-deploy](https://rocketh.dev/hardhat-deploy/).

## License

[MIT](https://github.com/wighawag/rocketh/blob/main/LICENSE)
