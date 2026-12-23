import {HardhatPluginError} from 'hardhat/plugins';
import {UnconfirmedForkError, formatUnconfirmedForkMessage} from 'rocketh';
import {describeEndpoint, type NetworkDescription} from './account-errors.js';

/**
 * Run `action`, turning a `HARDHAT_FORK` run refused because its node is not a fork into a
 * `HardhatPluginError` (the message, no stack trace), with what to check in a hardhat project:
 * the network the connection was opened on, since `whenForked.rpcUrl` is not read there. Every other
 * error passes through untouched.
 */
export async function reportingUnconfirmedFork<T>(network: NetworkDescription, action: () => Promise<T>): Promise<T> {
	try {
		return await action();
	} catch (err) {
		if (!(err instanceof UnconfirmedForkError)) {
			throw err;
		}
		const {forkedNetworkName} = err.data;
		const endpoint = err.data.endpoint ?? (await describeEndpoint(network));
		throw new HardhatPluginError(
			'hardhat-deploy',
			formatUnconfirmedForkMessage(
				{forkedNetworkName, ...(endpoint !== undefined && {endpoint})},
				{
					fix:
						`This run is connected to the hardhat network "${network.networkName}". With HARDHAT_FORK=${forkedNetworkName} ` +
						`it must be one that forks '${forkedNetworkName}': the network "fork" that \`addForkConfiguration\` adds in ` +
						`your hardhat config, which a script or a test that opens its own connection has to name ` +
						`(\`network.create({network: 'fork'})\`). To run on "${network.networkName}" itself, unset HARDHAT_FORK.`,
				},
			),
		);
	}
}
