/**
 * Integration tests for @rocketh/read-execute: a mined `execute` that reverted reports WHY.
 *
 * On a node that mines a failing transaction instead of rejecting it before mining (anvil, a
 * live network, Hardhat without `throwOnTransactionFailures`), the receipt only says status 0.
 * rocketh then replays the transaction with `eth_call` at the receipt's block, decodes the
 * revert data with the ABI `execute` was given, then the ABI of the deployments at the called
 * address (plus `Error(string)` and `Panic(uint256)`, which are always known) and puts the reason in the
 * `UnsuccessfulTransactionError` it throws. The error keeps its class, `hash` and `receipt`.
 *
 * The replay is a diagnostic only: when it does not revert, or the node refuses it, the error is
 * today's error plus one line saying the reason could not be found.
 */

import {describe, it, expect, vi, afterEach} from 'vitest';
import {encodeErrorResult, getAddress, type Abi} from 'viem';
import {execute} from '../src/index.js';
import {createTestEnvironment, createMockArtifact} from '@rocketh/test-utils';

const NODE_ACCOUNT = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266' as `0x${string}`;
const CONTRACT_ADDRESS = ('0x' + 'a'.repeat(40)) as `0x${string}`;
const RECEIPT_BLOCK = '0x7' as const;

const ABI = [
	{
		type: 'function',
		name: 'setMessage',
		inputs: [{type: 'string', name: 'message'}],
		outputs: [],
		stateMutability: 'nonpayable',
	},
	{type: 'error', name: 'InvalidMessage', inputs: [{name: 'message', type: 'string'}]},
] as const satisfies Abi;

const ERROR_STRING_ABI = [{type: 'error', name: 'Error', inputs: [{name: 'message', type: 'string'}]}] as const;
const PANIC_ABI = [{type: 'error', name: 'Panic', inputs: [{name: 'code', type: 'uint256'}]}] as const;

/** What anvil and geth throw for a reverted `eth_call`: a JSON-RPC error carrying the revert data. */
function revertedCall(data: `0x${string}`) {
	return () => {
		throw Object.assign(new Error('execution reverted'), {code: 3, data});
	};
}

async function createMinedRevertEnvironment(ethCall: (params?: unknown[]) => unknown) {
	return createTestEnvironment({
		accounts: {deployer: NODE_ACCOUNT},
		nodeAccounts: [NODE_ACCOUNT],
		providerConfig: {
			responses: {
				eth_getTransactionReceipt: (params?: unknown[]) => ({
					transactionHash: params?.[0] as `0x${string}`,
					status: '0x0' as const,
					blockHash: `0x${'b'.repeat(64)}` as `0x${string}`,
					blockNumber: RECEIPT_BLOCK,
					transactionIndex: '0x0' as const,
					gasUsed: '0x5208' as const,
					logs: [],
				}),
				eth_call: ethCall,
			},
		},
	});
}

async function setupMinedRevert(ethCall: (params?: unknown[]) => unknown) {
	const {env, provider} = await createMinedRevertEnvironment(ethCall);
	const deployment = await env.save('GreetingsRegistry', {
		address: CONTRACT_ADDRESS,
		...createMockArtifact('GreetingsRegistry', ABI),
		argsData: '0x',
	});
	return {env, provider, deployment};
}

async function executeAndCatch(
	env: Awaited<ReturnType<typeof setupMinedRevert>>['env'],
	deployment: {address: `0x${string}`; abi: typeof ABI},
) {
	try {
		await execute(env)(deployment, {functionName: 'setMessage', args: [''], account: 'deployer'});
	} catch (e) {
		return e as Error & {hash: `0x${string}`; receipt: {status: string}; revertReason?: string};
	}
	throw new Error('execute was expected to throw');
}

