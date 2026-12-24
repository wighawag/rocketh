import {afterEach, beforeEach, describe, expect, it, vi, type MockInstance} from 'vitest';
import {createMockArtifact, createTestEnvironment} from '@rocketh/test-utils';
import type {ChainUserConfig, DeploymentEnvironmentConfig, UserConfig} from '@rocketh/core/types';
import {parseTransaction, recoverTransactionAddress, verifyMessage} from 'viem';
import {privateKeyToAccount} from 'viem/accounts';
import {deploy} from '../src/index.js';

/**
 * WHAT ROCKETH SIGNS ON A FORK: nothing, unless `whenForked.signTransactions` says so (ADR 0030).
 *
 * A fork node such as anvil reports the chain id of the network it forks, so a transaction signed for
 * the fork is valid on the live network too, for whoever runs that node. So a rehearsal sends as the real
 * accounts without signing: the node impersonates them. The addresses still come from the secrets.
 *
 * `packages/rocketh/test/fork-signing.anvil.test.ts` checks the same on a real anvil.
 */
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const LOCAL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const LOCAL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const LOCAL_2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const KEY_1 = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const KEY_2 = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';
const NODE_0 = '0x23618e81e3f5cdf7f54c3d65f7fbc0abf5b21e8f';
const SAFE = '0x1111111111111111111111111111111111111111';

const SEPOLIA = 11155111;

type Options = NonNullable<Parameters<typeof createTestEnvironment>[0]>;
type Responses = Record<string, (params?: unknown[]) => unknown>;
type SignTransactions = NonNullable<DeploymentEnvironmentConfig['whenForked']>['signTransactions'];

/** `rocketh -e sepolia --is-fork`, against an anvil fork unless told otherwise. */
function onAFork(
	{
		whenForked,
		nodeChainId = SEPOLIA,
		localAccounts = {mnemonic: TEST_MNEMONIC},
		chains,
		...options
	}: Options & {
		whenForked?: DeploymentEnvironmentConfig['whenForked'];
		nodeChainId?: number;
		localAccounts?: ChainUserConfig['localAccounts'];
		chains?: UserConfig['chains'];
	} = {},
	fork = true,
) {
	return createTestEnvironment({
		accounts: {deployer: 0},
		chainId: nodeChainId,
		environmentName: 'sepolia',
		...options,
		config: {
			environments: {sepolia: {chain: SEPOLIA, overrides: {localAccounts}, whenForked}},
			chains,
			...options.config,
		},
		executionParams: {...(fork && {environment: {fork: 'sepolia'}}), ...options.executionParams},
	});
}

/** A node that sends for the accounts it is impersonating and for no other, as anvil does. */
function impersonatingNode({sendTakes = 0, stopTakes = 1}: {sendTakes?: number; stopTakes?: number} = {}) {
	const impersonated = new Set<string>();
	let sent = 0;
	const after = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
	const responses: Responses = {
		hardhat_impersonateAccount: async (params) => {
			await after(1);
			impersonated.add(String(params?.[0]).toLowerCase());
			return null;
		},
		hardhat_stopImpersonatingAccount: async (params) => {
			await after(stopTakes);
			impersonated.delete(String(params?.[0]).toLowerCase());
			return null;
		},
		eth_sendTransaction: async (params) => {
			const from = (params?.[0] as {from: string}).from.toLowerCase();
			const nth = ++sent;
			// the first sends take the longest, so that concurrent ones end in another order
			await after(sendTakes / nth);
			if (!impersonated.has(from)) throw {code: -32602, message: 'No Signer available'};
			return `0x${nth.toString(16).padStart(64, '0')}`;
		},
	};
	return {impersonated, responses};
}

const deployRegistry = (env: Awaited<ReturnType<typeof onAFork>>['env']) =>
	deploy(env)('Registry', {account: 'deployer', artifact: createMockArtifact('Registry'), args: [1n]});

