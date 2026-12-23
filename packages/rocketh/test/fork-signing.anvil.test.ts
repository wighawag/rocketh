/**
 * What rocketh signs on a fork, against a REAL anvil forking another one that stands for the live network
 * (ADR 0030).
 *
 * anvil reports the chain id of the network it forks, so what is signed for the fork is valid on the live
 * network. By default nothing is signed there: anvil impersonates the accounts rocketh holds the keys of.
 * The rehearsal then does what the live run does, transaction for transaction, and leaves nothing behind
 * that could be broadcast. The first test of `signTransactions` shows the replay this prevents.
 *
 * Skipped when `anvil` is not installed. The cases that need no node are in
 * `packages/rocketh-deploy/test/fork-signing.integration.test.ts`.
 */

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import type {DeploymentEnvironmentConfig, Environment, UserConfig} from '@rocketh/core/types';
import {loadEnvironmentFromStore} from '../src/executor/index.js';
import {anvilInstalled, memoryStore, startAnvil, type Anvil} from './support/anvil.js';

const SEPOLIA = 11155111;
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
/** Another public one (BIP-39's test vectors), so that the fork node holds no key of `TEST_MNEMONIC`. */
const FORK_MNEMONIC = `${'abandon '.repeat(11)}about`;
const NOBODY = '0x00000000000000000000000000000000000000aa';
/** `LOCAL_0` mistyped: the case of its first letter is another one. */
const BAD_CHECKSUM = '0xF39Fd6e51aad88F6F4ce6aB8827279cffFb92266';

/** Init code whose contract holds, as its code, the `tx.origin` it was created by. */
const RECORDS_ITS_ORIGIN = '0x3260005260206000f3';

type Request = {method: string; params?: unknown[]};

/** The node of `anvil`, and every request made to it. */
function recording({provider}: Anvil) {
	const requests: Request[] = [];
	return {
		requests,
		provider: {
			request: (args: Request) => {
				requests.push(args);
				return provider.request(args as never);
			},
		} as unknown as EIP1193ProviderWithoutEvents,
	};
}

/** `rocketh -e sepolia`, with `--is-fork` when `fork`. */
function sepolia(
	provider: EIP1193ProviderWithoutEvents,
	{fork, whenForked, autoMine}: {fork: boolean; autoMine?: boolean} & Pick<DeploymentEnvironmentConfig, 'whenForked'>,
): Promise<Environment> {
	const config: UserConfig = {
		accounts: {deployer: 0},
		defaultPollingInterval: 0.01,
		environments: {sepolia: {chain: SEPOLIA, overrides: {localAccounts: {mnemonic: TEST_MNEMONIC}}, whenForked}},
	};
	return loadEnvironmentFromStore(
		config,
		{provider, environment: fork ? {fork: 'sepolia'} : 'sepolia', saveDeployments: false, autoMine},
		memoryStore(),
	);
}

/** What a deploy script does: a contract, then two calls. Returns what the chain says of each transaction. */
async function deployAndCall(env: Environment) {
	const from = env.namedAccounts.deployer as `0x${string}`;
	const {provider, chain} = env.network;
	const chainId = `0x${chain.id.toString(16)}` as const;
	const common = {type: '0x2', from, chainId} as const;
	const {address} = await env.broadcastDeployment(
		'Origin',
		{type: 'object', data: {...common, data: RECORDS_ITS_ORIGIN}},
		{abi: [], bytecode: RECORDS_ITS_ORIGIN, argsData: '0x', metadata: '{}'},
	);
	for (const value of ['0x1', '0x2'] as const) {
		await env.broadcastExecution({type: 'object', data: {...common, to: NOBODY, value}});
	}
	const transactions = await Promise.all(
		provider.transactionHashes.map(async (hash) => {
			const transaction = await provider.request({method: 'eth_getTransactionByHash', params: [hash]});
			const receipt = await provider.request({method: 'eth_getTransactionReceipt', params: [hash]});
			return {
				from: receipt!.from,
				nonce: transaction!.nonce,
				gas: transaction!.gas,
				gasUsed: receipt!.gasUsed,
				status: receipt!.status,
				contractAddress: receipt!.contractAddress,
			};
		}),
	);
	const code = await provider.request({method: 'eth_getCode', params: [address, 'latest']});
	return {address, origin: `0x${code.slice(-40)}`, transactions};
}

