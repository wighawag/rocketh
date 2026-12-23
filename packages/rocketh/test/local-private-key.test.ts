import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, it, expect, vi} from 'vitest';
import {recoverMessageAddress, recoverTransactionAddress, recoverTypedDataAddress} from 'viem';
import type {DeploymentStore, SignerProtocolFunction, UserConfig} from '@rocketh/core/types';
import type {EIP1193ProviderWithoutEvents} from 'eip-1193';
import {createEnvironment} from '../src/environment/index.js';
import {getChainIdForEnvironment, resolveConfig, resolveExecutionParams} from '../src/executor/index.js';
import {localPrivateKey} from '../src/internal/local-signer.js';

/**
 * A named account given as a private key is signed for by core rocketh itself (ADR 0019): nothing
 * has to be registered in `signerProtocols`, in any runtime. These are anvil's well-known test keys.
 */
const KEY_A = '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const ADDRESS_A = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const KEY_B = '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a';
const ADDRESS_B = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

/** Any 16 consecutive hex digits is treated as leaked key material. */
const LONG_HEX = /[0-9a-fA-F]{16}/;

function mockProvider(): EIP1193ProviderWithoutEvents {
	return {
		request: (async (args: {method: string}) => {
			switch (args.method) {
				case 'eth_chainId':
					return '0x7a69'; // 31337
				case 'eth_accounts':
					return [];
				case 'eth_getBlockByNumber':
					return {number: '0x0', hash: '0x' + '0'.repeat(62) + '42'};
				default:
					throw new Error(`mock provider: unsupported method ${args.method}`);
			}
		}) as EIP1193ProviderWithoutEvents['request'],
	} as EIP1193ProviderWithoutEvents;
}

function emptyStore(): DeploymentStore {
	return {
		listFiles: vi.fn(async () => []),
		deleteAll: vi.fn(async () => {}),
		hasFile: vi.fn(async () => false),
		writeFile: vi.fn(async () => {}),
		writeFileWithChainInfo: vi.fn(async () => {}),
		readFile: vi.fn(async () => ''),
		deleteFile: vi.fn(async () => {}),
	} as DeploymentStore;
}

async function environment(userConfig: UserConfig) {
	const config = resolveConfig({defaultPollingInterval: 0.001, ...userConfig});
	const executionParams = {provider: mockProvider(), environment: 'memory', saveDeployments: false};
	const chainId = await getChainIdForEnvironment(config, 'memory', executionParams);
	const {external} = await createEnvironment(
		config,
		resolveExecutionParams(config, executionParams, chainId),
		emptyStore(),
	);
	return external;
}

async function environmentError(userConfig: UserConfig): Promise<Error & {data: any}> {
	try {
		await environment(userConfig);
	} catch (error) {
		return error as Error & {data: any};
	}
	throw new Error('expected environment construction to fail');
}

describe('a private key in a named account, with nothing registered', () => {
	it('resolves a bare key and a `privateKey:` string to accounts rocketh signs for', async () => {
		const env = await environment({accounts: {deployer: KEY_A, admin: `privateKey:${KEY_B}`}});

		expect(env.namedAccounts).toEqual({deployer: ADDRESS_A, admin: ADDRESS_B});
		expect(env.namedSigners.deployer.type).toBe('signerOnly');
		expect(env.namedSigners.admin.type).toBe('signerOnly');
		expect(env.addressSignability[ADDRESS_A.toLowerCase() as `0x${string}`]).toBe('local');
	});

	it('keeps calling a `privateKey` protocol the user registered', async () => {
		const seen: string[] = [];
		const custom: SignerProtocolFunction = async (protocolString) => {
			seen.push(protocolString);
			return localPrivateKey(`privateKey:${KEY_B}`);
		};
		const env = await environment({
			accounts: {deployer: KEY_A, admin: `privateKey:${KEY_A}`},
			signerProtocols: {privateKey: custom},
		});

		expect(seen).toEqual([`privateKey:${KEY_A}`, `privateKey:${KEY_A}`]);
		expect(env.namedAccounts.deployer).toBe(ADDRESS_B);
	});

	it('reports every unusable key in one error, without printing any', async () => {
		const notHex = '0x' + 'z'.repeat(64);
		const outOfRange = '0x' + 'f'.repeat(64);
		const error = await environmentError({
			accounts: {
				unset: `privateKey:${undefined}`,
				unprefixed: `privateKey:${KEY_A.slice(2)}`,
				short: `privateKey:${KEY_A.slice(0, 40)}`,
				notHex,
				outOfRange,
			},
		});

		expect(error.name).toBe('UnresolvableAccountsError');
		expect(error.data.accounts.map((a: any) => [a.name, a.reason])).toEqual([
			['unset', 'empty-signer-value'],
			['unprefixed', 'signer-protocol-failed'],
			['short', 'signer-protocol-failed'],
			['notHex', 'signer-protocol-failed'],
			['outOfRange', 'signer-protocol-failed'],
		]);
		expect(error.message).toMatch(/must start with 0x/);
		const everything = error.message + JSON.stringify(error.data) + String(error.cause);
		expect(everything).not.toMatch(LONG_HEX);
		expect(everything).not.toContain('zzzz');
	});
});

