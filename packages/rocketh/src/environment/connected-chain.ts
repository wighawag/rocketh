import type {ResolvedExecutionParams, ResolvedUserConfig} from '../types.js';
import {endpointOf} from '../internal/endpoints.js';
import {redactErrorText} from './unresolvableAccounts.js';

/**
 * Raised, before an account is read or anything is sent or saved, when the node of a run is not on the
 * chain the run is for (ADR 0021): it reports another chain id, or something that is not one. The message
 * shows no secret, and entry points print it without a stack trace (`describeRpcFailure`).
 */
export class WrongChainError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'WrongChainError';
	}
}

/** Where the config says the endpoint of a run is that was given no provider and is not a fork. */
function whereTheEndpointIsSet(config: ResolvedUserConfig, environmentName: string, chainId: number): string {
	return config.environments?.[environmentName]?.overrides?.rpcUrl
		? `environments.${environmentName}.overrides.rpcUrl`
		: `chains[${chainId}] (its rpcUrl, else the chain's public endpoint)`;
}

/**
 * The chain id the node ANSWERS, checked against the one the run signs for.
 *
 * Most runs took their id from this very node, so there is nothing to disagree with. A run that was given
 * no provider and declares the id of a real network did not: the declared id is what its endpoint was found
 * from. Without this check such a run went on. The node refused its first transaction, but a run that finds
 * every contract in place sends none, and saved what it found on another chain as this network's.
 */
export function connectedChainId(
	answer: unknown,
	config: ResolvedUserConfig,
	{environment, chain, provider}: Pick<ResolvedExecutionParams, 'environment' | 'chain' | 'provider'>,
): number {
	const {name} = environment;
	const endpoint = endpointOf(provider);
	const node = endpoint === undefined ? 'The node' : `The node at ${endpoint}`;
	// a string by the specification; a provider of the caller's may give the number itself
	const chainId = ['string', 'number', 'bigint'].includes(typeof answer) ? Number(answer) : NaN;
	if (!Number.isInteger(chainId) || chainId <= 0) {
		throw new WrongChainError(
			`${node} answered ${redactErrorText(typeof answer === 'bigint' ? String(answer) : String(JSON.stringify(answer)))} when asked which chain environment ` +
				`"${name}" is on, which is not a chain id. Nothing was sent or saved.`,
		);
	}
	// A fork's id is its node's, whatever the network it simulates (ADR 0014).
	if (environment.fork || chainId === chain.id) {
		return chainId;
	}
	const where =
		endpoint === undefined
			? 'the provider this run was given'
			: `the endpoint set in ${whereTheEndpointIsSet(config, name, chain.id)}`;
	throw new WrongChainError(
		`${node} is on chain ${chainId}, but environment "${name}" is on chain ${chain.id}. Nothing was sent or saved: ` +
			`what this run found on chain ${chainId} would have been recorded as deployments of "${name}".\n` +
			`- If this node is a fork of "${name}", run it as a fork (\`--is-fork\` on the rocketh CLI, ` +
			`\`environment: {fork: '${name}'}\` programmatically), with its endpoint in ` +
			`environments.${name}.whenForked.rpcUrl.\n` +
			`- Otherwise correct ${where}, or, if ${chain.id} is not this network's id, environments.${name}.chain.`,
	);
}
