import {describe, it, expect} from 'vitest';
import {createMockProvider, createTestEnvironment} from '@rocketh/test-utils';

/**
 * The shape of `UnresolvableAccountsError` (exported by `rocketh`), restated because this package
 * does not depend on `rocketh` itself: the harness builds the real environment that raises it.
 */
type UnresolvableAccountsError = Error & {
	data: {
		environment: string;
		chainId: string;
		nodeAccountCount?: number;
		accounts: {
			name: string;
			reason: string;
			definition: string;
			index?: number;
			protocol?: string;
			protocolError?: string;
		}[];
	};
};

/**
 * What a run reports when it cannot resolve its named accounts, which is the first thing that
 * happens before any deploy script runs.
 *
 * The commonest case by far: a deploy to a REAL network where no keys were configured. A named
 * account given by INDEX (`deployer: 0`) means "the node's own account number 0", and a node that
 * holds no keys (most public RPC endpoints) answers `eth_accounts` with an empty list, so there is
 * nothing at that index. The error is an `UnresolvableAccountsError` that:
 *
 * - says WHERE: the environment and the chain id (and, when rocketh opened the connection itself
 *   from an `rpcUrl`, the endpoint, redacted);
 * - names EVERY account that cannot be resolved, not just the first;
 * - gives the fix: declare the environment's `localAccounts`, in `rocketh/config.ts`. Its default
 *   wording is for the `rocketh` CLI. hardhat-deploy rewords it from `error.data` for a hardhat
 *   project, where the hardhat network's `accounts` are another place to configure them.
 *
 * None of it ever prints key material from the config.
 */

const SEPOLIA = 11155111;
const OTHER_NETWORK_KEY = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const NODE_ACCOUNT = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8' as `0x${string}`;

async function environmentError(
	options: Parameters<typeof createTestEnvironment>[0],
): Promise<UnresolvableAccountsError> {
	try {
		await createTestEnvironment(options);
	} catch (error) {
		expect(error).toMatchObject({name: 'UnresolvableAccountsError'});
		return error as UnresolvableAccountsError;
	}
	throw new Error('expected the environment to refuse its named accounts');
}

