import {loadDeploymentsFromFiles} from '@rocketh/node';
import type {ResolvedUserConfig} from '@rocketh/core/types';
import {submitSourcesToEtherscan} from './etherscan.js';
import {submitSourcesToSourcify} from './sourcify.js';
import {submitSourcesToBlockscout} from './blockscout.js';
import {selectDeploymentsToVerify, type DeploymentSelection} from './deployments-to-verify.js';

export type EtherscanOptions = {
	type: 'etherscan';
	endpoint?: string;
	apiKey?: string;
	license?: string;
	forceLicense?: boolean;
	fixMispell?: boolean;
	/** ask Etherscan to mark a verified `<name>_Proxy` as a proxy of its recorded implementation (default true) */
	proxyMarking?: boolean;
};

export type SourcifyOptions = {
	type: 'sourcify';
	endpoint?: string;
};

export type BlockscoutOptions = {
	type: 'blockscout';
	endpoint?: string;
	// version?: string;
};

export type VerificationOptions = {
	verifier: EtherscanOptions | SourcifyOptions | BlockscoutOptions;
	/** the deployments to verify (every one when absent); a proxy's `<name>` alias is never submitted */
	deploymentNames?: string[];
	/** minimum time between two requests, in ms; for Etherscan it defaults to 350 (its free tier allows 3 calls per second), 0 disables it */
	minInterval?: number;
	logErrorOnFailure?: boolean;
};

export async function run(config: ResolvedUserConfig, environmentName: string, options: VerificationOptions) {
	const {deployments, chainId} = await loadDeploymentsFromFiles(config.deployments, environmentName, false);

	if (Object.keys(deployments).length === 0) {
		console.log(`the environment ${environmentName} has zero deployments`);
		process.exit();
	}

	if (!chainId) {
		console.error(`the environment ${environmentName} has no chainId recorded`);
		process.exit(1);
	}

	let selection: DeploymentSelection;
	try {
		selection = selectDeploymentsToVerify(deployments, options.deploymentNames);
	} catch (err) {
		console.error((err as Error).message);
		process.exit(1);
	}
	for (const name of selection.proxyAliases) {
		console.log(
			`skipping ${name} (${deployments[name].address}): it is a proxy's address recorded with its implementation's ABI and sources, which an explorer cannot match. The proxy and the implementation are verified from their own records (${name}_Proxy, ${name}_Implementation).`,
		);
	}

	if (options.verifier.type === 'etherscan') {
		await submitSourcesToEtherscan(
			{
				chainId,
				deployments,
				networkName: environmentName, // TODO ? should this not be the actual network name
				deploymentNames: selection.names,
				minInterval: options.minInterval,
				logErrorOnFailure: options.logErrorOnFailure,
			},
			options.verifier,
		);
	} else if (options.verifier.type === 'sourcify') {
		await submitSourcesToSourcify(
			{
				chainId,
				deployments,
				networkName: environmentName, // TODO ? should this not be the actual network name
				deploymentNames: selection.names,
				minInterval: options.minInterval,
				logErrorOnFailure: options.logErrorOnFailure,
			},
			options.verifier,
		);
	} else if (options.verifier.type === 'blockscout') {
		await submitSourcesToBlockscout(
			{
				chainId,
				deployments,
				networkName: environmentName, // TODO ? should this not be the actual network name
				deploymentNames: selection.names,
				minInterval: options.minInterval,
				logErrorOnFailure: options.logErrorOnFailure,
			},
			options.verifier,
		);
	}
}
