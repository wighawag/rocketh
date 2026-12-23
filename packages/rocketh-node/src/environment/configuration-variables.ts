import type {ConfigurationVariableResolver} from '@rocketh/core/types';

/**
 * The Node runtime's configuration variables: the environment variable of that name. Read when it is
 * asked for, so an env file the command loaded after this module was imported counts.
 */
export const resolveEnvironmentVariable: ConfigurationVariableResolver = async (name) => {
	// `process.env` inherits from `Object`, so `toString` is there without being a variable.
	const value: unknown = process.env[name];
	return typeof value === 'string' ? value : undefined;
};
