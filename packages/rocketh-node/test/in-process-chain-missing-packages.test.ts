/**
 * A `memory` run in a project that has not installed the packages of the in-process chain: they are made
 * unresolvable for `@rocketh/node`, as they are there.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {configVariable} from 'rocketh';
import {expect, it, vi} from 'vitest';
import {loadAndExecuteDeploymentsFromFiles} from '../src/executor/index.js';
import {InProcessChainUnavailableError} from '../src/in-process-chain.js';

vi.mock('node:module', async (original) => {
	const actual = await original<typeof import('node:module')>();
	return {
		...actual,
		createRequire: () => ({
			resolve(module: string) {
				throw Object.assign(new Error(`Cannot find module '${module}'`), {code: 'MODULE_NOT_FOUND'});
			},
		}),
	};
});

it('stops before it reads a secret, naming all of them', async () => {
	const project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-in-process-missing-'));
	const originalCwd = process.cwd();
	const config = {
		accounts: {deployer: {default: 0}},
		environments: {memory: {overrides: {localAccounts: [configVariable('DEPLOYER_KEY')]}}},
	};
	fs.writeFileSync(path.join(project, 'package.json'), '{"type": "module"}');
	fs.writeFileSync(path.join(project, 'rocketh.js'), `export const config = ${JSON.stringify(config)};`);
	const resolveConfigurationVariable = vi.fn();
	process.chdir(project);
	try {
		const run = loadAndExecuteDeploymentsFromFiles({resolveConfigurationVariable});

		await expect(run).rejects.toThrow(InProcessChainUnavailableError);
		await expect(run).rejects.toThrow('npm install --save-dev webevm @webevm/devnode evm2-wasm (');
		expect(resolveConfigurationVariable).not.toHaveBeenCalled();
	} finally {
		process.chdir(originalCwd);
		fs.rmSync(project, {recursive: true, force: true});
	}
});