const transfer = (from: string, nonce?: number) => ({
	type: 'object' as const,
	data: {
		type: '0x2' as const,
		chainId: `0x${SEPOLIA.toString(16)}` as const,
		from: from as `0x${string}`,
		to: SAFE as `0x${string}`,
		value: '0x1' as const,
		...(nonce !== undefined && {nonce: `0x${nonce.toString(16)}` as const}),
	},
});

const methodsOf = ({getRequests}: {getRequests(): {method: string}[]}) => getRequests().map(({method}) => method);
const paramsOf = ({getRequests}: {getRequests(): {method: string; params?: unknown[]}[]}, wanted: string) =>
	getRequests()
		.filter(({method}) => method === wanted)
		.map(({params}) => params?.[0]);

async function refusal(run: Promise<unknown>): Promise<Error> {
	const error = await run.then(
		() => undefined,
		(err) => err,
	);
	expect(error).toBeInstanceOf(Error);
	return error;
}

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
	warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe('a rehearsal, by default', () => {
	/** A signer protocol of the user's own: a hardware wallet, here with a key behind it. */
	const signTransaction = vi.fn();
	const ledger = async () => ({
		type: 'signerOnly' as const,
		signer: {
			request: async ({method}: {method: string}) => {
				if (method === 'eth_accounts') return [LOCAL_2];
				return signTransaction();
			},
		} as never,
	});

	it.each([
		['one of the `localAccounts`', 0, LOCAL_0],
		['a private key', KEY_1, LOCAL_1],
		['a `privateKey:` string', `privateKey:${KEY_1}`, LOCAL_1],
		["a signer protocol of the user's", 'ledger:0', LOCAL_2],
	])('sends as %s without signing', async (_what, deployer, address) => {
		/** Example: `anvil --fork-url $SEPOLIA`, then `rocketh -e sepolia --is-fork`. */
		const node = impersonatingNode();
		const {env, provider} = await onAFork({
			accounts: {deployer} as Options['accounts'],
			config: {signerProtocols: {ledger}},
			providerConfig: {responses: node.responses},
		});
		const lower = address.toLowerCase() as `0x${string}`;

		await deployRegistry(env);

		expect(paramsOf(provider, 'eth_sendTransaction')).toMatchObject([{from: lower}]);
		expect(methodsOf(provider)).not.toContain('eth_sendRawTransaction');
		expect(signTransaction).not.toHaveBeenCalled();

		// Everywhere else the account is what it is on the live network.
		expect(env.namedAccounts.deployer).toBe(address);
		expect(env.namedSigners.deployer.type).toBe('signerOnly');
		expect(env.addressSignability[lower]).toBe('local');
		expect(env.capturedTransactions).toMatchObject([{type: 'intent', from: lower, signability: 'local'}]);
		expect(env.network.provider.transactionHashes).toHaveLength(1);

		// And nobody can send as it afterwards.
		expect(node.impersonated.size).toBe(0);
	});

	it('sends the transaction the live run would sign: same nonce, gas and fees', async () => {
		/** The rehearsal then prices and orders its transactions as the real run does. */
		const providerConfig = {
			responses: {eth_getTransactionCount: () => '0x2a', eth_estimateGas: () => '0x12345'},
		};
		const rehearsal = await onAFork({providerConfig});
		const live = await onAFork({providerConfig}, false);
		await deployRegistry(rehearsal.env);
		await deployRegistry(live.env);

		const [raw] = paramsOf(live.provider, 'eth_sendRawTransaction') as [`0x02${string}`];
		const signed = parseTransaction(raw);
		expect(paramsOf(rehearsal.provider, 'eth_sendTransaction')).toEqual([
			{
				type: '0x2',
				from: LOCAL_0.toLowerCase(),
				chainId: `0x${signed.chainId.toString(16)}`,
				nonce: `0x${signed.nonce?.toString(16)}`,
				gas: `0x${signed.gas?.toString(16)}`,
				maxFeePerGas: `0x${signed.maxFeePerGas?.toString(16)}`,
				maxPriorityFeePerGas: `0x${signed.maxPriorityFeePerGas?.toString(16)}`,
				data: signed.data,
			},
		]);
		expect(signed.nonce).toBe(0x2a);
		expect(signed.gas).toBe(0x12345n);
	});

	it('leaves the real signer to a script, which can still sign a message', async () => {
		/** Example: a permit. Such a signature is a real one, that a live network of the same chain id accepts. */
		const {env, provider} = await onAFork();
		const {signer} = env.namedSigners.deployer;

		const signature = await (signer as {request(args: unknown): Promise<`0x${string}`>}).request({
			method: 'personal_sign',
			params: ['0x68656c6c6f', LOCAL_0],
		});

		expect(await verifyMessage({address: LOCAL_0, message: 'hello', signature})).toBe(true);
		expect(methodsOf(provider)).not.toContain('hardhat_impersonateAccount');
	});

	it('never lends the gas of an account it holds the key of', async () => {
		/** `fundImpersonatedAccounts` is for a Safe: the deployer pays, as it will for real. */
		const {env, provider} = await onAFork({whenForked: {fundImpersonatedAccounts: true}});
		await deployRegistry(env);
		expect(methodsOf(provider)).not.toContain('hardhat_setBalance');
	});

	it('stops when the node refuses to impersonate, and never signs instead', async () => {
		const {env, provider} = await onAFork({impersonation: 'fail'});

		const error = await refusal(deployRegistry(env));

		expect(error.message).toContain(`Could not send a transaction from ${LOCAL_0.toLowerCase()}`);
		expect(error.message).toContain('hardhat_impersonateAccount rejected in test harness');
		expect(error.message).toContain('environments.sepolia.whenForked.signTransactions');
		expect(methodsOf(provider)).not.toContain('eth_sendTransaction');
		expect(methodsOf(provider)).not.toContain('eth_sendRawTransaction');
		expect(env.capturedTransactions).toEqual([]);
	});

	it.each([
		['a type it cannot sign', {type: '0x4'}, 'cannot sign transaction type 0x4'],
		['no chain id, which that type needs', {type: '0x2', chainId: undefined}, 'needs its chainId to be signed'],
		['a mistyped address, whose checksum is wrong', {to: LOCAL_0.replace('0xf', '0xF')}, 'is invalid'],
	])('refuses a transaction with %s, as the live run does', async (_what, fields, problem) => {
		/** Example: an extension that calls `env.broadcastExecution` itself. */
		const transaction = {type: 'object' as const, data: {...transfer(LOCAL_0).data, ...fields} as never};
		for (const fork of [true, false]) {
			const {env, provider} = await onAFork({}, fork);
			const error = await refusal(env.broadcastExecution(transaction));
			expect(error.message).toContain(problem);
			expect(methodsOf(provider)).not.toContain('hardhat_impersonateAccount');
			expect(methodsOf(provider)).not.toContain('eth_sendTransaction');
		}
	});

	it('sends only the fields it would sign, and leaves those of another signer to that signer', async () => {
		/** The live run signs a transaction of type 0x2 without the `gasPrice` a node would go by. */
		const extra = {gasPrice: '0x1', input: '0x1234'};
		const transaction = {type: 'object' as const, data: {...transfer(LOCAL_0).data, ...extra} as never};
		const own = await onAFork();
		await own.env.broadcastExecution(transaction);
		const [sent] = paramsOf(own.provider, 'eth_sendTransaction');
		expect(sent).toMatchObject({type: '0x2', value: '0x1', nonce: '0x0', gas: '0x5208'});
		expect(sent).not.toHaveProperty('gasPrice');
		expect(sent).not.toHaveProperty('input');

		// A protocol of the user's own may sign what rocketh cannot.
		const theirs = await onAFork({accounts: {deployer: 'ledger:0'}, config: {signerProtocols: {ledger}}});
		const setCode = {...transfer(LOCAL_2).data, type: '0x4', authorizationList: []};
		await theirs.env.broadcastExecution({type: 'object', data: setCode as never});
		expect(paramsOf(theirs.provider, 'eth_sendTransaction')).toMatchObject([setCode]);
	});

	it('refuses to send through a provider that would sign the transaction itself', async () => {
		/**
		 * Example: a Hardhat network of type `http` with `accounts`, which hardhat-deploy says so of. Its
		 * accounts are Hardhat's own to sign for, when rocketh does not hold their key.
		 */
		const providerSigns = 'this provider signs. Tell it not to';
		const {env, provider} = await onAFork({
			accounts: {deployer: 0, other: NODE_0},
			nodeAccounts: [NODE_0],
			executionParams: {providerSigns, autoImpersonate: false},
		});

		const error = await refusal(deployRegistry(env));
		expect(error.message).toContain(
			`rocketh does not sign on a fork, and ${providerSigns}. Nothing was signed or sent.`,
		);
		expect(methodsOf(provider)).not.toContain('hardhat_impersonateAccount');
		expect(methodsOf(provider)).not.toContain('eth_sendTransaction');

		await env.broadcastExecution(transfer(NODE_0));
		expect(paramsOf(provider, 'eth_sendTransaction')).toMatchObject([{from: NODE_0}]);

		// It has no say where rocketh signs.
		const allow = {signTransactions: {onRealChainId: 'allow'}} as const;
		for (const signing of [
			await onAFork({whenForked: allow, executionParams: {providerSigns}}),
			await onAFork({executionParams: {providerSigns}}, false),
		]) {
			await deployRegistry(signing.env);
			expect(paramsOf(signing.provider, 'eth_sendRawTransaction')).toHaveLength(1);
		}
	});

	it('does not depend on `autoImpersonate`, which is about accounts it holds no key for', async () => {
		/** Example: rehearsing the deferral of a Safe step. The deployer still sends, the Safe still does not. */
		const {env, provider} = await onAFork({
			accounts: {deployer: 0, safe: SAFE},
			executionParams: {autoImpersonate: false, onUnknownSigner: 'throw'},
		});

		await deployRegistry(env);
		await expect(env.broadcastExecution(transfer(SAFE))).rejects.toMatchObject({name: 'UnknownSignerError'});

		expect(paramsOf(provider, 'eth_sendTransaction')).toHaveLength(1);
		expect(new Set(paramsOf(provider, 'hardhat_impersonateAccount'))).toEqual(new Set([LOCAL_0.toLowerCase()]));
	});

	it('sends several transactions of one account at the same time', async () => {
		/** The impersonation ends with the last of them, and the next send starts it again. */
		const node = impersonatingNode({sendTakes: 30});
		const {env} = await onAFork({providerConfig: {responses: node.responses}});

		await Promise.all([0, 1, 2].map((nonce) => env.broadcastExecution(transfer(LOCAL_0, nonce))));
		expect(node.impersonated.size).toBe(0);
		await Promise.all([
			env.broadcastExecution(transfer(LOCAL_0, 3)),
			env.broadcastExecution(transfer(LOCAL_0, 4)).then(() => env.broadcastExecution(transfer(LOCAL_0, 5))),
		]);

		expect(env.capturedTransactions).toHaveLength(6);
		expect(node.impersonated.size).toBe(0);
	});

	it('sends one while the impersonation of the one before is ending', async () => {
		const node = impersonatingNode({sendTakes: 60, stopTakes: 20});
		const {env, provider} = await onAFork({providerConfig: {responses: node.responses}});

		const first = env.broadcastExecution(transfer(LOCAL_0, 0));
		await vi.waitFor(() => expect(methodsOf(provider)).toContain('hardhat_stopImpersonatingAccount'), {interval: 1});
		await env.broadcastExecution(transfer(LOCAL_0, 1));
		await first;

		expect(node.impersonated.size).toBe(0);
	});

	it('names the error of a transaction the node refuses because it reverts', async () => {
		const node = impersonatingNode();
		// `Error("nope")`, what `require(false, "nope")` reverts with
		const data = `0x08c379a0${'20'.padStart(64, '0')}${'4'.padStart(64, '0')}${'6e6f7065'.padEnd(64, '0')}`;
		const {env} = await onAFork({
			providerConfig: {
				responses: {
					...node.responses,
					eth_sendTransaction: () => {
						throw {code: 3, message: 'execution reverted', data};
					},
				},
			},
		});
		const error = await refusal(env.broadcastExecution(transfer(LOCAL_0)));
		expect(error.message).toBe(`The transaction to ${SAFE} reverted with Error("nope")`);
		expect(node.impersonated.size).toBe(0);
	});

	it('stops impersonating after a transaction the node refuses, and shows its error', async () => {
		const node = impersonatingNode();
		const refused = {code: -32003, message: 'insufficient funds'};
		const {env} = await onAFork({
			providerConfig: {
				responses: {
					...node.responses,
					eth_sendTransaction: () => {
						throw refused;
					},
				},
			},
		});
		await expect(env.broadcastExecution(transfer(LOCAL_0))).rejects.toBe(refused);
		expect(node.impersonated.size).toBe(0);
	});

	it('goes on when the node has no way to stop impersonating', async () => {
		const {env} = await onAFork({
			providerConfig: {
				responses: {
					hardhat_stopImpersonatingAccount: () => {
						throw {code: -32601, message: 'Method not found'};
					},
				},
			},
		});
		await expect(deployRegistry(env)).resolves.toMatchObject({newlyDeployed: true});
	});

	it('still relays the pre-signed transaction of a deterministic deployment factory', async () => {
		/** Nobody's key: the factory's deployer is an address made for that one signature. */
		const {env, provider} = await onAFork({
			// the factory's deployer has nothing, so the user's account funds it first
			providerConfig: {responses: {eth_getBalance: () => '0x0'}},
		});
		await deploy(env)(
			'Registry',
			{account: 'deployer', artifact: createMockArtifact('Registry'), args: [1n]},
			{deterministic: true},
		);

		const raw = paramsOf(provider, 'eth_sendRawTransaction') as `0x${string}`[];
		expect(raw).toHaveLength(1);
		expect(await recoverTransactionAddress({serializedTransaction: raw[0] as never})).not.toBe(LOCAL_0);
		// the funding and the deployment
		expect(paramsOf(provider, 'eth_sendTransaction')).toMatchObject([
			{from: LOCAL_0.toLowerCase()},
			{from: LOCAL_0.toLowerCase()},
		]);
	});

	it("leaves the node's own accounts to the node with `localAccounts: null`", async () => {
		const {env, provider} = await onAFork({whenForked: {localAccounts: null}, nodeAccounts: [NODE_0]});
		await deployRegistry(env);
		expect(paramsOf(provider, 'eth_sendTransaction')).toMatchObject([{from: NODE_0}]);
		expect(methodsOf(provider)).not.toContain('hardhat_impersonateAccount');
		expect(env.addressSignability[NODE_0]).toBe('node');
	});
});