describe('named accounts that cannot be resolved', () => {
	it('reports a deploy to a network with no keys configured, naming where and how to fix it', async () => {
		/**
		 * Example: `deployer: 0` on sepolia, against a public endpoint that holds no keys.
		 */
		const error = await environmentError({
			accounts: {deployer: 0},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
		});

		expect(error.message).toBe(
			[
				`cannot resolve the named account "deployer" for environment "sepolia" (chain ${SEPOLIA}):`,
				`  - "deployer" is configured as index 0, but the node lists no accounts.`,
				`An account given by index is one of the node's own accounts, and this node holds none: nodes without keys (most public RPC endpoints) answer 'eth_accounts' with an empty list.`,
				`To fix it, declare in your rocketh config (rocketh/config.ts) the accounts rocketh signs with in "sepolia", and an index is one of them. In \`environments.sepolia\`:`,
				`    overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},`,
				`\`configVariable\` is exported by \`rocketh\`. Set the variable where this run looks it up (for the \`rocketh\` command, an environment variable of that name or, except on CI, Hardhat's keystore, which \`rocketh keystore set <name>\` fills).`,
				`Or, in \`accounts\`, give "deployer" an address or a signer protocol for "sepolia", or point "sepolia" at a node that holds the keys.`,
			].join('\n'),
		);
		// The same facts, structured, for an entry point that words its own fix.
		expect(error.data).toMatchObject({
			environment: 'sepolia',
			chainId: String(SEPOLIA),
			nodeAccountCount: 0,
			accounts: [{name: 'deployer', reason: 'node-has-no-accounts', definition: 'index 0', index: 0}],
		});
	});

	it('reports every account that cannot be resolved in one error, not one per run', async () => {
		/**
		 * Example: `deployer: 0` and `admin: {default: 1}`. Fixing the first must not be how the
		 * user discovers the second.
		 */
		const error = await environmentError({
			accounts: {deployer: 0, admin: {default: 1}},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
		});

		expect(error.message).toMatch(/^cannot resolve 2 named accounts \("deployer", "admin"\) for environment "sepolia"/);
		expect(error.message).toContain(`  - "deployer" is configured as index 0, but the node lists no accounts.`);
		expect(error.message).toContain(`  - "admin" is configured as index 1, but the node lists no accounts.`);
		expect(error.message).toContain('give each of these accounts an address or a signer protocol for "sepolia"');
		expect(error.data.accounts.map((account) => account.name)).toEqual(['deployer', 'admin']);
	});

	it('reports an index beyond what the node lists, saying how many it does', async () => {
		/**
		 * Example: a local node with ONE account, and `admin: 3`. The node has keys, just not that
		 * many, so the fix also offers a lower index.
		 */
		const error = await environmentError({
			accounts: {deployer: 0, admin: 3},
			nodeAccounts: [NODE_ACCOUNT],
			environmentName: 'localhost',
		});

		expect(error.data.accounts).toEqual([
			{name: 'admin', reason: 'index-beyond-node-accounts', definition: 'index 3', index: 3},
		]);
		expect(error.message).toContain(`  - "admin" is configured as index 3, but the node lists 1 account (index 0).`);
		expect(error.message).toContain(
			'To fix it, use an index below 1, or declare in your rocketh config (rocketh/config.ts) the accounts',
		);
		expect(error.message).not.toContain('holds none');
	});

	it("says that 'eth_accounts' failed, and keeps its (redacted) message as the cause", async () => {
		const failure = new Error('eth_accounts is not available on this endpoint');
		const error = await environmentError({
			accounts: {deployer: 0},
			providerConfig: {
				responses: {
					eth_accounts: () => {
						throw failure;
					},
				},
			},
		});

		expect(error.message).toContain(
			`"deployer" is configured as index 0, which needs the node to list its accounts, but 'eth_accounts' failed: eth_accounts is not available on this endpoint`,
		);
		// The cause carries the failure's message, redacted like the rest (a transport error can quote
		//  the endpoint url, key included), rather than the original object.
		expect((error.cause as Error).message).toBe('eth_accounts is not available on this endpoint');
		expect(error.data.nodeAccountCount).toBeUndefined();
	});

	it('reports the other ways an account can fail alongside, each with its own fix', async () => {
		const error = await environmentError({
			accounts: {
				deployer: 0,
				owner: 'nosuchname',
				signer: 'ledger:0',
				treasury: {mainnet: '0x' + '1'.repeat(40)},
			},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
		});

		expect(error.data.accounts.map(({name, reason}) => [name, reason])).toEqual([
			['deployer', 'node-has-no-accounts'],
			['owner', 'unknown-reference'],
			['signer', 'unknown-signer-protocol'],
			['treasury', 'no-value-for-environment'],
		]);
		expect(error.message).toContain(
			`  - "owner" is configured as "nosuchname", which is not an address, a private key, a signer protocol ('<protocol>:...') or the name of another account in \`accounts\`.`,
		);
		expect(error.message).toContain(
			`  - "signer" is configured as "ledger:<redacted>", but no signer protocol "ledger" is registered in \`signerProtocols\` (registered: "privateKey").`,
		);
		expect(error.message).toContain(
			`  - "treasury" is configured as {mainnet: "0x1111111111111111111111111111111111111111"}, which gives nothing for this environment: no entry for "sepolia" (or chain ${SEPOLIA}) and no \`default\`.`,
		);
	});

	it('needs no registered protocol for a private key', async () => {
		/**
		 * Example: `deployer: '0x<64 hex>'` with no `signerProtocols` in the config. Core rocketh signs
		 * with the key itself, so there is nothing to register.
		 */
		const {env} = await createTestEnvironment({
			accounts: {deployer: OTHER_NETWORK_KEY},
			// the harness registers the shipped `privateKey` protocol; take it away
			config: {signerProtocols: {privateKey: undefined as never}},
		});

		expect(env.resolveAccount('deployer').toLowerCase()).toBe(NODE_ACCOUNT);
		expect(env.namedSigners.deployer.type).toBe('signerOnly');
	});

	it('reports a signer string whose environment variable is not set, naming the account and the environment', async () => {
		/**
		 * Example: a key given to one account, `sepolia: \`privateKey:${process.env.DEPLOYER_PRIVATE_KEY}\``,
		 * run where the variable is not set. The template string makes it `privateKey:undefined`
		 * (`null` and an empty value are the same mistake). Instead of a stack trace from inside the
		 * protocol, the run stops before any script, naming the account, the environment and the
		 * likely cause.
		 */
		const error = await environmentError({
			accounts: {
				deployer: {default: 0, sepolia: `privateKey:${undefined}`},
				admin: {default: 1, sepolia: 'privateKey:'},
				owner: {default: 2, sepolia: `privateKey:${null}`},
				// whitespace only is empty too
				beneficiary: {default: 3, sepolia: 'privateKey:  '},
				// declared only for another environment: unaffected
				treasury: {mainnet: `privateKey:${undefined}`, sepolia: '0x' + '1'.repeat(40)},
			},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
		});

		expect(error.data.accounts).toEqual([
			{name: 'deployer', reason: 'empty-signer-value', definition: '"privateKey:undefined"', protocol: 'privateKey'},
			{name: 'admin', reason: 'empty-signer-value', definition: '"privateKey:"', protocol: 'privateKey'},
			{name: 'owner', reason: 'empty-signer-value', definition: '"privateKey:null"', protocol: 'privateKey'},
			{name: 'beneficiary', reason: 'empty-signer-value', definition: '"privateKey:  "', protocol: 'privateKey'},
		]);
		expect(error.message).toMatch(
			/^cannot resolve 4 named accounts \("deployer", "admin", "owner", "beneficiary"\) for environment "sepolia"/,
		);
		expect(error.message).toContain(
			`  - "deployer" is configured as "privateKey:undefined", whose value is empty for "sepolia": probably an unset environment variable (a template string turns one into "undefined"). Set the variable you interpolate after 'privateKey:', or give "deployer" another value for "sepolia".`,
		);
		expect(error.message).toContain(`  - "admin" is configured as "privateKey:", whose value is empty for "sepolia"`);
		expect(error.message).toContain(
			`  - "owner" is configured as "privateKey:null", whose value is empty for "sepolia"`,
		);
		// Nothing from inside the protocol: once it refuses an empty value, the likely cause is named instead.
		expect(error.message).not.toContain('must start with 0x');
		expect(error.stack).not.toContain('@rocketh/signer');
	});

	it('lets a signer protocol of your own accept an empty value', async () => {
		/**
		 * Example: a protocol for which an empty value is meaningful, as `ledger:` meaning the
		 * device's default path. The protocol is always called first: only when it THROWS on an empty
		 * value is the account reported as `empty-signer-value`, so such a config keeps resolving.
		 */
		const defaultAccount = '0x' + '2'.repeat(40);
		const seen: string[] = [];
		const {env} = await createTestEnvironment({
			accounts: {deployer: {default: 0, sepolia: 'custom:'}},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
			config: {
				signerProtocols: {
					custom: async (protocolString: string) => {
						seen.push(protocolString);
						return {
							type: 'remote',
							signer: createMockProvider({responses: {eth_accounts: [defaultAccount]}}),
						};
					},
				},
			},
		});

		expect(seen).toEqual(['custom:']);
		expect(env.namedAccounts.deployer).toBe(defaultAccount);
	});

	it('reports a signer protocol that throws, with its message and without the value', async () => {
		/**
		 * Example: a key that is set but malformed (here, pasted without its 0x), and a protocol of the user's own
		 * that fails while resolving its account. Each is reported with the protocol's own message,
		 * collected with the other failing accounts, and the value is never shown, even when a
		 * protocol quotes it.
		 */
		const keyWithout0x = OTHER_NETWORK_KEY.slice(2);
		const error = await environmentError({
			accounts: {
				deployer: {default: 0, sepolia: `privateKey:${keyWithout0x}`},
				signer: {sepolia: `vault:${OTHER_NETWORK_KEY}`},
				admin: 1,
			},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
			config: {
				signerProtocols: {
					vault: async (protocolString: string) => {
						throw new Error(`vault refused ${protocolString.slice('vault:'.length)}: not unlocked`);
					},
				},
			},
		});

		expect(error.data.accounts.map(({name, reason, protocol}) => [name, reason, protocol])).toEqual([
			['deployer', 'signer-protocol-failed', 'privateKey'],
			['signer', 'signer-protocol-failed', 'vault'],
			['admin', 'node-has-no-accounts', undefined],
		]);
		expect(error.message).toContain(
			`  - "deployer" is configured as "privateKey:<redacted>", but the signer protocol "privateKey" failed for "sepolia": Private key must start with 0x (got a value of 64 characters that does not; it is not shown). The value is not shown.`,
		);
		expect(error.message).toContain(
			`  - "signer" is configured as "vault:<redacted>", but the signer protocol "vault" failed for "sepolia": vault refused <redacted>: not unlocked. The value is not shown.`,
		);
		const everything = error.message + JSON.stringify(error.data);
		expect(everything).not.toContain(keyWithout0x);
	});

	it('never prints a key from the config', async () => {
		/**
		 * Keys configured for ANOTHER network sit in the same definitions as the index that fails;
		 * none of them may reach the message, which ends up in terminals and CI logs.
		 */
		const error = await environmentError({
			accounts: {
				deployer: {default: 0, mainnet: `privateKey:${OTHER_NETWORK_KEY}`},
				admin: {mainnet: OTHER_NETWORK_KEY},
				pasted: OTHER_NETWORK_KEY.slice(2),
			},
			nodeAccounts: [],
			chainId: SEPOLIA,
			environmentName: 'sepolia',
		});

		expect(error.data.accounts.map((account) => account.name)).toEqual(['deployer', 'admin', 'pasted']);
		const everything = error.message + JSON.stringify(error.data);
		expect(everything).not.toContain(OTHER_NETWORK_KEY.slice(2));
		expect(everything).not.toMatch(/[0-9a-fA-F]{41}/);
		expect(error.message).toContain('"admin" is configured as {mainnet: <redacted>}');
		expect(error.message).toContain('"pasted" is configured as <redacted>');
		// A key pasted without its 0x reads as a reference; the message says what it probably is.
		expect(error.message).toContain('If it is a private key, write it with its 0x prefix');
	});
});
