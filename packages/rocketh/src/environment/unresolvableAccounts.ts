/**
 * The error a run raises when one or more NAMED ACCOUNTS cannot be resolved while the environment
 * is being built, and the pieces each entry point needs to word it for the way the run was started.
 *
 * WHY a typed error carrying data, rather than a finished sentence: the fix for the commonest case
 * (an account given by INDEX on a node that holds no keys) depends on who started the run, and core
 * must not know. Declaring `localAccounts` in `rocketh/config.ts` fixes it everywhere, but where its
 * secret is looked up differs, and under hardhat-deploy the hardhat network's `accounts` can be
 * configured instead. The default message (`error.message`) is right for the CLI and for programmatic
 * callers; hardhat-deploy rebuilds the message from `error.data` with its own fix
 * (`formatUnresolvableAccountsMessage`).
 *
 * Every account that fails is reported in ONE error, so a config with `deployer: 0` and `admin: 1`
 * is not fixed one account per run.
 *
 * Nothing in here may print key material: account definitions arrive already DESCRIBED (see
 * `describeAccountDefinition`), and an endpoint is shown only through `redactEndpoint`.
 */

/**
 * Why one named account could not be resolved. A CLOSED set, and every member is produced by
 * `getAccount` in `./index.ts`:
 *
 * - `node-has-no-accounts`: given by index, and the node answered `eth_accounts` with `[]` (most
 *   public RPC endpoints, which hold no keys).
 * - `index-beyond-node-accounts`: given by index, and the node lists fewer accounts than that.
 * - `node-accounts-unavailable`: given by index, and `eth_accounts` failed on the node.
 * - `index-beyond-local-accounts`: given by index, and the environment's `localAccounts` declares
 *   fewer accounts than that.
 * - `empty-local-account-secret`: given by index, and the mnemonic or a key of `localAccounts` is
 *   unset or empty. Never a fallback to the node's accounts.
 * - `invalid-local-accounts`: given by index, and `localAccounts` cannot be used (a bad phrase, key,
 *   path or count).
 * - `configuration-variable-not-found`: given by index, and the mnemonic or a key of `localAccounts`
 *   is a configuration variable the runtime found no value for.
 * - `configuration-variable-unreadable`: the same, but the runtime reads no configuration variables, or
 *   failed to read this one.
 * - `configuration-variable-as-account`: a configuration variable, which only `localAccounts` takes.
 * - `no-value-for-environment`: nothing in the definition applies to this environment (a
 *   per-network map with no entry for it and no `default`, or a reference to such an account).
 * - `unknown-reference`: a string that is not an address, a key, a protocol or another account.
 * - `reference-cycle`: references that loop back to an account already followed.
 * - `unknown-signer-protocol`: a `<protocol>:...` string whose protocol is not registered (never
 *   `privateKey`, which core resolves itself when the config registers none).
 * - `empty-signer-value`: a `<protocol>:...` string with nothing usable after the colon: empty, or
 *   the `undefined` / `null` a template string makes of an unset environment variable
 *   (`privateKey:${process.env.DEPLOYER_PRIVATE_KEY}`), which the protocol refused. Reported
 *   only when the protocol throws: a protocol may accept an empty value (`ledger:` for a default path).
 * - `signer-protocol-failed`: the signer protocol threw while resolving the account (the protocol
 *   itself, or its signer's `eth_accounts`), for example a key pasted without its `0x`.
 */
export type UnresolvableAccountReason =
	| 'node-has-no-accounts'
	| 'index-beyond-node-accounts'
	| 'node-accounts-unavailable'
	| 'index-beyond-local-accounts'
	| 'empty-local-account-secret'
	| 'invalid-local-accounts'
	| 'configuration-variable-not-found'
	| 'configuration-variable-unreadable'
	| 'configuration-variable-as-account'
	| 'no-value-for-environment'
	| 'unknown-reference'
	| 'reference-cycle'
	| 'unknown-signer-protocol'
	| 'empty-signer-value'
	| 'signer-protocol-failed';