describe('a script that sends through the provider from an account rocketh holds the key of', () => {
	/**
	 * It fails on the live network, whose node holds no key, so the rehearsal must not pass because the fork
	 * node can send as anyone. `@rocketh/viem`'s own test covers `getWritableContract`.
	 */
	const send = (env: Awaited<ReturnType<typeof onAFork>>['env'], from: string) =>
		env.network.provider.request({method: 'eth_sendTransaction', params: [transfer(from).data]});

	it('is refused, saying that it would fail there', async () => {
		const {env, provider} = await onAFork();
		for (const from of [LOCAL_0, LOCAL_0.toLowerCase()]) {
			const error = await refusal(send(env, from));
			expect(error.message).toContain('it would fail on the live network');
			expect(error.message).toContain(LOCAL_0.toLowerCase());
			expect(error.message).toContain("'sepolia'");
		}
		expect(methodsOf(provider)).not.toContain('eth_sendTransaction');
	});

	it('is refused while rocketh is impersonating the account for a transaction of its own', async () => {
		const node = impersonatingNode({sendTakes: 30});
		const {env} = await onAFork({providerConfig: {responses: node.responses}});
		const own = env.broadcastExecution(transfer(LOCAL_0));
		await vi.waitFor(() => expect(node.impersonated.size).toBe(1), {interval: 1});
		await refusal(send(env, LOCAL_0));
		await own;
	});

	it('is refused even when the fork node lists the account as its own', async () => {
		/** anvil's dev accounts, or an impersonation another client left: neither is on the live network. */
		const {env} = await onAFork({nodeAccounts: [LOCAL_0]});
		expect((await refusal(send(env, LOCAL_0))).message).toContain('it would fail on the live network');
	});

	it('goes through from any other account, and off a fork', async () => {
		const {env} = await onAFork({accounts: {deployer: 0, safe: SAFE}, nodeAccounts: [NODE_0]});
		await expect(send(env, SAFE)).resolves.toMatch(/^0x/);
		await expect(send(env, NODE_0)).resolves.toMatch(/^0x/);

		// the node answers for itself there
		const live = await onAFork({}, false);
		await expect(send(live.env, LOCAL_0)).resolves.toMatch(/^0x/);
	});
});

