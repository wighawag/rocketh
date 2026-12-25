import type {ConfigurationVariableResolver, PromptExecutor} from '@rocketh/core/types';
import {createNodePromptExecutor} from './prompt.js';

/** The variables Hardhat takes for a sign of CI, where it does not use a keystore (its `isCi`). */
const CI_VARIABLES = [
	'GITHUB_ACTIONS',
	'NOW',
	'DEPLOYMENT_ID',
	'CODEBUILD_BUILD_NUMBER',
	'CI',
	'CONTINUOUS_INTEGRATION',
	'BUILD_NUMBER',
	'RUN_ID',
];

/**
 * How the Node runtime looks up a configuration variable, for one run: as Hardhat does, without
 * Hardhat. The environment variable of that name, then, except on CI, Hardhat's keystores (ADR 0027).
 *
 * The environment is read when a variable is asked for, so an env file the command loaded after this
 * module was imported counts.
 */
export function createConfigurationVariableResolver(promptExecutor: PromptExecutor): ConfigurationVariableResolver {
	let keystores: Promise<ConfigurationVariableResolver> | undefined;
	return async (name) => {
		// `process.env` inherits from `Object`, so `toString` is there without being a variable.
		const value: unknown = process.env[name];
		if (typeof value === 'string') {
			return value;
		}
		if (CI_VARIABLES.some((variable) => process.env[variable] !== undefined)) {
			return undefined;
		}
		keystores ??= import('./hardhat-keystore.js').then(({createHardhatKeystoreResolver}) =>
			createHardhatKeystoreResolver(promptExecutor),
		);
		return (await keystores)(name);
	};
}

/**
 * What looks configuration variables up for a command that runs no script, such as an export that
 * verifies: as a run does, asking for a keystore's password at most once. One per command.
 */
export function configurationVariableResolver(): ConfigurationVariableResolver {
	return createConfigurationVariableResolver(createNodePromptExecutor());
}
