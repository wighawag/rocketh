import type {ConfigurationVariable, ConfigurationVariableResolver} from '../types.js';
import {CONFIGURATION_VARIABLE_MARKER} from '../environment/config-variable.js';
import {redactErrorText, redactKeys} from '../environment/unresolvableAccounts.js';
import {isEmptySecret} from './empty-secret.js';
import type {LocalAccountsFailure} from './local-signer.js';

/** A secret ready to use, and what to call it in a message: it names the variable, never the value. */
type ReadSecret = {readonly secret: string; readonly label: string};

/**
 * Reads one secret of a `localAccounts` declaration, or says why there is none. `label` is what the
 * secret is in the declaration (`its key 0`).
 */
export type SecretReader = (secret: unknown, label: string) => Promise<ReadSecret | LocalAccountsFailure>;

/** By its shape: the object comes from Hardhat, or from another copy of rocketh (ADR 0011). */
function isConfigurationVariable(value: unknown): value is ConfigurationVariable {
	const variable = value as Partial<ConfigurationVariable> | null | undefined;
	return (
		typeof variable === 'object' && variable?._type === 'ConfigurationVariable' && typeof variable.name === 'string'
	);
}

/**
 * Whether this is a name, and not a key or a phrase given in its place. Anything else is refused before
 * it reaches the resolver, which would look the secret up and quote it when it fails.
 */
function isVariableName(name: string): boolean {
	return /^[A-Za-z_][\w.-]{0,63}$/.test(name) && !/[0-9a-fA-F]{41}/.test(name);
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
		return {secret: format.replaceAll(CONFIGURATION_VARIABLE_MARKER, () => value), label: named};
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
