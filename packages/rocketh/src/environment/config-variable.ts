import type {ConfigurationVariable} from '../types.js';

/** What `format` marks the value's place with: Hardhat's marker. */
export const CONFIGURATION_VARIABLE_MARKER = '{variable}';

/**
 * Names a secret instead of giving it, in `localAccounts` (`{mnemonic: configVariable('DEPLOYER_MNEMONIC')}`) or
 * as an `rpcUrl`: the run looks it up when it needs it. Under the `rocketh` command it is the environment variable of
 * that name.
 *
 * For a project without Hardhat. Hardhat's own `configVariable` returns the same object, and either works.
 */
export function configVariable(name: string, format: string = CONFIGURATION_VARIABLE_MARKER): ConfigurationVariable {
	if (!format.includes(CONFIGURATION_VARIABLE_MARKER)) {
		// Neither argument is quoted: the mistake may be the secret given as one of them.
		throw new Error(`The format of a configuration variable must contain ${CONFIGURATION_VARIABLE_MARKER}.`);
	}
	return {_type: 'ConfigurationVariable', name, format};
}

/** By its shape: the object comes from Hardhat, or from another copy of rocketh (ADR 0011). */
export function isConfigurationVariable(value: unknown): value is ConfigurationVariable {
	const variable = value as Partial<ConfigurationVariable> | null | undefined;
	return (
		typeof variable === 'object' && variable?._type === 'ConfigurationVariable' && typeof variable.name === 'string'
	);
}

/**
 * Whether this is a name, and not a key or a phrase given in its place. Anything else is refused before
 * it reaches the resolver, which would look the secret up and quote it when it fails.
 */
export function isVariableName(name: string): boolean {
	return /^[A-Za-z_][\w.-]{0,63}$/.test(name) && !/[0-9a-fA-F]{41}/.test(name);
}
