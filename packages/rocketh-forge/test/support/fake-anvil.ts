export const FAKE_ANVIL = `#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
if (process.env.FAKE_ANVIL_PID_FILE) {
	fs.writeFileSync(process.env.FAKE_ANVIL_PID_FILE, String(process.pid));
}
http
	.createServer((req, res) => {
		let body = '';
		req.on('data', (chunk) => (body += chunk));
		req.on('end', () => {
			const {id, method} = JSON.parse(body);
			if (method === 'fake_die') {
				// dies from a signal, as when the OOM killer or \`pkill\` ends anvil
				process.kill(process.pid, 'SIGKILL');
				return;
			}
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({jsonrpc: '2.0', id, result: '0x7a69'}));
		});
	})
	.listen(port, '127.0.0.1');
`;
