/**
 * Integration test for `@rocketh/deploy` - the "reusing" log names the address checksummed.
 *
 * A record keeps the address as the node reported it (a receipt's `contractAddress` is
 * lowercase), but the log a user reads, and copies into an explorer, prints it in the
 * EIP-55 form explorers show, so searching one for the other matches.
 */

import {describe, it, expect} from 'vitest';
import {getAddress} from 'viem';
import {createMockArtifact, createNodeHeldEnvironment} from '@rocketh/test-utils';

type Captured = {namespace: string; level: string; message: string};
const captured: Captured[] = [];

// named-logs resolves its factory when `logs()` is called, at the module's load: hook it first
(globalThis as {_logFactory?: unknown})._logFactory = (namespace: string) =>
	new Proxy(
		{},
		{
			get:
				(_target, level: string) =>
				(...data: unknown[]) =>
					captured.push({namespace, level, message: data.map(String).join(' ')}),
		},
	);
const {deploy} = await import('../src/index.js');

describe('@rocketh/deploy - reusing log', () => {
	it('prints the reused address checksummed, whatever case the record holds', async () => {
		const {env} = await createNodeHeldEnvironment();
		const _deploy = deploy(env);
		const artifact = createMockArtifact('Reused');

		const first = await _deploy('Reused', {account: 'deployer', artifact, args: [1n]});
		const second = await _deploy('Reused', {account: 'deployer', artifact, args: [1n]});
		expect(second.newlyDeployed).toBe(false);

		const reusing = captured.filter((c) => c.namespace === '@rocketh/deploy' && c.message.startsWith('reusing'));
		expect(reusing.map((c) => c.message)).toEqual([`reusing "Reused" at ${getAddress(first.address)}`]);
	});
});