describe('@rocketh/read-execute - a mined revert reports its revert reason', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('replays nothing when the transaction succeeds', async () => {
		/**
		 * The replay only runs for a receipt that reports a revert: a successful `execute` makes
		 * no `eth_call`, so existing users pay nothing for it.
		 */
		const {env, provider} = await createTestEnvironment({
			accounts: {deployer: NODE_ACCOUNT},
			nodeAccounts: [NODE_ACCOUNT],
		});
		const deployment = await env.save('GreetingsRegistry', {
			address: CONTRACT_ADDRESS,
			...createMockArtifact('GreetingsRegistry', ABI),
			argsData: '0x',
		});

		const receipt = await execute(env)(deployment, {functionName: 'setMessage', args: ['hello'], account: 'deployer'});

		expect(receipt.status).toBe('0x1');
		expect(provider.getRequests().some((r) => r.method === 'eth_sendTransaction')).toBe(true);
		expect(provider.getRequests().filter((r) => r.method === 'eth_call')).toEqual([]);
	});

	it('gives up on a replay the node never answers, after 5 seconds, and still throws the original error', async () => {
		/**
		 * A node that hangs on the replay's `eth_call` must not hold back the error: the
		 * diagnosis is abandoned after 5 seconds and the message says the replay timed out.
		 */
		vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
		const {env, deployment} = await setupMinedRevert(() => new Promise(() => {}));

		const pending = executeAndCatch(env, deployment);
		await vi.advanceTimersByTimeAsync(5_000);
		const error = await pending;

		expect(error.name).toBe('UnsuccessfulTransactionError');
		expect(error.receipt.status).toBe('0x0');
		expect(error.message).toMatch(/did not succeed.*status 0x0/s);
		expect(error.message).toContain('The revert reason could not be found: the replay timed out after 5 seconds');
		expect(error.revertReason).toBeUndefined();
	});

	it('names the custom error and its arguments, keeping the error class, hash and receipt', async () => {
		/**
		 * Example: `setMessage("")` reverts with `InvalidMessage("")` on anvil.
		 *
		 * ```typescript
		 * await env.execute(GreetingsRegistry, {functionName: 'setMessage', args: [''], account: user});
		 * // transaction 0x... did not succeed: its receipt reports status 0x0. ...
		 * // It reverted with InvalidMessage("").
		 * ```
		 */
		const {env, provider, deployment} = await setupMinedRevert(
			revertedCall(encodeErrorResult({abi: ABI, errorName: 'InvalidMessage', args: ['']})),
		);

		const error = await executeAndCatch(env, deployment);

		expect(error.name).toBe('UnsuccessfulTransactionError');
		expect(error.message).toMatch(/did not succeed.*status 0x0/s);
		expect(error.message).toContain('It reverted with InvalidMessage("").');
		expect(error.revertReason).toBe('InvalidMessage("")');
		expect(error.receipt.status).toBe('0x0');
		const sent = provider.getRequests().find((r) => r.method === 'eth_sendTransaction');
		expect(error.hash).toMatch(/^0x[0-9a-f]{64}$/);

		// The replay is the transaction rocketh sent, at the block it was mined in.
		const replay = provider.getRequests().find((r) => r.method === 'eth_call');
		const sentParams = sent!.params![0] as {from: string; to: string; data: string};
		const [callParams, blockTag] = replay!.params as [{from: string; to: string; data: string}, string];
		expect(callParams.from.toLowerCase()).toBe(sentParams.from.toLowerCase());
		expect(callParams.to).toBe(sentParams.to);
		expect(callParams.data).toBe(sentParams.data);
		expect(blockTag).toBe(RECEIPT_BLOCK);
	});

	it('gives the string of require(false, "msg")', async () => {
		const {env, deployment} = await setupMinedRevert(
			revertedCall(encodeErrorResult({abi: ERROR_STRING_ABI, errorName: 'Error', args: ['message is empty']})),
		);

		const error = await executeAndCatch(env, deployment);

		expect(error.message).toContain('It reverted with Error("message is empty").');
	});

	it('gives the code and meaning of a Panic', async () => {
		const {env, deployment} = await setupMinedRevert(
			revertedCall(encodeErrorResult({abi: PANIC_ABI, errorName: 'Panic', args: [0x11n]})),
		);

		const error = await executeAndCatch(env, deployment);

		expect(error.message).toContain('It reverted with Panic(0x11): arithmetic underflow or overflow.');
	});

	it('says the reason could not be found when the replay does not revert', async () => {
		/**
		 * A transaction that ran out of gas, or whose outcome depended on state that changed,
		 * may succeed when replayed. The error then stays today's error, plus one line.
		 */
		const {env, deployment} = await setupMinedRevert(() => '0x');

		const error = await executeAndCatch(env, deployment);

		expect(error.name).toBe('UnsuccessfulTransactionError');
		expect(error.message).toMatch(/did not succeed.*status 0x0/s);
		expect(error.message).toContain('The revert reason could not be found: replaying it with eth_call at block 7');
		expect(error.revertReason).toBeUndefined();
	});

	it('says the reason could not be found, and still throws the same error, when the node refuses the replay', async () => {
		/**
		 * A node without the historical state (a pruned node asked for an old block) refuses the
		 * call. The replay's own failure never replaces the original error.
		 */
		const {env, deployment} = await setupMinedRevert(() => {
			throw new Error('missing trie node');
		});

		const error = await executeAndCatch(env, deployment);

		expect(error.name).toBe('UnsuccessfulTransactionError');
		expect(error.receipt.status).toBe('0x0');
		expect(error.message).toMatch(/did not succeed.*status 0x0/s);
		expect(error.message).toContain(
			'The revert reason could not be found: replaying it with eth_call at block 7 failed without revert data',
		);
		expect(error.message).toContain('missing trie node');
		expect(error.revertReason).toBeUndefined();
	});

	it('decodes a custom error of a contract that is not a deployment of the environment, with the ABI given to execute', async () => {
		/**
		 * Example: calling a contract the environment has no record of (deployed elsewhere, or by
		 * another project), with its address and ABI. `execute` passes that ABI along, so its
		 * custom errors are decoded too.
		 *
		 * ```typescript
		 * await env.execute({address: registryAddress, abi: GreetingsRegistryABI}, {functionName: 'setMessage', args: [''], account: user});
		 * // It reverted with InvalidMessage("").
		 * ```
		 */
		const {env} = await createMinedRevertEnvironment(
			revertedCall(encodeErrorResult({abi: ABI, errorName: 'InvalidMessage', args: ['']})),
		);
		expect(env.fromAddressToNamedABIOrNull(CONTRACT_ADDRESS)).toBeNull();

		const error = await executeAndCatch(env, {address: CONTRACT_ADDRESS, abi: ABI});

		expect(error.name).toBe('UnsuccessfulTransactionError');
		expect(error.message).toContain('It reverted with InvalidMessage("").');
		expect(error.revertReason).toBe('InvalidMessage("")');
	});

	it('still decodes with the records at the called address an error the given ABI does not declare', async () => {
		/**
		 * The ABI given to `execute` is tried first, then the error entries of the deployment
		 * records at the address (a proxy's implementation, for instance), then `Error(string)`
		 * and `Panic(uint256)`.
		 */
		const IMPLEMENTATION_ERROR_ABI = [
			{type: 'error', name: 'NotOwner', inputs: [{name: 'caller', type: 'address'}]},
		] as const;
		const {env} = await createMinedRevertEnvironment(
			revertedCall(encodeErrorResult({abi: IMPLEMENTATION_ERROR_ABI, errorName: 'NotOwner', args: [NODE_ACCOUNT]})),
		);
		await env.save('GreetingsRegistry_Implementation', {
			address: CONTRACT_ADDRESS,
			...createMockArtifact('GreetingsRegistry_Implementation', IMPLEMENTATION_ERROR_ABI),
			argsData: '0x',
		});

		const error = await executeAndCatch(env, {address: CONTRACT_ADDRESS, abi: ABI});

		expect(error.revertReason).toBe(`NotOwner(${getAddress(NODE_ACCOUNT)})`);
	});
});
