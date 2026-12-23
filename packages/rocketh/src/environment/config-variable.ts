import type {ConfigurationVariable} from '../types.js';

/** What `format` marks the value's place with: Hardhat's marker. */
export const CONFIGURATION_VARIABLE_MARKER = '{variable}';

/**
 * Names a secret of `localAccounts` instead of giving it (`{mnemonic: configVariable('DEPLOYER_MNEMONIC')}`):
 * the run looks it up when it needs it. Under the `rocketh` command it is the environment variable of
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