describe.skipIf(!anvilInstalled)('a rehearsal on a real anvil fork', () => {
	let live: Anvil;
	let fork: Anvil;

	beforeEach(async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		live = await startAnvil('--chain-id', String(SEPOLIA));
		// an account with a past, as a real deployer has
		await live.provider.request({
			method: 'eth_sendTransaction',
			params: [{from: LOCAL_0, to: NOBODY, value: '0x1'} as never],
		});
		fork = await startAnvil('--fork-url', live.url, '--mnemonic', FORK_MNEMONIC);
	}, 30_000);

	afterEach(() => {
		vi.restoreAllMocks();
		fork?.stop();
		live?.stop();
	});

	/** The live node's answer to every transaction the fork node can give, sent as it is. */
	async function broadcastOnLive(env: Environment) {
		return Promise.all(
			env.network.provider.transactionHashes.map(async (hash) => {
				const raw = await fork.provider.request({method: 'eth_getRawTransactionByHash', params: [hash]} as never);
				return live.provider.request({method: 'eth_sendRawTransaction', params: [raw]}).then(
					() => 'accepted',
					() => 'refused',
				);
			}),
		);
	}

	it('does what the live run then does, and signs nothing', async () => {
		const node = recording(fork);
		const env = await sepolia(node.provider, {fork: true});
		expect(env.network.chain.id).toBe(SEPOLIA);
		const rehearsed = await deployAndCall(env);

		expect(rehearsed.origin).toBe(LOCAL_0.toLowerCase());
		expect(rehearsed.transactions.map(({nonce}) => nonce)).toEqual(['0x1', '0x2', '0x3']);
		expect(env.capturedTransactions).toMatchObject(Array(3).fill({type: 'intent', signability: 'local'}));
		expect(node.requests.map(({method}) => method)).not.toContain('eth_sendRawTransaction');
		// nothing the node was given or can give is worth anything on the live network
		expect(await broadcastOnLive(env)).toEqual(['refused', 'refused', 'refused']);

		// the same nonces, gas, addresses and `tx.origin` as when signed
		const signed = recording(live);
		expect(await deployAndCall(await sepolia(signed.provider, {fork: false}))).toEqual(rehearsed);
		expect(signed.requests.map(({method}) => method)).not.toContain('eth_sendTransaction');
	}, 30_000);

	/**
	 * What a script may pass to `env.broadcastExecution`, beyond what `deploy`, `execute` and `tx` build. The
	 * local signer refuses some of it and leaves fields out, and so must the rehearsal.
	 */
	const chainId = `0x${SEPOLIA.toString(16)}`;
	it.each<[string, Record<string, unknown>]>([
		['of a type rocketh cannot sign', {type: '0x4', chainId}],
		['of a blob type', {type: '0x3', chainId}],
		['of type 0x2 without its chain id', {type: '0x2'}],
		['of type 0x1 without its chain id', {type: '0x1'}],
		['of type 0x2 with a `gasPrice`', {type: '0x2', chainId, gasPrice: '0x77359400'}],
		['of type 0x0 with a `maxFeePerGas`', {type: '0x0', chainId, maxFeePerGas: '0x77359400'}],
		['of type 0x1 without an access list', {type: '0x1', chainId}],
		['of type 0x0 without its chain id', {type: '0x0'}],
		['of no type', {chainId}],
		['with `data`', {type: '0x2', chainId, data: '0x1234'}],
		['to an address with a wrong checksum', {type: '0x2', chainId, to: BAD_CHECKSUM}],
		['of type 0x0 to an address with a wrong checksum', {type: '0x0', chainId, to: BAD_CHECKSUM}],
		['to an address in lower case', {type: '0x2', chainId, to: LOCAL_0.toLowerCase()}],
		['with a tip above the fee cap', {type: '0x2', chainId, maxFeePerGas: '0x1', maxPriorityFeePerGas: '0x2'}],
		['with `input` instead of `data`', {type: '0x2', chainId, input: '0x1234'}],
	])(
		'sends a transaction %s as the live run does, or refuses it as well',
		async (_what, fields) => {
			async function outcome(fork: boolean, {provider}: Anvil) {
				const env = await sepolia(provider, {fork});
				const data = {from: LOCAL_0, to: NOBODY, value: '0x1', ...fields} as never;
				try {
					const {transactionHash} = await env.broadcastExecution({type: 'object', data});
					// Not the chain id: a node gives its own to every transaction it sends.
					const {type, nonce, gas, input, value} = (await provider.request({
						method: 'eth_getTransactionByHash',
						params: [transactionHash],
					})) as unknown as Record<string, unknown>;
					return {type, nonce, gas, input, value};
				} catch (error) {
					return {refused: (error as Error).message};
				}
			}
			const rehearsed = await outcome(true, fork);
			expect(rehearsed).toEqual(await outcome(false, live));
			expect(await fork.provider.request({method: 'eth_accounts'})).not.toContain(LOCAL_0.toLowerCase());
		},
		30_000,
	);

	it('leaves no impersonation behind, also for a transaction mined later', async () => {
		/** Example: `anvil --no-mining`, with `autoMine: true`. */
		await fork.provider.request({method: 'evm_setAutomine', params: [false]} as never);
		const env = await sepolia(fork.provider, {fork: true, autoMine: true});
		await deployAndCall(env);

		expect(await fork.provider.request({method: 'eth_accounts'})).not.toContain(LOCAL_0.toLowerCase());
		await expect(
			fork.provider.request({
				method: 'eth_sendTransaction',
				params: [{from: LOCAL_0, to: NOBODY, value: '0x1'} as never],
			}),
		).rejects.toMatchObject({message: expect.stringContaining('No Signer available')});
	}, 30_000);

	it("signs with {onRealChainId: 'allow'}, and what it signs is accepted by the live network", async () => {
		const env = await sepolia(fork.provider, {
			fork: true,
			whenForked: {signTransactions: {onRealChainId: 'allow'}},
		});
		await deployAndCall(env);
		expect(await broadcastOnLive(env)).toContain('accepted');
	}, 30_000);

	it("refuses to run with {onRealChainId: 'refuse'}, until the fork has a dev chain id", async () => {
		const whenForked = {signTransactions: {onRealChainId: 'refuse'}} as const;
		await expect(sepolia(fork.provider, {fork: true, whenForked})).rejects.toMatchObject({
			name: 'ForkSigningRefusedError',
		});

		fork.stop();
		fork = await startAnvil('--fork-url', live.url, '--mnemonic', FORK_MNEMONIC, '--chain-id', '31337');
		const node = recording(fork);
		const env = await sepolia(node.provider, {fork: true, whenForked});
		await deployAndCall(env);
		expect(node.requests.map(({method}) => method)).toContain('eth_sendRawTransaction');
		expect(await broadcastOnLive(env)).toEqual(['refused', 'refused', 'refused']);
	}, 30_000);
});