describe('`whenForked.signTransactions`', () => {
	const REFUSE = {signTransactions: {onRealChainId: 'refuse'}} as const;
	const ALLOW = {signTransactions: {onRealChainId: 'allow'}} as const;
	const notices = () => warn.mock.calls.flat().filter((text) => /can be broadcast/.test(String(text)));

	it.each([31337, 1337, 313370000000001])('signs on a fork started with the dev chain id %i', async (nodeChainId) => {
		/** Example: `anvil --fork-url $SEPOLIA --chain-id 31337`. */
		for (const whenForked of [REFUSE, ALLOW]) {
			// a dev id nobody described in `chains`
			const {env, provider} = await onAFork({nodeChainId, describedChainId: 31337, whenForked});
			await deployRegistry(env);

			const [raw] = paramsOf(provider, 'eth_sendRawTransaction') as [`0x02${string}`];
			expect(await recoverTransactionAddress({serializedTransaction: raw})).toBe(LOCAL_0);
			expect(parseTransaction(raw).chainId).toBe(nodeChainId);
			expect(methodsOf(provider)).not.toContain('hardhat_impersonateAccount');
		}
		expect(notices()).toEqual([]);
	});

	it('refuses the run on a real chain id, before reading any secret', async () => {
		const resolveConfigurationVariable = vi.fn(async () => TEST_MNEMONIC);
		const ledger = vi.fn();
		const requests: string[] = [];
		const error = await refusal(
			onAFork({
				accounts: {deployer: 0, admin: 'ledger:0'},
				localAccounts: {mnemonic: {_type: 'ConfigurationVariable', name: 'DEPLOYER_MNEMONIC'} as never},
				whenForked: REFUSE,
				config: {signerProtocols: {ledger}},
				providerConfig: {responses: {eth_accounts: () => requests.push('eth_accounts')}},
				executionParams: {resolveConfigurationVariable},
			}),
		);

		expect(error.name).toBe('ForkSigningRefusedError');
		expect(error.message).toContain(`chain id ${SEPOLIA}`);
		// both ways out
		expect(error.message).toContain('--chain-id 31337');
		expect(error.message).toContain("environments.sepolia.whenForked.signTransactions to {onRealChainId: 'allow'}");
		expect(resolveConfigurationVariable).not.toHaveBeenCalled();
		expect(ledger).not.toHaveBeenCalled();
		expect(requests).toEqual([]);
	});

	it('takes an id of the dev range that `chains` describes for a real one', async () => {
		/** The rule every dev chain follows (ADR 0020): such an entry can only be the user's own network. */
		const nodeChainId = 313370000000001;
		const error = await refusal(onAFork({nodeChainId, whenForked: REFUSE, chains: {[nodeChainId]: {}}}));
		expect(error.message).toContain(`chain id ${nodeChainId}`);
	});

	it("signs on a real chain id with 'allow', and says what that means once", async () => {
		const {env, provider} = await onAFork({whenForked: ALLOW});
		await deployRegistry(env);
		await env.broadcastExecution(transfer(LOCAL_0));

		const raw = paramsOf(provider, 'eth_sendRawTransaction') as `0x02${string}`[];
		expect(raw).toHaveLength(2);
		expect(parseTransaction(raw[0]).chainId).toBe(SEPOLIA);
		expect(notices()).toHaveLength(1);
		expect(notices()[0]).toContain(`chain id ${SEPOLIA}`);
		expect(notices()[0]).toContain('whoever runs');
	});

	it("says nothing with 'allow' when rocketh signs for no account", async () => {
		await onAFork({whenForked: {...ALLOW, localAccounts: null}, nodeAccounts: [NODE_0]});
		expect(notices()).toEqual([]);
	});

	it('means nothing off a fork', async () => {
		for (const signTransactions of [false, REFUSE.signTransactions, ALLOW.signTransactions] as const) {
			const {env, provider} = await onAFork({whenForked: {signTransactions}}, false);
			await deployRegistry(env);
			expect(methodsOf(provider)).toContain('eth_sendRawTransaction');
			expect(methodsOf(provider)).not.toContain('hardhat_impersonateAccount');
		}
		expect(notices()).toEqual([]);
	});

	it('is `false` when left out or `undefined`', async () => {
		for (const whenForked of [{signTransactions: false}, {signTransactions: undefined}, {}] as const) {
			const {env, provider} = await onAFork({whenForked});
			await deployRegistry(env);
			expect(methodsOf(provider)).not.toContain('eth_sendRawTransaction');
		}
	});

	it.each<[string, unknown, string]>([
		['true', true, 'it is `true`'],
		['a word', 'refuse', 'it is a string'],
		['null', null, 'it is `null`'],
		['a list', [], 'it is a list'],
		['an object without `onRealChainId`', {}, 'it has no `onRealChainId`'],
		['another value', {onRealChainId: 'ask'}, "`onRealChainId` is neither 'refuse' nor 'allow'"],
		['an explicit `undefined`', {onRealChainId: undefined}, "`onRealChainId` is neither 'refuse' nor 'allow'"],
		['another key', {onRealChainId: 'allow', onDevChainId: 'allow'}, 'it has the unknown key `onDevChainId`'],
	])('refuses %s by name, as the CLI does not check the types of the config', async (_what, value, problem) => {
		const error = await refusal(onAFork({whenForked: {signTransactions: value as SignTransactions}}));
		expect(error.name).toBe('ForkSigningRefusedError');
		expect(error.message).toContain(`environments.sepolia.whenForked.signTransactions cannot be used: ${problem}`);
		expect(error.message).toContain("{onRealChainId: 'refuse'}");
	});
});

