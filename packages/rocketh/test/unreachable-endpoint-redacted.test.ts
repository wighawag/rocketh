import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {inspect} from 'node:util';
import {describe, expect, it} from 'vitest';
import type {ExecutionParams, UserConfig} from '@rocketh/core/types';
import {getChainIdForEnvironment, resolveConfig} from '../src/executor/index.js';

/**
 * RPC providers put the API key in the url, and these errors end up in CI logs: they name the node
 * that was asked, and nothing else of its url, in the message, in the cause and in the stack.
 */
const KEY = 'hunter2';

async function failure(base: string, run: 'fork' | 'dev'): Promise<unknown> {
	const rpcUrl = `${base}/v3/${KEY}?apikey=${KEY}`;
	const [config, params]: [UserConfig, ExecutionParams] =
		run === 'fork'
			? [{environments: {mainnet: {whenForked: {rpcUrl}}}}, {environment: {fork: 'mainnet'}}]
			: [{environments: {localhost: {chain: 31337, overrides: {rpcUrl}}}}, {environment: 'localhost'}];
	try {
		await getChainIdForEnvironment(resolveConfig(config), run === 'fork' ? 'mainnet' : 'localhost', params);
	} catch (err) {
		return err;
	}
	throw new Error('expected the chain id not to be found');
}

describe.each(['fork', 'dev'] as const)('a %s run that cannot learn the chain id of its node', (run) => {
	it('names the node without the rest of its url, when it is down', async () => {
		const err = await failure('http://127.0.0.1:1', run);
		expect((err as Error).message).toContain('Could not reach the node at http://127.0.0.1:1/<redacted>?<redacted> to');
		expect((err as Error).cause).toBeInstanceOf(Error);
		expect(inspect(err, {depth: 10})).not.toContain(KEY);
	});

	it('does the same when the answer is not a chain id, which may quote the url', async () => {
		const server = createServer((request, response) => {
			response.setHeader('content-type', 'application/json');
			const result = `no such project: http://${request.headers.host}${request.url}`;
			response.end(JSON.stringify({jsonrpc: '2.0', id: 1, result}));
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		try {
			const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
			const err = await failure(base, run);
			expect((err as Error).message).toContain(`The node at ${base}/<redacted>?<redacted> answered "no such project`);
			expect(inspect(err, {depth: 10})).not.toContain(KEY);
		} finally {
			server.close();
		}
	});
});
