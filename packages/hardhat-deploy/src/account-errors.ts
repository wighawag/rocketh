import {HardhatPluginError} from 'hardhat/plugins';
import type {NetworkConnection} from 'hardhat/types/network';
import {
	UnresolvableAccountsError,
	formatUnresolvableAccountsMessage,
	redactEndpoint,
	type UnresolvableAccountsErrorData,
} from 'rocketh';

/** Where a run started by Hardhat looks a configuration variable up, completing "set the variable". */
const CONFIGURATION_VARIABLE_SOURCE =
	`where Hardhat looks it up: an environment variable of that name or, with the hardhat-keystore plugin, ` +
	`\`npx hardhat keystore set <name>\` (a keystore is not read on CI)`;

export type NetworkDescription = Pick<NetworkConnection, 'networkName' | 'networkConfig'>;

/** What core's messages call the accounts a run gets from Hardhat (`nodeAccountsName`). */
export function hardhatAccountsName({networkName}: Pick<NetworkDescription, 'networkName'>): string {
	return `the accounts of the hardhat network "${networkName}"`;
}

/**
 * What core says when it must not have a transaction signed on a fork, and Hardhat would sign it
 * (`providerSigns`). Hardhat does for an `http` network with `accounts` of its own: it turns every
 * `eth_sendTransaction` into a signed one, and fails for an address it has no key of. With `'remote'`
 * accounts it hands them to the node, and an in-process network is the node.
 */
export function hardhatSigning({networkName, networkConfig}: NetworkDescription): string | undefined {
	return networkConfig.type === 'http' && networkConfig.accounts !== 'remote'
		? `the hardhat network "${networkName}" has \`accounts\` of its own, which Hardhat signs its transactions with ` +
				`instead of handing them to the node. Set \`accounts: 'remote'\` on "${networkName}" in your hardhat ` +
				`config, so that the fork node sends them`
		: undefined;
}

/**
 * The environment variable hardhat-deploy's `addNetworksFromEnv` and `addNetworksFromKnownList`
 * read a network's mnemonic from (`getMnemonic` in `./helpers.ts`): the network name with every
 * dash turned into an underscore, since a dash is not valid in a variable name everywhere.
 */
function mnemonicVariable(networkName: string): string {
	return `MNEMONIC_${networkName}`.replaceAll('-', '_');
}

/**
 * Where the run's node is, as it may be shown. An http network's url is redacted (it routinely
 * carries an API key); the in-process network has no endpoint, so it is named instead, with the
 * url it forks when it forks one.
 */
export async function describeEndpoint(network: NetworkDescription): Promise<string | undefined> {
	const config = network.networkConfig;
	try {
		if (config.type === 'http') {
			return redactEndpoint(await config.url.getUrl());
		}
		if (config.type === 'edr-simulated') {
			if (config.forking?.enabled) {
				return `hardhat's in-process network, forking ${redactEndpoint(await config.forking.url.getUrl())}`;
			}
			return `hardhat's in-process network`;
		}
	} catch {
		// A url that cannot be read is not worth replacing the real error over.
	}
	return undefined;
}

/**
 * The fix for named accounts given by INDEX that need the node's accounts, when hardhat-deploy started
 * the run. Under hardhat those are the ones the HARDHAT NETWORK configures (its `accounts`). Worded from
 * the network's own resolved config, so the user is told what is configured today rather than a guess:
 * a network with no accounts gets `localAccounts` first, which is how a live network is configured, and
 * one that has some gets the correction of what is there first.
 *
 * Not for an environment that declares `localAccounts`: an index is one of those there, and core words
 * that fix, with what `toHardhatAccountsError` tells it about Hardhat.
 */
