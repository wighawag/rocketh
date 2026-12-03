/**
 * Tests for @rocketh/verifier - which deployments `run` submits.
 *
 * `deployViaProxy` writes three records: `<name>_Implementation`, `<name>_Proxy` and `<name>`,
 * the last at the PROXY's address with the IMPLEMENTATION's ABI and metadata. Submitting that
 * alias asks an explorer to match the implementation's sources against the proxy's bytecode,
 * which can only fail (and spends a rate-limited call), so it is left out.
 */

import {describe, it, expect} from 'vitest';
import {parseNames, selectDeploymentsToVerify} from '../src/deployments-to-verify.js';
import type {UnknownDeployments} from '@rocketh/core/types';

const PROXY = '0x13B81D3912c9bDbBc0c4E34E52c8142BA92eD8Cd';
const IMPLEMENTATION = '0xc7e5727816279E6D4c3Ef78fEe15D3E9Eb4b82E6';
const OTHER = '0x' + 'b'.repeat(40);

function record(address: string, extra: Record<string, unknown> = {}) {
	return {address, abi: [], metadata: '{}', argsData: '0x', bytecode: '0x', ...extra} as any;
}

function proxiedDeployments(
	aliasExtra: Record<string, unknown> = {implementation: IMPLEMENTATION},
): UnknownDeployments {
	return {
		Other: record(OTHER),
		GreetingsRegistry: record(PROXY.toLowerCase(), aliasExtra),
		GreetingsRegistry_Implementation: record(IMPLEMENTATION),
		GreetingsRegistry_Proxy: record(PROXY.toLowerCase()),
	};
}

describe('selectDeploymentsToVerify', () => {
	it('leaves out the alias record that @rocketh/proxy writes at the proxy address', () => {
		const selection = selectDeploymentsToVerify(proxiedDeployments());
		expect(selection.names).toEqual(['Other', 'GreetingsRegistry_Implementation', 'GreetingsRegistry_Proxy']);
		expect(selection.proxyAliases).toEqual(['GreetingsRegistry']);
	});

	it('recognises an alias written before records carried `implementation`, by its `<name>_Proxy` sibling', () => {
		const deployments = proxiedDeployments({});
		// the alias address checksummed, the proxy's lowercase: compared case-insensitively
		(deployments.GreetingsRegistry as any).address = PROXY;
		const selection = selectDeploymentsToVerify(deployments);
		expect(selection.proxyAliases).toEqual(['GreetingsRegistry']);
	});

	it('keeps a record whose `<name>_Proxy` sibling is at another address', () => {
		const deployments: UnknownDeployments = {
			Token: record(OTHER),
			Token_Proxy: record(PROXY),
		};
		expect(selectDeploymentsToVerify(deployments).names).toEqual(['Token', 'Token_Proxy']);
	});

	it('verifies only the names given, in their order', () => {
		const selection = selectDeploymentsToVerify(proxiedDeployments(), [
			'GreetingsRegistry_Proxy',
			'GreetingsRegistry_Implementation',
		]);
		expect(selection.names).toEqual(['GreetingsRegistry_Proxy', 'GreetingsRegistry_Implementation']);
		expect(selection.proxyAliases).toEqual([]);
	});

	it('leaves out an alias even when it is named', () => {
		const selection = selectDeploymentsToVerify(proxiedDeployments(), ['GreetingsRegistry', 'Other']);
		expect(selection.names).toEqual(['Other']);
		expect(selection.proxyAliases).toEqual(['GreetingsRegistry']);
	});

	it('refuses a name the environment has no deployment for, listing the known ones', () => {
		expect(() => selectDeploymentsToVerify(proxiedDeployments(), ['Other', 'Missing'])).toThrow(
			/no deployment named "Missing".*Other, GreetingsRegistry, GreetingsRegistry_Implementation, GreetingsRegistry_Proxy/,
		);
	});
});

describe('parseNames (the `--names <list>` option)', () => {
	it('is undefined when the option is absent: every deployment is verified', () => {
		expect(parseNames(undefined)).toBeUndefined();
	});

	it('splits on commas and trims each name, dropping empty entries', () => {
		expect(parseNames(' Token , Registry_Proxy,,')).toEqual(['Token', 'Registry_Proxy']);
	});

	it('refuses a list that names nothing, instead of verifying nothing', () => {
		expect(() => parseNames('')).toThrow(/--names .*names no deployment/);
		expect(() => parseNames(',')).toThrow(/--names .*names no deployment/);
		expect(() => parseNames(' , ')).toThrow(/--names .*names no deployment/);
	});
});
