import type {ConfigurationVariableResolver, LocalAccountsUserConfig, ResolvedUserConfig} from '../types.js';

/** The local accounts an environment declares, and the config key that declares them. */
export type LocalAccountsDeclaration = {readonly declaredIn: string; readonly value: LocalAccountsUserConfig};

/**
 * The `localAccounts` that apply to a run, or `undefined` when an index means the node's account.
 *
 * The most specific layer that sets the key wins whole: `whenForked` (on a fork only), then
 * `overrides`, then `chains[<id>]`. It is not read off the merged chain settings, because an object
 * spread lets an explicit `undefined` in one layer erase a broader one, and `undefined` here means
 * "not set at this layer". Only `null` undoes a broader layer.
 *
 * `chainId` is the chain whose SEMANTICS the run follows: the simulated one on a fork (ADR 0014),
 * the dev configuration's on a dev run (ADR 0020).
 */
export function resolveLocalAccountsDeclaration(
	config: ResolvedUserConfig,
	run: {environmentName: string; chainId: number; fork: boolean},
): LocalAccountsDeclaration | undefined {
	const environment = config.environments?.[run.environmentName];
	const layers = [
		...(run.fork ? [{key: `environments.${run.environmentName}.whenForked`, settings: environment?.whenForked}] : []),
		{key: `environments.${run.environmentName}.overrides`, settings: environment?.overrides},
		{key: `chains[${run.chainId}]`, settings: config.chains?.[run.chainId]},
	];
	for (const {key, settings} of layers) {
		const value = settings?.localAccounts;
		if (value === null) {
			return undefined;
		}
		if (value !== undefined) {
			return {declaredIn: `${key}.localAccounts`, value};
		}
	}
	return undefined;
}

/**
 * The private keys of the local accounts that apply to a run (not a fork), in index order, or why
 * they cannot be used, or `undefined` when it declares none. For a runtime that creates the run's
 * chain, which must hold and fund those accounts: it is the derivation the run signs with, so both
 * agree on every option.
 *
 * `problem` is a sentence fragment that quotes no secret. It is not thrown, since the run reports it
 * itself, and only when one of its accounts needs it.
 */
export async function resolveLocalAccountKeys(
	config: ResolvedUserConfig,
	run: {environmentName: string; chainId: number},
	resolveConfigurationVariable: ConfigurationVariableResolver | undefined,
): Promise<{readonly keys: readonly `0x${string}`[]} | {readonly problem: string} | undefined> {
	const declaration = resolveLocalAccountsDeclaration(config, {...run, fork: false});
	if (!declaration) {
		return undefined;
	}
	const {deriveLocalAccounts} = await import('../internal/local-signer.js');
	const accounts = await deriveLocalAccounts(declaration.value, resolveConfigurationVariable);
	return 'reason' in accounts
		? {problem: accounts.problem}
		: {keys: Array.from({length: accounts.count}, (_, index) => accounts.privateKeyAt(index))};
}