describe('the local signer', () => {
	const from = ADDRESS_A as `0x${string}`;
	const to = ADDRESS_B as `0x${string}`;
	const base = {from, to, data: '0x1234', value: '0x1', nonce: '0x0', gas: '0x5208', chainId: '0x7a69'};

	it.each([
		['legacy', {...base, type: '0x0', gasPrice: '0x1'}],
		['legacy with no type', {...base, gasPrice: '0x1'}],
		['EIP-2930', {...base, type: '0x1', gasPrice: '0x1', accessList: []}],
		['EIP-1559', {...base, type: '0x2', maxFeePerGas: '0x2', maxPriorityFeePerGas: '0x1'}],
		['a deployment (no `to`)', {...base, to: undefined, type: '0x2', maxFeePerGas: '0x2', maxPriorityFeePerGas: '0x1'}],
	])('signs a transaction: %s', async (_name, transaction) => {
		const {signer} = await localPrivateKey(`privateKey:${KEY_A}`);
		const raw = await signer.request({method: 'eth_signTransaction', params: [transaction as never]});
		expect(await recoverTransactionAddress({serializedTransaction: raw as never})).toBe(ADDRESS_A);
	});

	/** Scripts reach it as `env.namedSigners.deployer.signer`, to sign a permit or a message. */
	it('signs messages and typed data', async () => {
		const {signer} = await localPrivateKey(`privateKey:${KEY_A}`);
		const message = '0x68656c6c6f';
		const typedData = {
			domain: {name: 'Test', chainId: 31337},
			types: {EIP712Domain: [], Permit: [{name: 'value', type: 'uint256'}]},
			primaryType: 'Permit',
			message: {value: '1'},
		};
		const request = signer.request as unknown as (args: {method: string; params: unknown[]}) => Promise<`0x${string}`>;

		const personal = await request({method: 'personal_sign', params: [message, from]});
		const ethSign = await request({method: 'eth_sign', params: [from, message]});
		expect(await recoverMessageAddress({message: {raw: message}, signature: personal})).toBe(ADDRESS_A);
		expect(ethSign).toBe(personal);

		const expected = await recoverTypedDataAddress({
			...(typedData as any),
			signature: await request({method: 'eth_signTypedData_v4', params: [from, typedData]}),
		});
		expect(expected).toBe(ADDRESS_A);
		// a wallet client sends it as JSON text, as the method is specified
		const asText = await request({method: 'eth_signTypedData_v4', params: [from, JSON.stringify(typedData)]});
		expect(await recoverTypedDataAddress({...(typedData as any), signature: asText})).toBe(ADDRESS_A);
	});

	it('refuses an address it holds no key for, a transaction type it cannot sign and an unknown method', async () => {
		const {signer} = await localPrivateKey(`privateKey:${KEY_A}`);
		const request = signer.request as unknown as (args: {method: string; params: unknown[]}) => Promise<unknown>;
		await expect(request({method: 'eth_signTransaction', params: [{...base, from: to}]})).rejects.toThrow(
			/holds no key for/,
		);
		await expect(request({method: 'eth_signTransaction', params: [{...base, type: '0x3'}]})).rejects.toThrow(
			/transaction type 0x3/,
		);
		await expect(
			request({method: 'eth_signTransaction', params: [{...base, chainId: undefined, type: '0x2'}]}),
		).rejects.toThrow(/chainId/);
		await expect(request({method: 'eth_blockNumber', params: []})).rejects.toThrow(/eth_blockNumber/);
	});
});

/**
 * The signing code is about 37 KB gzipped, and a web app that never gives rocketh a key must not
 * carry it (ADR 0002, ADR 0019). A bundler puts a module in the entry chunk when a chain of STATIC
 * imports reaches it, so that is what is checked, from rocketh's own entry points.
 */
describe('the cost of local signing in a bundle', () => {
	it('is behind a dynamic import: no static import reaches the signer or viem/accounts', () => {
		const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
		const visited = new Set<string>();
		const packages = new Set<string>();
		const visit = (file: string) => {
			if (visited.has(file)) return;
			visited.add(file);
			const code = readFileSync(file, 'utf8');
			for (const [, typeOnly, specifier] of code.matchAll(
				/^(?:import|export)\s+(type\s)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
			)) {
				if (typeOnly) continue;
				if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier.replace(/\.js$/, '.ts')));
				else packages.add(specifier);
			}
		};
		visit(resolve(src, 'index.ts'));
		visit(resolve(src, 'types.ts'));

		// the walk works: it reached the module that resolves accounts
		expect([...visited]).toContain(resolve(src, 'environment/index.ts'));
		expect([...visited]).not.toContain(resolve(src, 'internal/local-signer.ts'));
		expect([...packages]).not.toContain('viem/accounts');
		// and the one way in names the module, never the viem/accounts barrel, which is not tree-shaken
		const environmentCode = readFileSync(resolve(src, 'environment/index.ts'), 'utf8');
		expect(environmentCode).toContain(`import('../internal/local-signer.js')`);
		expect(environmentCode).not.toContain(`import('viem/accounts')`);
	});
});
