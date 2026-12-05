import type {ExportProviderConnector} from '@rocketh/node';
import type {EIP1193CoreProvider} from 'eip-1193';

/** Connects the on-chain verify to an RPC endpoint over HTTP, as `rocketh-export --verify` always has. */
export const connectJsonRpcProvider: ExportProviderConnector = async (endpoint) => {
	const {JSONRPCHTTPProvider} = await import('@eip-1193/jsonrpc-provider');
	return new JSONRPCHTTPProvider(endpoint) as EIP1193CoreProvider;
};
