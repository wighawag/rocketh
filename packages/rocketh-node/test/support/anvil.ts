import {spawn, spawnSync} from 'node:child_process';
import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';

export const anvilInstalled = spawnSync('anvil', ['--version'], {stdio: 'ignore'}).status === 0;

/** A real anvil on a port it picks, for the tests that skip themselves when it is not installed. */
export async function startAnvil(): Promise<{provider: JSONRPCHTTPProvider; stop(): void}> {
	const node = spawn('anvil', ['--port', '0'], {stdio: ['ignore', 'pipe', 'ignore']});
	const url = await new Promise<string>((resolve, reject) => {
		let output = '';
		node.once('exit', () => reject(new Error(`anvil stopped: ${output}`)));
		node.stdout.on('data', (chunk) => {
			output += chunk;
			const address = /Listening on (\S+)/.exec(output)?.[1];
			if (address) resolve(`http://${address}`);
		});
	});
	return {provider: new JSONRPCHTTPProvider(url), stop: () => void node.kill('SIGKILL')};
}