/** One named account that could not be resolved. */
export type UnresolvableAccount = {
	/** The name in `accounts`, as the config spells it. */
	readonly name: string;
	readonly reason: UnresolvableAccountReason;
	/**
	 * The definition that failed, DESCRIBED rather than printed: an index, an address, a protocol
	 * NAME, another account's name, the keys of a per-network map. Never key material.
	 */
	readonly definition: string;
	/** The index asked for, for an account given by index (the reasons about the node's or the local accounts). */
	readonly index?: number;
	/** The protocol name, for `unknown-signer-protocol`, `empty-signer-value` and `signer-protocol-failed`. */
	readonly protocol?: string;
	/**
	 * What the protocol threw, for `signer-protocol-failed`: its message with the account's value
	 * and anything key-like replaced (see `redactProtocolError` in `./index.ts`), and every URL redacted.
	 */
	readonly protocolError?: string;
	/**
	 * The names followed to reach the failing definition, starting with `name`. Present only when
	 * the account is a reference to another one (`owner -> admin`).
	 */
	readonly referenceChain?: readonly string[];
};

export type UnresolvableAccountsErrorData = {
	/** The environment (rocketh's name for the network) the run was resolving accounts for. */
	readonly environment: string;
	/** The chain id the node reported, in decimal. */
	readonly chainId: string;
	/**
	 * The endpoint the run asked, already passed through `redactEndpoint`. Absent when rocketh
	 * did not open the connection itself (a provider handed in by the caller, as hardhat-deploy
	 * does), in which case the entry point that knows it may fill it in.
	 */
	readonly endpoint?: string;
	/** How many accounts the node listed in `eth_accounts`; absent when that call failed. */
	readonly nodeAccountCount?: number;
	/** Why `eth_accounts` failed, redacted; present only when it did (and then also the `cause`). */
	readonly nodeAccountsError?: string;
	/**
	 * The environment's local accounts, present when an account given by index needed them: the
	 * config key that declares them, and how many there are or what is wrong with them (worded without
	 * any value).
	 */
	readonly localAccounts?: {readonly declaredIn: string; readonly count?: number; readonly problem?: string};
	/** The NAMES of the signer protocols registered in the config (`signerProtocols`). */
	readonly registeredProtocols?: readonly string[];
	/** Every account that failed, in config order. Never empty. */
	readonly accounts: readonly UnresolvableAccount[];
};

export type UnresolvableAccountsMessageOptions = {
	/**
	 * What to tell the user to do about the accounts given by INDEX that need one of the NODE's
	 * accounts (see `needsNodeAccount`). Replaces the default, which declares `localAccounts` in
	 * `rocketh/config.ts`. An entry point that controls where the node's accounts come from
	 * (hardhat-deploy: the hardhat network's `accounts`) supplies its own, to name that place too.
	 * Ignored when no account failed for such a reason.
	 */
	readonly nodeAccountsFix?: string;
	/**
	 * What an index means once `localAccounts` is `null`, for the advice on accounts given by index that
	 * need the environment's LOCAL accounts. Defaults to "the node's own accounts".
	 */
	readonly nodeAccountsName?: string;
	/**
	 * Where this run looks a configuration variable up, completing "set the configuration variable".
	 * Defaults to what the `rocketh` command does.
	 */
	readonly configurationVariableSource?: string;
};

/** What a message calls the accounts an index means when the environment declares none. */
export const DEFAULT_NODE_ACCOUNTS_NAME = "the node's own accounts";

/** Where a run that is not Hardhat's looks a configuration variable up, completing "set it". */
export const CONFIGURATION_VARIABLE_SOURCE =
	"where this run looks it up (for the `rocketh` command, an environment variable of that name or, except on CI, Hardhat's keystore, which `rocketh keystore set <name>` fills)";

const NODE_ACCOUNT_REASONS: ReadonlySet<UnresolvableAccountReason> = new Set([
	'node-has-no-accounts',
	'index-beyond-node-accounts',
	'node-accounts-unavailable',
]);

const LOCAL_ACCOUNT_REASONS: ReadonlySet<UnresolvableAccountReason> = new Set([
	'index-beyond-local-accounts',
	'empty-local-account-secret',
	'invalid-local-accounts',
	'configuration-variable-not-found',
	'configuration-variable-unreadable',
]);

