import type {UnknownDeployments} from '@rocketh/core/types';

export type DeploymentSelection = {
	/** the deployments to submit, in order */
	names: string[];
	/** the `<name>` records `@rocketh/proxy` writes at a proxy's address, left out */
	proxyAliases: string[];
};

/**
 * `deployViaProxy` saves `<name>` at the proxy's address with the implementation's ABI and
 * metadata (next to `<name>_Proxy` and `<name>_Implementation`). An explorer cannot match those
 * sources against the proxy's bytecode, so such a record is never submitted. It is recognised by
 * its `implementation` field, or, for a record written before that field existed, by a
 * `<name>_Proxy` record at the same address.
 */
export function isProxyAlias(name: string, deployments: UnknownDeployments): boolean {
	const deployment = deployments[name];
	if (deployment.implementation) {
		return true;
	}
	const proxy = deployments[`${name}_Proxy`];
	return !!proxy && proxy.address.toLowerCase() === deployment.address.toLowerCase();
}

/**
 * The deployments to verify: `requestedNames` (every deployment when absent), less the proxy
 * aliases. Throws on a requested name the environment has no deployment for.
 */
export function selectDeploymentsToVerify(
	deployments: UnknownDeployments,
	requestedNames?: string[],
): DeploymentSelection {
	const allNames = Object.keys(deployments);
	const unknownNames = (requestedNames ?? []).filter((name) => !deployments[name]);
	if (unknownNames.length > 0) {
		throw new Error(
			`no deployment named ${unknownNames.map((name) => `"${name}"`).join(', ')}; the environment has ${allNames.join(', ')}`,
		);
	}
	const names: string[] = [];
	const proxyAliases: string[] = [];
	for (const name of requestedNames ?? allNames) {
		if (isProxyAlias(name, deployments)) {
			proxyAliases.push(name);
		} else {
			names.push(name);
		}
	}
	return {names, proxyAliases};
}

/**
 * The `--names <list>` option: comma-separated deployment names, undefined when the option is
 * absent (every deployment). Throws on a list that names nothing (`--names ""`, `--names ,`),
 * which would otherwise verify nothing without saying so.
 */
export function parseNames(names: string | undefined): string[] | undefined {
	if (names === undefined) {
		return undefined;
	}
	const parsed = names
		.split(',')
		.map((name) => name.trim())
		.filter((name) => name.length > 0);
	if (parsed.length === 0) {
		throw new Error(
			`--names "${names}" names no deployment: give comma-separated deployment names, or leave the option out to verify every deployment`,
		);
	}
	return parsed;
}