function hardhatNodeAccountsFix(network: NetworkDescription, data: UnresolvableAccountsErrorData): string {
	const name = network.networkName;
	const accounts = network.networkConfig.accounts;
	const rockethAlternative =
		`Alternatively, in rocketh/config.ts, declare \`localAccounts\` for "${data.environment}", or, in ` +
		`\`accounts\`, give the account an address or a signer protocol for it.`;

	if (accounts === 'remote') {
		const variable = mnemonicVariable(name);
		const nodeHas =
			data.nodeAccountCount === undefined
				? `and 'eth_accounts' failed on it`
				: data.nodeAccountCount === 0
					? `and this node holds none`
					: `and this node lists only ${data.nodeAccountCount}`;
		return (
			`The hardhat network "${name}" configures no accounts (its \`accounts\` is 'remote'), so hardhat asks the ` +
			`node for its own, ${nodeHas}.\n` +
			`To fix it, ${data.nodeAccountCount ? `use an index below ${data.nodeAccountCount}, or ` : ''}declare in ` +
			`rocketh/config.ts the accounts rocketh signs with in "${data.environment}", and an index is one of them. ` +
			`In \`environments.${data.environment}\`:\n` +
			`    overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},\n` +
			`\`configVariable\` is exported by \`rocketh\`. Set the variable ${CONFIGURATION_VARIABLE_SOURCE}.\n` +
			`Or configure accounts for "${name}" in your hardhat config, for example ` +
			`\`accounts: {mnemonic: configVariable('${variable}')}\` or \`accounts: [configVariable('DEPLOYER_PRIVATE_KEY')]\`. ` +
			// Both helpers leave a network's accounts 'remote' when no mnemonic is set, except for the
			//  local names that fall back to the test mnemonic (`listOfNetworkNamesWithTestAccountAllowed`).
			`If "${name}" is added by hardhat-deploy's \`addNetworksFromEnv\` or \`addNetworksFromKnownList\`, set the ` +
			`environment variable ${variable} to the mnemonic (or MNEMONIC, which every network without its own falls ` +
			`back to); the value SECRET reads it from the configuration variable SECRET_${variable} instead.\n` +
			`Or, in the \`accounts\` of rocketh/config.ts, give the account an address or a signer protocol for ` +
			`"${data.environment}".`
		);
	}
	if (Array.isArray(accounts)) {
		return (
			(accounts.length === 0
				? `The hardhat network "${name}" is configured with an empty \`accounts\` list, so it has no accounts.\n`
				: `The hardhat network "${name}" is configured with ${accounts.length} private key(s) in its \`accounts\`, ` +
					`so only indexes 0 to ${accounts.length - 1} exist.\n`) +
			`To fix it, add a key for each missing index to \`accounts\` of "${name}" in your hardhat config, or give ` +
			`the account a lower index. ` +
			rockethAlternative
		);
	}
	// An HD wallet (`{mnemonic, count, ...}`), on an http or an in-process network.
	return (
		`The hardhat network "${name}" derives ${accounts.count} account(s) from its mnemonic ` +
		`(\`accounts.count\`), so only indexes 0 to ${accounts.count - 1} exist.\n` +
		`To fix it, raise \`accounts.count\` of "${name}" in your hardhat config, or give the account a lower index. ` +
		rockethAlternative
	);
}

/**
 * hardhat-deploy's report of named accounts that cannot be resolved: the same per-account lines
 * core produces, against the endpoint of the hardhat network, with the fix for a hardhat project.
 * Raised as a `HardhatPluginError`, which hardhat prints as a plugin error (the message, no stack
 * trace, no invitation to report a bug in hardhat): this is a configuration mistake, not a crash.
 *
 * The original error is deliberately NOT attached as the parent: when `eth_accounts` failed, its
 * cause can quote the raw endpoint url, and `--show-stack-traces` would print it.
 */
export async function toHardhatAccountsError(
	error: UnresolvableAccountsError,
	network: NetworkDescription,
): Promise<HardhatPluginError> {
	const endpoint = error.data.endpoint ?? (await describeEndpoint(network));
	const data: UnresolvableAccountsErrorData = {...error.data, ...(endpoint !== undefined ? {endpoint} : {})};
	return new HardhatPluginError(
		'hardhat-deploy',
		formatUnresolvableAccountsMessage(data, {
			nodeAccountsFix: hardhatNodeAccountsFix(network, data),
			nodeAccountsName: hardhatAccountsName(network),
			configurationVariableSource: CONFIGURATION_VARIABLE_SOURCE,
		}),
	);
}

/**
 * Run `action`, turning named accounts that cannot be resolved into hardhat-deploy's own report
 * (see `toHardhatAccountsError`). Every other error passes through untouched.
 */
export async function reportingUnresolvableAccounts<T>(
	network: NetworkDescription,
	action: () => Promise<T>,
): Promise<T> {
	try {
		return await action();
	} catch (err) {
		if (err instanceof UnresolvableAccountsError) {
			throw await toHardhatAccountsError(err, network);
		}
		throw err;
	}
}