/** Whether this account was given by index and needs one of the NODE's accounts. */
export function needsNodeAccount(account: UnresolvableAccount): boolean {
	return NODE_ACCOUNT_REASONS.has(account.reason);
}

/**
 * An endpoint as it may be SHOWN: the scheme, host and port, which is what tells two networks
 * apart, and nothing that could be a secret. RPC providers put the API key in the path
 * (`/v3/<key>`, `/v2/<key>`), in the query string (`?apikey=`) or in the credentials
 * (`https://user:secret@host`), and a URL printed on CI ends up in a log that can be public, so
 * every one of those parts is replaced as a whole whenever it is present. A value that does not
 * parse as a URL is withheld entirely, since its shape alone cannot prove it holds no secret.
 */
export function redactEndpoint(endpoint: string): string {
	let url: URL;
	try {
		url = new URL(endpoint);
	} catch {
		return '<redacted endpoint>';
	}
	if (!url.host) {
		return '<redacted endpoint>';
	}
	const credentials = url.username || url.password ? '<redacted>@' : '';
	const path = url.pathname && url.pathname !== '/' ? '/<redacted>' : '';
	const query = url.search ? '?<redacted>' : '';
	const fragment = url.hash ? '#<redacted>' : '';
	return `${url.protocol}//${credentials}${url.host}${path}${query}${fragment}`;
}

/** Replaces any run of more hex digits than an address has: a private key, with or without its `0x`. */
export function redactKeys(text: string): string {
	return text.replace(/(0x)?[0-9a-fA-F]{41,}/g, '<redacted>');
}

