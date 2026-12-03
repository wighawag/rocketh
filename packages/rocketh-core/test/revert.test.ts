import {describe, it, expect} from 'vitest';
import {encodeErrorResult, type Abi} from 'viem';
import {decodeRevertData, extractRevertData} from '../src/index.js';

const GREETINGS_ABI = [
	{type: 'error', name: 'InvalidMessage', inputs: [{name: 'message', type: 'string'}]},
	{
		type: 'error',
		name: 'NotEnough',
		inputs: [
			{name: 'have', type: 'uint256'},
			{name: 'owner', type: 'address'},
			{name: 'flags', type: 'bool[]'},
		],
	},
] as const satisfies Abi;

const ERROR_STRING_ABI = [{type: 'error', name: 'Error', inputs: [{name: 'message', type: 'string'}]}] as const;
const PANIC_ABI = [{type: 'error', name: 'Panic', inputs: [{name: 'code', type: 'uint256'}]}] as const;

describe('decodeRevertData', () => {
	it('names a custom error from the given ABI, with its arguments', () => {
		const data = encodeErrorResult({abi: GREETINGS_ABI, errorName: 'InvalidMessage', args: ['']});
		expect(decodeRevertData(data, GREETINGS_ABI)).toBe('InvalidMessage("")');
	});

	it('formats numbers, addresses and arrays readably', () => {
		const data = encodeErrorResult({
			abi: GREETINGS_ABI,
			errorName: 'NotEnough',
			args: [12n, '0x1111111111111111111111111111111111111111', [true, false]],
		});
		expect(decodeRevertData(data, GREETINGS_ABI)).toBe(
			'NotEnough(12, 0x1111111111111111111111111111111111111111, [true,false])',
		);
	});

	it('decodes Error(string), from require(false, "msg"), without any ABI', () => {
		const data = encodeErrorResult({abi: ERROR_STRING_ABI, errorName: 'Error', args: ['msg']});
		expect(decodeRevertData(data)).toBe('Error("msg")');
	});

	it('decodes Panic(uint256) with its code and meaning, without any ABI', () => {
		const data = encodeErrorResult({abi: PANIC_ABI, errorName: 'Panic', args: [0x11n]});
		expect(decodeRevertData(data)).toBe('Panic(0x11): arithmetic underflow or overflow');
	});

	it('keeps an unknown Panic code readable', () => {
		const data = encodeErrorResult({abi: PANIC_ABI, errorName: 'Panic', args: [0x99n]});
		expect(decodeRevertData(data)).toBe('Panic(0x99)');
	});

	it('names the error whose selector matches when its data cannot be decoded, with the raw data', () => {
		const selector = encodeErrorResult({abi: GREETINGS_ABI, errorName: 'InvalidMessage', args: ['x']}).slice(0, 10);
		const truncated = `${selector}00` as `0x${string}`;
		const decoded = decodeRevertData(truncated, GREETINGS_ABI);
		expect(decoded).not.toContain('does not declare');
		expect(decoded).toContain('InvalidMessage(string)');
		expect(decoded).toContain('could not be decoded');
		expect(decoded).toContain(truncated);
	});

	it('names Error(string) when a malformed reason carries its selector, without any ABI', () => {
		const decoded = decodeRevertData('0x08c379a0ff');
		expect(decoded).toContain('Error(string)');
		expect(decoded).toContain('could not be decoded');
		expect(decoded).toContain('0x08c379a0ff');
	});

	it('reports a selector no ABI knows, with the raw data, instead of throwing', () => {
		const data = encodeErrorResult({abi: GREETINGS_ABI, errorName: 'InvalidMessage', args: ['x']});
		const decoded = decodeRevertData(data);
		expect(decoded).toContain('an error the ABI does not declare');
		expect(decoded).toContain(data.slice(0, 10));
		expect(decoded).toContain(data);
	});

	it('reports empty revert data as such', () => {
		expect(decodeRevertData('0x')).toBe('no revert data (a bare revert(), or a failure that carries no reason)');
	});
});

describe('extractRevertData', () => {
	it('reads a JSON-RPC error object whose data is the revert data (anvil, geth)', () => {
		expect(extractRevertData({code: 3, message: 'execution reverted', data: '0x08c379a0'})).toBe('0x08c379a0');
	});

	it('reads revert data nested under data.data, error or cause', () => {
		expect(extractRevertData({data: {message: 'reverted', data: '0xabcdef01'}})).toBe('0xabcdef01');
		expect(extractRevertData({error: {data: '0xabcdef02'}})).toBe('0xabcdef02');
		expect(extractRevertData(Object.assign(new Error('wrapped'), {cause: {data: '0xabcdef03'}}))).toBe('0xabcdef03');
	});

	it('returns undefined when the error carries no revert data', () => {
		expect(extractRevertData(new Error('header not found'))).toBeUndefined();
		expect(extractRevertData({code: -32000, message: 'missing trie node', data: 'not hex'})).toBeUndefined();
		expect(extractRevertData(undefined)).toBeUndefined();
	});
});