/** Compile-time only: `pnpm typecheck` covers the tests, so a directive that is not needed fails it. */
describe('the type of `signTransactions`', () => {
	it('asks for `onRealChainId`, and exists in `whenForked` only', () => {
		const accepted = {
			environments: {
				a: {whenForked: {signTransactions: false}},
				b: {whenForked: {signTransactions: {onRealChainId: 'refuse'}}},
				c: {whenForked: {signTransactions: {onRealChainId: 'allow'}}},
			},
		} as const satisfies UserConfig;

		// @ts-expect-error signing means choosing what to do on a real chain id
		const bare = {environments: {a: {whenForked: {signTransactions: true}}}} as const satisfies UserConfig;
		// @ts-expect-error the same
		const empty = {environments: {a: {whenForked: {signTransactions: {}}}}} as const satisfies UserConfig;
		// @ts-expect-error it means nothing off a fork
		const overrides = {environments: {a: {overrides: {signTransactions: false}}}} as const satisfies UserConfig;
		// @ts-expect-error the same
		const chain = {chains: {1: {signTransactions: false}}} as const satisfies UserConfig;
		expect([accepted, bare, empty, overrides, chain]).toHaveLength(5);
	});
});

it('the keys of this file are the public test ones', () => {
	expect(privateKeyToAccount(KEY_1).address).toBe(LOCAL_1);
	expect(privateKeyToAccount(KEY_2).address).toBe(LOCAL_2);
});