/** The text with every URL in it redacted: a transport error routinely quotes the endpoint it failed on. */
export function redactUrls(text: string): string {
	return text.replace(/[a-z][a-z0-9+.-]*:\/\/(?:<redacted>|[^\s"'<>`])+/gi, (match) => redactEndpoint(match));
}

/**
 * A failure's text as it may be shown: its URLs redacted (see `redactUrls`), and cut short, since it is
 * a detail in a longer message.
 *
 * A caller that knows of other secrets replaces them with `<redacted>` FIRST, so that the cut leaves
 * no piece of one. That may be inside a URL, whose rest is no less secret: the match reads through it.
 */
export function redactErrorText(text: string): string {
	const redacted = redactUrls(text);
	return redacted.length > 300 ? redacted.slice(0, 300) + '...' : redacted;
}

function quoted(names: readonly string[]): string {
	return names.map((name) => `"${name}"`).join(', ');
}

function describeOne(account: UnresolvableAccount, data: UnresolvableAccountsErrorData): string {
	const through =
		account.referenceChain && account.referenceChain.length > 1
			? ` (through ${account.referenceChain.join(' -> ')})`
			: '';
	const configured = `"${account.name}" is configured as ${account.definition}${through}`;
	switch (account.reason) {
		case 'node-has-no-accounts':
			return `${configured}, but the node lists no accounts.`;
		case 'index-beyond-node-accounts': {
			const count = data.nodeAccountCount ?? 0;
			return (
				`${configured}, but the node lists ${count} account${count === 1 ? '' : 's'} ` +
				`(index${count === 1 ? ' 0' : `es 0 to ${count - 1}`}).`
			);
		}
		case 'node-accounts-unavailable':
			return (
				`${configured}, which needs the node to list its accounts, but 'eth_accounts' failed` +
				(data.nodeAccountsError ? `: ${data.nodeAccountsError}` : '.')
			);
		case 'index-beyond-local-accounts': {
			const count = data.localAccounts?.count ?? 0;
			return (
				`${configured}, but \`${data.localAccounts?.declaredIn}\` declares ${count} account${count === 1 ? '' : 's'}` +
				(count === 0 ? '.' : ` (index${count === 1 ? ' 0' : `es 0 to ${count - 1}`}).`)
			);
		}
		case 'empty-local-account-secret':
		case 'invalid-local-accounts':
		case 'configuration-variable-not-found':
		case 'configuration-variable-unreadable':
			return (
				`${configured}, one of the local accounts declared in \`${data.localAccounts?.declaredIn}\`, but ` +
				`${data.localAccounts?.problem}.`
			);
		case 'configuration-variable-as-account':
			return `${configured}, which only \`localAccounts\` takes.`;
		case 'no-value-for-environment':
			return (
				`${configured}, which gives nothing for this environment` +
				(account.definition.startsWith('{')
					? `: no entry for "${data.environment}" (or chain ${data.chainId}) and no \`default\`.`
					: '.')
			);
		case 'unknown-reference':
			return (
				`${configured}, which is not an address, a private key, a signer protocol ('<protocol>:...') ` +
				`or the name of another account in \`accounts\`.` +
				// `<redacted>` is what a value that may be a secret describes as, typically a private key
				//  pasted without its `0x` (the way wallets export it), which is read as a reference.
				(account.definition === '<redacted>'
					? ` If it is a private key, write it with its 0x prefix (or as 'privateKey:0x...'); it is not shown.`
					: '')
			);
		case 'reference-cycle':
			return `"${account.name}" is part of a reference cycle: ${(account.referenceChain ?? [account.name]).join(' -> ')}.`;
		case 'unknown-signer-protocol':
			return (
				`${configured}, but no signer protocol "${account.protocol}" is registered in \`signerProtocols\` ` +
				`(registered: ${data.registeredProtocols?.length ? quoted(data.registeredProtocols) : 'none'}).`
			);
		case 'empty-signer-value':
			return (
				`${configured}, whose value is empty for "${data.environment}": probably an unset environment variable ` +
				`(a template string turns one into "undefined"). Set the variable you interpolate after ` +
				`'${account.protocol}:', or give "${account.name}" another value for "${data.environment}".`
			);
		case 'signer-protocol-failed':
			return (
				`${configured}, but the signer protocol "${account.protocol}" failed for "${data.environment}": ` +
				`${account.protocolError ?? 'unknown error'}${/[.!?]$/.test(account.protocolError ?? '') ? '' : '.'} ` +
				`The value is not shown.`
			);
	}
}

/**
 * The default fix for accounts given by index: the one that applies when rocketh itself decides
 * what the node is (the `rocketh` CLI, or a programmatic run handing rocketh a provider).
 */
function defaultNodeAccountsFix(
	data: UnresolvableAccountsErrorData,
	indexed: readonly UnresolvableAccount[],
	{configurationVariableSource = CONFIGURATION_VARIABLE_SOURCE}: UnresolvableAccountsMessageOptions,
): string {
	const why =
		data.nodeAccountCount === 0
			? `An account given by index is one of the node's own accounts, and this node holds none: nodes without ` +
				`keys (most public RPC endpoints) answer 'eth_accounts' with an empty list.\n`
			: '';
	const lowerIndex = data.nodeAccountCount ? `use an index below ${data.nodeAccountCount}, or ` : '';
	return (
		why +
		`To fix it, ${lowerIndex}declare in your rocketh config (rocketh/config.ts) the accounts rocketh signs with in ` +
		`"${data.environment}", and an index is one of them. In \`environments.${data.environment}\`:\n` +
		`    overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},\n` +
		`\`configVariable\` is exported by \`rocketh\`. Set the variable ${configurationVariableSource}.\n` +
		`Or, in \`accounts\`, give ${indexed.length === 1 ? `"${indexed[0].name}"` : 'each of these accounts'} an ` +
		`address or a signer protocol for "${data.environment}", or point "${data.environment}" at a node that holds ` +
		`the keys.`
	);
}

/** The fix for accounts given by index in an environment that declares its local accounts. */
function localAccountsFix(
	data: UnresolvableAccountsErrorData,
	local: readonly UnresolvableAccount[],
	{
		nodeAccountsName = DEFAULT_NODE_ACCOUNTS_NAME,
		configurationVariableSource = CONFIGURATION_VARIABLE_SOURCE,
	}: UnresolvableAccountsMessageOptions,
): string {
	const reasons = new Set(local.map((account) => account.reason));
	const fix = reasons.has('empty-local-account-secret')
		? `set the environment variable it is read from (its value is not shown)`
		: reasons.has('invalid-local-accounts')
			? `correct it there (the values are not shown)`
			: reasons.has('configuration-variable-not-found')
				? `set the configuration variable ${configurationVariableSource}`
				: reasons.has('configuration-variable-unreadable')
					? `make the configuration variable readable to this run (if a password was wrong or missing, run again and give the right one)`
					: `declare more accounts there (\`count\` for a mnemonic, a key for a list) or use a lower index`;
	// `null` counts only at the declaring layer or a more specific one, and nothing outranks `whenForked`:
	//  in `overrides` it would leave the fork failing and turn off the live run's accounts.
	const whenForked = `environments.${data.environment}.whenForked`;
	const optOut =
		data.localAccounts?.declaredIn === `${whenForked}.localAccounts`
			? `\`${whenForked}\``
			: `\`environments.${data.environment}.overrides\` (or in its \`whenForked\`, for fork runs only)`;
	return (
		`An account given by index in "${data.environment}" is one of the local accounts it declares. To fix it, ${fix}. ` +
		`To use ${nodeAccountsName} instead, set \`localAccounts: null\` in ${optOut}.`
	);
}

/** The fix for named accounts given as a configuration variable. */
function configurationVariableAsAccountFix(
	data: UnresolvableAccountsErrorData,
	misplaced: readonly UnresolvableAccount[],
): string {
	return (
		`A configuration variable is the secret of local accounts, and a named account is one of them by its index. ` +
		`To fix it, in \`environments.${data.environment}\`:\n` +
		`    overrides: {localAccounts: [configVariable('<name>')]},\n` +
		`(\`{mnemonic: configVariable('<name>')}\` for a mnemonic). Then, in \`accounts\`, give ` +
		(misplaced.length === 1
			? `"${misplaced[0].name}" the index of its account`
			: `each of these accounts the index of its own`) +
		`, such as \`deployer: 0\`.`
	);
}

/**
 * The whole message: WHERE (environment, chain, endpoint), WHICH accounts and why, then the fix.
 * `options` words the fix for accounts given by index for the way the run was started.
 */
export function formatUnresolvableAccountsMessage(
	data: UnresolvableAccountsErrorData,
	options: UnresolvableAccountsMessageOptions = {},
): string {
	const where = `environment "${data.environment}" (chain ${data.chainId}${data.endpoint ? `, endpoint ${data.endpoint}` : ''})`;
	const header =
		data.accounts.length === 1
			? `cannot resolve the named account "${data.accounts[0].name}" for ${where}:`
			: `cannot resolve ${data.accounts.length} named accounts (${quoted(data.accounts.map((a) => a.name))}) for ${where}:`;
	const lines = [header, ...data.accounts.map((account) => `  - ${describeOne(account, data)}`)];

	const indexed = data.accounts.filter(needsNodeAccount);
	if (indexed.length > 0) {
		lines.push(options.nodeAccountsFix ?? defaultNodeAccountsFix(data, indexed, options));
	}
	const local = data.accounts.filter((account) => LOCAL_ACCOUNT_REASONS.has(account.reason));
	if (local.length > 0) {
		lines.push(localAccountsFix(data, local, options));
	}
	const misplaced = data.accounts.filter(({reason}) => reason === 'configuration-variable-as-account');
	if (misplaced.length > 0) {
		lines.push(configurationVariableAsAccountFix(data, misplaced));
	}
	return lines.join('\n');
}

/**
 * Raised while the environment is built, when at least one named account cannot be resolved. It
 * names every such account, not just the first. `data` is what an entry point rebuilds its own
 * message from (see `formatUnresolvableAccountsMessage`); `message` is the default wording, whose
 * fix points at `rocketh/config.ts`. `cause` is set when `eth_accounts` failed, to an error carrying
 * that failure's REDACTED message (the original can quote the endpoint url, key included).
 */
export class UnresolvableAccountsError extends Error {
	readonly data: UnresolvableAccountsErrorData;

	constructor(data: UnresolvableAccountsErrorData, options?: {cause?: unknown}) {
		super(formatUnresolvableAccountsMessage(data), options);
		this.name = 'UnresolvableAccountsError';
		this.data = data;
	}
}
