import {describe, it, expect} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readFoundryConfig, readTomlTable} from '../src/index.js';

/**
 * rocketh reads a few settings of `foundry.toml`'s active profile (`FOUNDRY_PROFILE`, else
 * `default`), which inherits what it does not set from the default profile as forge's profiles do,
 * and falls back to forge's defaults for the rest.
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

	it('reads the default profile when FOUNDRY_PROFILE is not set, with comments, quotes and multi-line arrays', () => {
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

	it('reads the active profile, FOUNDRY_PROFILE, over the default one, as forge does', () => {
		const text = `
[profile.default]
src = "contracts"
out = "build"
solc = "0.8.28"

[profile.ci]
out = "ci"
solc_version = "0.8.30"
`;
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-config-'));
		const previous = process.env.FOUNDRY_PROFILE;
		try {
			fs.writeFileSync(path.join(root, 'foundry.toml'), text);
			expect(readFoundryConfig(root)).toMatchObject({
				profile: 'default',
				src: 'contracts',
				out: 'build',
				solc: '0.8.28',
			});
			expect(readFoundryConfig(root, 'ci')).toMatchObject({profile: 'ci', src: 'contracts', out: 'ci', solc: '0.8.30'});
			process.env.FOUNDRY_PROFILE = 'ci';
			expect(readFoundryConfig(root)).toMatchObject({profile: 'ci', out: 'ci', solc: '0.8.30'});
		} finally {
			if (previous === undefined) {
				delete process.env.FOUNDRY_PROFILE;
			} else {
				process.env.FOUNDRY_PROFILE = previous;
			}
			fs.rmSync(root, {recursive: true, force: true});
		}
	});

	it('reads a pinned solc only when it is a version, not a path to a compiler', () => {
		const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-config-'));
		try {
			fs.writeFileSync(path.join(root, 'foundry.toml'), '[profile.default]\nsolc = "/usr/bin/solc"\n');
			expect(readFoundryConfig(root, 'default').solc).toBeUndefined();
			fs.writeFileSync(path.join(root, 'foundry.toml'), '[profile.default]\nsolc_version = "0.8.24"\n');
			expect(readFoundryConfig(root, 'default').solc).toBe('0.8.24');
		} finally {
			fs.rmSync(root, {recursive: true, force: true});
		}
	});
});
