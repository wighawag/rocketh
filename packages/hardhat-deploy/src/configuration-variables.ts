import {configVariable} from 'hardhat/config';
import type {HookManager} from 'hardhat/types/hooks';
import type {HardhatRuntimeEnvironment} from 'hardhat/types/hre';
import type {ConfigurationVariableResolver} from 'rocketh/types';

/**
 * The last lookup of each Hardhat, so that the next one waits for it. A plugin may ask for a password
 * and remember the answer (hardhat-keystore does), so two lookups at once would ask twice. Hardhat
 * queues its own the same way.
 */
const lastLookups = new WeakMap<HookManager, Promise<unknown>>();

/**
 * How a run started by Hardhat looks up a configuration variable of `localAccounts`: as Hardhat does for
 * its own config. The environment variable of that name wins, then the project's plugins are asked
 * (`configurationVariables.fetchValue`), which is where hardhat-keystore answers. rocketh never reads
 * a keystore file itself.
 */
export function hardhatConfigurationVariableResolver(
	hre: Pick<HardhatRuntimeEnvironment, 'hooks'>,
): ConfigurationVariableResolver {
	return async (name) => {
		// Not left to the plugins: Hardhat does not even ask them when the variable is set.
		const fromEnvironment: unknown = process.env[name];
		if (typeof fromEnvironment === 'string') {
			return fromEnvironment;
		}

		// Thrown rather than returned, as Hardhat's own last handler does: a plugin wrapping `next` expects a value.
		const notFound = new Error(`no value found for the configuration variable "${name}"`);
		const fetchValue = () =>
			hre.hooks.runHandlerChain('configurationVariables', 'fetchValue', [configVariable(name)], async () => {
				throw notFound;
			});
		const lookup = (lastLookups.get(hre.hooks) ?? Promise.resolve()).then(fetchValue);
		lastLookups.set(
			hre.hooks,
			lookup.catch(() => {}),
		);
		try {
			return await lookup;
		} catch (err) {
			if (err === notFound) {
				return undefined;
			}
			throw err;
		}
	};
}
