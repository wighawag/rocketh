/**
 * `HARDHAT_FORK=mainnet npx hardhat deploy --save-deployments true`: a fork run asked to save is an
 * error (`docs/adr/0023-a-fork-run-does-not-save.md`).
 *
 * A fork run reads the forked network's deployment records, and its writes are a rehearsal, so
 * saving would put the rehearsal into `deployments/mainnet`, where the next real run, an export and
 * a frontend trust it. The task used to force `saveDeployments: false` on a fork, which kept those
 * records safe but ignored `--save-deployments true` without a word. It now fails, with the message
 * rocketh core gives every caller, before compiling and before any script runs.
 *
 * Only an EXPLICIT `--save-deployments true` counts. The task's own default is to save, so on a
 * fork it now hands the run NO value when the option is absent and core's fork default (not
 * saving) applies; handing it its own `true` would make every `HARDHAT_FORK` run an error.
 *
 * Covered in two steps, like the task's fee options: what the task's action HANDS to
 * `loadAndExecuteDeploymentsFromFiles` (mocked so the parameters can be inspected), and, for the
 * refusal, that the run is never started. What core does with the parameters a fork run hands it
 * is pinned in `fork-does-not-save.test.ts` (this package) and in `rocketh`'s own tests.
 */

import {describe, it, expect, vi, beforeEach} from 'vitest';
import {refuseSavingAForkRun, resolveExecutionParams, resolveConfig} from 'rocketh';

const captured = vi.hoisted(() => ({
	params: undefined as Record<string, unknown> | undefined,
	built: false,
	network: {isFork: false, environment: 'sepolia' as unknown, type: 'http'},
}));

vi.mock('@rocketh/node', async (importOriginal) => {
	const original = await importOriginal<typeof import('@rocketh/node')>();
	return {
		...original,
		loadAndExecuteDeploymentsFromFiles: vi.fn(async (params: Record<string, unknown>) => {
			captured.params = params;
			return {} as never;
		}),
	};
});

vi.mock('../src/helpers.js', () => ({
	generateForkConfig: vi.fn(async () => ({
		connection: {networkConfig: {type: captured.network.type}},
		environment: captured.network.environment,
		isFork: captured.network.isFork,
		provider: {},
	})),
}));

const {default: runDeployTask, resolveSaveDeployments} = await import('../src/tasks/deploy.js');

/** A hardhat EDR node forking mainnet, as `HARDHAT_FORK=mainnet` sets it up. */
function onAFork() {
	captured.network = {isFork: true, environment: {fork: 'mainnet'}, type: 'edr-simulated'};
}

/** An ordinary run against a live network. */
function onSepolia() {
	captured.network = {isFork: false, environment: 'sepolia', type: 'http'};
}

const hre = {
	tasks: {
		getTask: () => ({
			run: async () => {
				captured.built = true;
			},
		}),
	},
};

async function runWith(saveDeployments?: string) {
	captured.params = undefined;
	captured.built = false;
	await (runDeployTask as unknown as (args: unknown, hre: unknown) => Promise<void>)(
		{skipPrompts: true, reportGasUsed: false, saveDeployments},
		hre,
	);
	return captured.params!;
}

/** The message core raises for any caller, which the task must give word for word. */
function coreRefusal(): string {
	try {
		refuseSavingAForkRun({environment: {fork: 'mainnet'}, saveDeployments: true});
	} catch (err) {
		return (err as Error).message;
	}
	throw new Error('core did not refuse a fork run asked to save');
}

describe('hardhat-deploy `deploy` task: --save-deployments on a fork', () => {
	beforeEach(() => {
		captured.params = undefined;
		captured.built = false;
	});

	/**
	 * The error, with core's own message, raised BEFORE compiling: neither the build nor the run
	 * is started, so no script runs and the forked network's records are not touched.
	 */
	it('fails on `--save-deployments true` with HARDHAT_FORK, before compiling or running', async () => {
		onAFork();
		await expect(runWith('true')).rejects.toThrow(coreRefusal());
		expect(captured.built).toBe(false);
		expect(captured.params).toBeUndefined();
	});

	/**
	 * Without the option a fork run is NOT an error: the task hands the run no value at all, so core's
	 * fork default (not saving) decides. `undefined` rather than `false` is the point: it is what core
	 * resolves, and resolving it is shown to give `false`.
	 */
	it('hands no saveDeployments on a fork when the option is absent, so core does not save', async () => {
		onAFork();
		const params = await runWith();

		expect(params.environment).toEqual({fork: 'mainnet'});
		expect(params.saveDeployments).toBeUndefined();
		const resolved = resolveExecutionParams(
			resolveConfig({accounts: {}}),
			{environment: params.environment as {fork: string}, saveDeployments: params.saveDeployments as undefined},
			31337,
		);
		expect(resolved.saveDeployments).toBe(false);
	});

	/** An explicit `--save-deployments false` on a fork is honoured, as it always was. */
	it('hands an explicit false through on a fork', async () => {
		onAFork();
		expect((await runWith('false')).saveDeployments).toBe(false);
	});

	/** Off a fork nothing changed: the task saves by default and the option still wins. */
	it('keeps the ordinary run as it was', async () => {
		onSepolia();
		expect((await runWith()).saveDeployments).toBe(true);
		expect((await runWith('true')).saveDeployments).toBe(true);
		expect((await runWith('false')).saveDeployments).toBe(false);
	});

	/** The whole decision, as one table. */
	it('resolves the option per network', () => {
		const fork = {isFork: true, isMemoryNetwork: true};
		const memory = {isFork: false, isMemoryNetwork: true};
		const live = {isFork: false, isMemoryNetwork: false};

		expect(resolveSaveDeployments(undefined, fork)).toBeUndefined();
		expect(resolveSaveDeployments('true', fork)).toBe(true);
		expect(resolveSaveDeployments('false', fork)).toBe(false);

		expect(resolveSaveDeployments(undefined, memory)).toBe(false);
		expect(resolveSaveDeployments('true', memory)).toBe(true);

		expect(resolveSaveDeployments(undefined, live)).toBe(true);
		expect(resolveSaveDeployments('false', live)).toBe(false);
	});
});
