import type {ConfigurationVariable, ConfigurationVariableResolver, ExecutionParams} from '../types.js';
import {
	CONFIGURATION_VARIABLE_MARKER,
	isConfigurationVariable,
	isVariableName,
} from '../environment/config-variable.js';
import {redactErrorText, redactKeys} from '../environment/unresolvableAccounts.js';
import {isEmptySecret} from './empty-secret.js';
import type {LocalAccountsFailure} from './local-signer.js';

/** A secret ready to use, and what to call it in a message: it names the variable, never the value. */
type ReadSecret = {
	readonly secret: string;
	readonly label: string;
	/** Set when the value is hardhat-deploy's marker: why it cannot be a phrase or a key, and what to do. */
	readonly marker?: string;
};

/**
 * Reads one secret of the config, or says why there is none. `label` is what the
 * secret is in the declaration (`its key 0`). The reasons are those of `localAccounts`, its first user.
 */
export type SecretReader = (secret: unknown, label: string) => Promise<ReadSecret | LocalAccountsFailure>;

/**
 * hardhat-deploy's network helpers read `MNEMONIC_sepolia=SECRET` as "look up `SECRET_MNEMONIC_sepolia`",
 * and `=SECRET:testnet` as `SECRET_MNEMONIC_testnet` (`getVariable` in its `helpers.ts`), and the same for
 * `ETH_NODE_URI_sepolia`. A configuration variable does not follow it: a variable that is not set is looked up in the keystore without it. Only the caller
 * knows whether the word can be the secret itself, which a passphrase can.
 */
function hardhatDeployMarker(name: string, value: string): string | undefined {
	const [marker, other] = /^SECRET(?::(.+))?$/.exec(value.trim()) ?? [];
	if (marker === undefined) {
		return undefined;
	}
	const pointsTo = `SECRET_${other === undefined ? name : `${/^(?:MNEMONIC|ETH_NODE_URI)_/.exec(name)?.[0] ?? ''}${other}`}`;
	if (!isVariableName(pointsTo)) {
		// What follows `SECRET:` may be the secret itself.
		return undefined;
	}
	const useIt = `Name that variable here, with configVariable('${pointsTo}')`;
	return (
		`is the word SECRET, with which only hardhat-deploy's network helpers point to the variable ${pointsTo}. ` +
		(other === undefined
			? `${useIt}, or stop setting ${name} and store its value under that name ` +
				`(\`npx hardhat keystore rename ${pointsTo} ${name}\`)`
			: useIt)
	);
}

/**
 * The parameters of a run with each configuration variable looked up once, whatever the answer: an
 * endpoint and an account may use the same one, and a keystore may ask the user for a password each time.
 */
export function askingVariablesOnce<P extends Pick<ExecutionParams, 'resolveConfigurationVariable'>>(params: P): P {
	const resolve = params.resolveConfigurationVariable;
	if (!resolve) {
		return params;
	}
	const answers = new Map<string, Promise<string | undefined>>();
	return {
		...params,
		resolveConfigurationVariable: async (name: string) => {
			const answer = answers.get(name) ?? Promise.resolve(resolve(name));
			answers.set(name, answer);
			return answer;
		},
	};
}

/** A reader for one run: it asks `resolve` for each variable once, whatever number of secrets use it. */
export function createSecretReader(resolve: ConfigurationVariableResolver | undefined): SecretReader {
	const values = new Map<string, Promise<string | undefined>>();

	async function readVariable(
		{name, format = CONFIGURATION_VARIABLE_MARKER}: ConfigurationVariable,
		label: string,
	): Promise<ReadSecret | LocalAccountsFailure> {
		if (!isVariableName(name)) {
			return {
				reason: 'invalid-local-accounts',
				problem:
					`${label} is a configuration variable whose name is not shown (it may be the secret itself): a name is ` +
					'at most 64 letters, digits, `_`, `.` or `-`, and starts with a letter or `_`',
			};
		}
		const is = `${label} is the configuration variable "${name}",`;
		if (typeof format !== 'string' || !format.includes(CONFIGURATION_VARIABLE_MARKER)) {
			return {
				reason: 'invalid-local-accounts',
				problem: `${is} whose \`format\` does not contain ${CONFIGURATION_VARIABLE_MARKER}`,
			};
		}
		if (!resolve) {
			return {
				reason: 'configuration-variable-unreadable',
				problem: `${is} and this run has no way to read one (no \`resolveConfigurationVariable\` in its parameters)`,
			};
		}
		let value: string | undefined;
		try {
			const known = values.get(name) ?? resolve(name);
			values.set(name, known);
			value = await known;
		} catch (err) {
			const message = redactErrorText(redactKeys(err instanceof Error ? err.message : String(err)));
			return {
				reason: 'configuration-variable-unreadable',
				problem: `${is} which could not be read: ${message.replace(/\.$/, '')}`,
			};
		}
		if (typeof value !== 'string') {
			return {reason: 'configuration-variable-not-found', problem: `${is} which was not found`};
		}
		const named = `${label} (the configuration variable "${name}")`;
		if (isEmptySecret(value)) {
			return {reason: 'empty-local-account-secret', problem: `${named} is empty`};
		}
		// A function, so that a `$&` in the value stays what it is.
		const marker = hardhatDeployMarker(name, value);
		return {
			secret: format.replaceAll(CONFIGURATION_VARIABLE_MARKER, () => value),
			label: named,
			...(marker === undefined ? {} : {marker}),
		};
	}

	return async (secret, label) => {
		if (isConfigurationVariable(secret)) {
			return readVariable(secret, label);
		}
		if (secret === undefined || secret === null || (typeof secret === 'string' && isEmptySecret(secret))) {
			return {reason: 'empty-local-account-secret', problem: `${label} is unset or empty`};
		}
		if (typeof secret !== 'string') {
			return {reason: 'invalid-local-accounts', problem: `${label} is not a string or a configuration variable`};
		}
		return {secret, label};
	};
}
