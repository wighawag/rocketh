/**
 * `npx hardhat deploy --export deployments.ts [--named-exports]`: export the network's deployments at
 * the end of a successful run that saved them, as `rocketh --export` does.
 *
 * Covered here: the options the task DECLARES, the export requests the task's action HANDS to
 * `loadAndExecuteDeploymentsFromFiles` (mocked so the parameters can be inspected; the parser stays
 * the real `parseExportOption` from `@rocketh/node`, the one the `rocketh` CLI calls), the refusals
 * raised before compiling, and a failed export surfacing as a `HardhatPluginError`. What the run then
 * does with the request (the export, its skips, its failure) is pinned in `@rocketh/node`'s
 * `deploy-run-export.integration.test.ts`, through the same parameters.
 */

import {describe, it, expect, vi, beforeEach} from 'vitest';
import {ArgumentType} from 'hardhat/types/arguments';
import {HardhatPluginError} from 'hardhat/plugins';
import {RunExportError, parseExportOption} from '@rocketh/node';

const state = vi.hoisted(() => ({
	params: undefined as Record<string, unknown> | undefined,
	error: undefined as unknown,
	compiled: false,
}));

vi.mock('@rocketh/node', async (importOriginal) => {
	const original = await importOriginal<typeof import('@rocketh/node')>();
	return {
		...original,
		loadAndExecuteDeploymentsFromFiles: vi.fn(async (params: Record<string, unknown>) => {
			state.params = params;
			if (state.error) {
				throw state.error;
			}
			return {} as never;
		}),
	};
});

vi.mock('../src/helpers.js', () => ({
	generateForkConfig: vi.fn(async () => ({
		connection: {networkConfig: {type: 'http'}},
		environment: 'sepolia',
		isFork: false,
		provider: {},
	})),
}));

const {default: hardhatPlugin} = await import('../src/index.js');
const {default: runDeployTask, resolveExportOptions} = await import('../src/tasks/deploy.js');

const BASE_ARGS = {skipPrompts: true, reportGasUsed: false, noCompile: true};

const hre = {
	tasks: {
		getTask: () => ({
			run: async () => {
				state.compiled = true;
			},
		}),
	},
};

async function runWith(args: {export?: string; namedExports?: boolean; noCompile?: boolean}) {
	await (runDeployTask as unknown as (args: unknown, hre: unknown) => Promise<void>)({...BASE_ARGS, ...args}, hre);
	return state.params!;
}

describe('hardhat-deploy `deploy` task: --export and --named-exports', () => {
	beforeEach(() => {
		state.params = undefined;
		state.error = undefined;
		state.compiled = false;
	});

	it('declares --export, an optional string, and the --named-exports flag', () => {
		const deployTask = hardhatPlugin.tasks!.find((task) => task.id.join(' ') === 'deploy')!;
		const options = (deployTask as unknown as {options: Record<string, {type: ArgumentType; defaultValue: unknown}>})
			.options;
		expect(options.export).toMatchObject({type: ArgumentType.STRING_WITHOUT_DEFAULT, defaultValue: undefined});
		expect(options.namedExports).toMatchObject({type: ArgumentType.FLAG});
	});

	/** The point of sharing the parser: both commands hand the run the same export requests. */
	it('hands the run the same export request the rocketh CLI builds', async () => {
		const params = await runWith({export: 'web/deployments.ts,web/deployments.json'});
		expect(params.export).toEqual([{out: ['web/deployments.ts', 'web/deployments.json']}]);
		// `toExecutionParams` (the rocketh CLI's boundary) calls this very function for its `--export`
		expect(params.export).toEqual(parseExportOption({export: 'web/deployments.ts,web/deployments.json'}));

		const named = await runWith({export: 'web/deployments.ts', namedExports: true});
		expect(named.export).toEqual([{out: ['web/deployments.ts'], namedExports: true}]);
	});

	it('asks for no export when --export is absent', async () => {
		expect((await runWith({})).export).toBeUndefined();
	});

	it('refuses an unknown extension, and --named-exports with .json, before compiling', async () => {
		await expect(runWith({export: 'deployments.mjs', noCompile: false})).rejects.toThrow(HardhatPluginError);
		await expect(runWith({export: 'deployments.json', namedExports: true, noCompile: false})).rejects.toThrow(
			/--named-exports cannot apply to a JSON file/,
		);
		expect(state.compiled).toBe(false);
		expect(state.params).toBeUndefined();
		expect(() => resolveExportOptions({namedExports: true})).toThrow(HardhatPluginError);
	});

	/** An export that failed after a saved deployment: a plugin error, so the task exits non-zero. */
	it('reports a failed export as a HardhatPluginError carrying its message', async () => {
		state.error = new RunExportError({
			environmentName: 'sepolia',
			failures: [{request: {out: ['web/deployments.ts'], namedExports: true}, error: new Error('bad name')}],
		});

		const error = await runWith({export: 'web/deployments.ts', namedExports: true}).catch((err: unknown) => err);

		expect(error).toBeInstanceOf(HardhatPluginError);
		expect((error as Error).message).toContain('web/deployments.ts');
		expect((error as Error).message).toContain('succeeded and was saved');
	});
});
