import {describe, it, expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readFoundryConfig, readTomlTable} from '../src/index.js';

/**
 * rocketh reads a few path settings of `foundry.toml`'s default profile, and falls back to forge's
 * defaults for what it does not set.
 */
describe('@rocketh/forge - foundry.toml', () => {
	it("falls back to forge's defaults without a foundry.toml", () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-config-'));
		try {
			expect(readFoundryConfig(root)).toMatchObject({
				src: 'src',
				out: 'out',
				test: 'test',
				script: 'script',
				libs: ['lib'],
				found: false,
			});
		} finally {
			fs.rmSync(root, {recursive: true, force: true});
		}
	});

	it('reads the default profile only, with comments, quotes and multi-line arrays', () => {
		const text = `
# comment
[profile.default]
src = "contracts" # trailing comment
out = './build/' # a trailing slash is dropped
libs = [
  "node_modules", # one
  'lib',
]
fs_permissions = [{access = "read", path = "./deployments"}]
optimizer = true
optimizer_runs = 1_000

[profile.ci]
out = "ci"

[rpc_endpoints]
mainnet = "\${MAINNET_RPC_URL}"
`;
		expect(readTomlTable(text, 'profile.default')).toEqual({
			src: 'contracts',
			out: './build/',
			libs: ['node_modules', 'lib'],
			optimizer: true,
			optimizer_runs: 1000,
		});
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-config-'));
		try {
			fs.writeFileSync(path.join(root, 'foundry.toml'), text);
			expect(readFoundryConfig(root)).toMatchObject({
				src: 'contracts',
				out: 'build',
				libs: ['node_modules', 'lib'],
				found: true,
			});
		} finally {
			fs.rmSync(root, {recursive: true, force: true});
		}
	});
});
