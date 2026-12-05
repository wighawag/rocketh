/**
 * `HARDHAT_FORK=sepolia npx hardhat deploy`: the task no longer forces `--skip-prompts` on a fork,
 * so rocketh core's fork rule decides whether the run asks.
 *
 * `HARDHAT_FORK` makes the task connect to a `fork` network that Hardhat builds as `edr-simulated`
 * (`generateForkConfig` in `helpers.ts`), the type the task otherwise reads as an in-memory network,
 * where it forces `skipPrompts` (there is nothing to protect there, and no Safe to execute anything
 * on). On a fork that hid core's rule: a fork run whose node confirms it is one (Hardhat's engine
 * answers `hardhat_metadata` with a `forkedNetwork`) asks nothing by default, and
 * `environments.<name>.whenForked.confirm: true` makes it ask. So the task now hands a fork run
 * `askBeforeProceeding: true`, as for a live network, and leaves the decision to core.
 *
 * That also means `--on-unknown-signer throw` is no longer forced on a fork: the policy resolves as
 * for any run (the option, then the chain config, then `'auto'`), so a rehearsal pauses for a Safe
 * when a terminal is attached. A plain in-memory network keeps both forced.
 *
 * Covered like the task's other options: what the action HANDS to
 * `loadAndExecuteDeploymentsFromFiles` (mocked so the parameters can be inspected). What core does
 * with `askBeforeProceeding` on a fork is pinned in `rocketh`'s `fork-confirm.test.ts`.
 */

import {describe, it, expect, vi, beforeEach} from 'vitest';

const captured = vi.hoisted(() => ({
	params: undefined as Record<string, unknown> | undefined,
	network: {isFork: false, environment: 'hardhat' as unknown, type: 'edr-simulated'},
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

const {default: runDeployTask, resolveSkipPrompts} = await import('../src/tasks/deploy.js');

/** A Hardhat EDR engine forking sepolia, as `HARDHAT_FORK=sepolia` sets it up. */
function onAFork() {
	captured.network = {isFork: true, environment: {fork: 'sepolia'}, type: 'edr-simulated'};
}

/** Hardhat's default in-memory network. */
function inMemory() {
	captured.network = {isFork: false, environment: 'hardhat', type: 'edr-simulated'};
}

const hre = {tasks: {getTask: () => ({run: async () => {}})}};

async function runWith(args: {skipPrompts?: boolean; onUnknownSigner?: string} = {}) {
	captured.params = undefined;
	await (runDeployTask as unknown as (args: unknown, hre: unknown) => Promise<void>)(
		{skipPrompts: args.skipPrompts ?? false, onUnknownSigner: args.onUnknownSigner, reportGasUsed: false},
		hre,
	);
	return captured.params!;
}

describe('hardhat-deploy `deploy` task: confirmation on a fork', () => {
	beforeEach(() => {
		captured.params = undefined;
	});

	/** The fork is handed to core with the question enabled, and no forced policy. */
	it('does not force skipPrompts with HARDHAT_FORK, so core decides', async () => {
		onAFork();
		const params = await runWith();
		expect(params.environment).toEqual({fork: 'sepolia'});
		expect(params.askBeforeProceeding).toBe(true);
		expect(params.onUnknownSigner).toBeUndefined();
	});

	/** `--on-unknown-signer` given on a fork now reaches core, as on any other network. */
	it('passes --on-unknown-signer through on a fork', async () => {
		onAFork();
		expect((await runWith({onUnknownSigner: 'ask'})).onUnknownSigner).toBe('ask');
	});

	/** `--skip-prompts` is unchanged: nothing asked, and the policy forced to `throw`. */
	it('still asks nothing and forces `throw` with --skip-prompts on a fork', async () => {
		onAFork();
		const params = await runWith({skipPrompts: true});
		expect(params.askBeforeProceeding).toBe(false);
		expect(params.onUnknownSigner).toBe('throw');
	});

	/** A plain in-memory network still forces both: nothing to protect, no Safe to execute on. */
	it('still forces skipPrompts on a plain in-memory network', async () => {
		inMemory();
		const params = await runWith();
		expect(params.askBeforeProceeding).toBe(false);
		expect(params.onUnknownSigner).toBe('throw');
	});

	/** The whole decision, as one table. */
	it('resolves skipPrompts per network', () => {
		const fork = {isFork: true, isMemoryNetwork: true};
		const memory = {isFork: false, isMemoryNetwork: true};
		const live = {isFork: false, isMemoryNetwork: false};

		expect(resolveSkipPrompts(false, fork)).toBe(false);
		expect(resolveSkipPrompts(true, fork)).toBe(true);
		expect(resolveSkipPrompts(false, memory)).toBe(true);
		expect(resolveSkipPrompts(false, live)).toBe(false);
		expect(resolveSkipPrompts(true, live)).toBe(true);
	});
});
