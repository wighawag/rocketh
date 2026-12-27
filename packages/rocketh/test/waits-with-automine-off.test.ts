/**
 * A node with automine off (`evm_setAutomine`) mines nothing until it is told. A run that waits for a
 * receipt there says so, once, and goes on waiting. On a node that mines, or that does not know the
 * question (a live one), it says nothing.
 */

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {UserConfig} from '@rocketh/core/types';
import {privateKey} from '@rocketh/signer';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {createEnvironment} from '../src/environment/index.js';
import {getChainIdForEnvironment, resolveConfig, resolveExecutionParams} from '../src/executor/index.js';
import {memoryStore} from './support/anvil.js';

const ACCOUNT = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
const HASH = `0x${'ab'.repeat(32)}` as const;
const BLOCK = `0x${'42'.padStart(64, '0')}`;

/** An environment on a node that mines the transaction `minedAfter` ms from now. */
async function waitOn(automine: boolean | 'unknown method' | 'no answer', minedAfter: number) {
	const start = Date.now();
	const asked: string[] = [];
	const answers: Record<string, unknown> = {
		eth_chainId: '0x7a69',
		eth_accounts: [ACCOUNT],
		eth_getBlockByNumber: {number: '0x0', hash: BLOCK},
		eth_getTransactionCount: '0x0',
		eth_estimateGas: '0x5208',
		eth_gasPrice: '0x1',
		eth_sendTransaction: HASH,
		eth_getTransactionByHash: {hash: HASH, from: ACCOUNT, to: ACCOUNT, nonce: '0x0', input: '0x', value: '0x0'},
	};
	const provider = {
		async request({method}: {method: string}) {
			asked.push(method);
			if (method === 'eth_getTransactionReceipt') {
				return Date.now() - start < minedAfter
					? null
					: {transactionHash: HASH, blockHash: BLOCK, blockNumber: '0x1', status: '0x1', logs: []};
			}
			if (method === 'hardhat_getAutomine' && automine === 'no answer') return new Promise(() => {});
			if (method === 'hardhat_getAutomine' && automine !== 'unknown method') return automine;
			if (!(method in answers)) throw new Error(`the method ${method} does not exist`);
			return answers[method];
		},
	} as unknown as EIP1193ProviderWithoutEvents;
	const userConfig: UserConfig = {
		accounts: {deployer: ACCOUNT},
		signerProtocols: {privateKey},
		defaultPollingInterval: 1,
	};
	const config = resolveConfig(userConfig);
	const executionParams = {provider, environment: 'memory', saveDeployments: false};
	const chainId = await getChainIdForEnvironment(config, 'memory', executionParams);
	const resolved = resolveExecutionParams(config, executionParams, chainId);
	const {external} = await createEnvironment(config, resolved, memoryStore());
	const receipt = external.broadcastExecution({type: 'object', data: {from: ACCOUNT, to: ACCOUNT}});
	await vi.advanceTimersByTimeAsync(minedAfter + 2000);
	return {receipt: await receipt, questions: asked.filter((m) => m === 'hardhat_getAutomine').length};
}

describe('waiting for a receipt on a node that may not mine', () => {
	const warn = vi.spyOn(console, 'warn');
	/** What this is about: a run warns of other things too. */
	const said = () => warn.mock.calls.map(([text]) => String(text)).filter((text) => text.startsWith('Still waiting'));
	beforeEach(() => {
		vi.useFakeTimers();
		warn.mockReset().mockImplementation(() => {});
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('says that automine is off, once, and gets the receipt when it comes', async () => {
		const {receipt, questions} = await waitOn(false, 60_000);
		expect(receipt.blockHash).toBe(BLOCK);
		expect(questions).toBe(1);
		expect(said()).toHaveLength(1);
		expect(said()[0]).toContain(`transaction ${HASH}`);
		expect(said()[0]).toContain('evm_setAutomine');
	});

	it.each([
		['a node that mines at once', true],
		['a node that does not know the question', 'unknown method'],
		['a node that never answers it', 'no answer'],
	] as const)('says nothing on %s', async (_, automine) => {
		const {questions} = await waitOn(automine, 60_000);
		expect(questions).toBe(1);
		expect(said()).toEqual([]);
	});

	it('asks nothing when the receipt comes soon', async () => {
		const {questions} = await waitOn(false, 5000);
		expect(questions).toBe(0);
		expect(said()).toEqual([]);
	});
});
