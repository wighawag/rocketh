import {encodeErrorResult, encodeEventTopics, encodeAbiParameters, encodeFunctionData, parseAbi} from 'viem';
import {describe, expect, it} from 'vitest';
import {baseRecordName, createContractDecoder} from '../src/index.js';

const REGISTRY = `0x${'Aa'.repeat(20)}` as const;
const TOKEN = `0x${'bb'.repeat(20)}` as const;
const USER = '0x1111111111111111111111111111111111111111';

const registryABI = parseAbi([
	'function setMessage(string message, uint256[] ids)',
	'function reset()',
	'event MessageChanged(address indexed user, string message)',
	'event Tagged(string indexed tag, uint256)',
	'error InvalidMessage(string message)',
]);
const proxyABI = parseAbi([
	'function upgradeTo(address implementation)',
	'event Upgraded(address indexed implementation)',
]);
const tokenABI = parseAbi([
	'event Transfer(address indexed from, address indexed to, uint256 indexed id)',
	'error InsufficientBalance(address owner, uint256 balance)',
]);

const decoder = createContractDecoder([
	{name: 'Registry_Proxy', address: REGISTRY.toLowerCase() as `0x${string}`, abi: proxyABI},
	{name: 'Registry', address: REGISTRY, abi: registryABI},
	{name: 'Token', address: TOKEN, abi: tokenABI},
]);

describe('createContractDecoder', () => {
	it('names a call, whatever the case of the address and whichever record declares it', () => {
		const data = encodeFunctionData({abi: registryABI, functionName: 'setMessage', args: ['hello', [1n, 2n]]});
		expect(decoder.call(REGISTRY, data)).toBe('Registry.setMessage("hello", [1,2])');
		expect(
			decoder.call(
				REGISTRY.toLowerCase() as `0x${string}`,
				encodeFunctionData({abi: registryABI, functionName: 'reset'}),
			),
		).toBe('Registry.reset()');
		const upgrade = encodeFunctionData({abi: proxyABI, functionName: 'upgradeTo', args: [USER]});
		expect(decoder.call(REGISTRY, upgrade)).toBe(`Registry.upgradeTo(${USER})`);
	});

	it('cuts a long argument of a call, and says how long it was', () => {
		const data = encodeFunctionData({abi: registryABI, functionName: 'setMessage', args: ['x'.repeat(5000), []]});
		const text = decoder.call(REGISTRY, data)!;
		expect(text.length).toBeLessThan(300);
		expect(text).toContain('... (5002 characters)');
	});

	it('names an event with its arguments, indexed or not, named or not', () => {
		const topics = encodeEventTopics({abi: registryABI, eventName: 'MessageChanged', args: {user: USER}});
		const data = encodeAbiParameters([{type: 'string'}], ['hi']);
		expect(decoder.event({address: REGISTRY, topics: topics as `0x${string}`[], data})).toBe(
			`Registry emitted MessageChanged(user: ${USER}, message: "hi")`,
		);
		const tagged = encodeEventTopics({abi: registryABI, eventName: 'Tagged', args: ['a']} as never) as `0x${string}`[];
		const text = decoder.event({
			address: REGISTRY,
			topics: tagged,
			data: encodeAbiParameters([{type: 'uint256'}], [7n]),
		});
		// only the hash of an indexed string is in a log
		expect(text).toBe(`Registry emitted Tagged(tag: "${tagged[1]}", 7)`);
	});

	it('tells apart two events of one signature by what they index', () => {
		const erc20 = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);
		const both = createContractDecoder([{name: 'Both', address: TOKEN, abi: [...tokenABI, ...erc20]}]);
		const topics = encodeEventTopics({
			abi: erc20,
			eventName: 'Transfer',
			args: {from: USER, to: USER},
		}) as `0x${string}`[];
		expect(both.event({address: TOKEN, topics, data: encodeAbiParameters([{type: 'uint256'}], [5n])})).toBe(
			`Both emitted Transfer(from: ${USER}, to: ${USER}, value: 5)`,
		);
	});

	it('names an error of the called contract, or of another one further down', () => {
		const own = encodeErrorResult({abi: registryABI, errorName: 'InvalidMessage', args: ['']});
		expect(decoder.revert(own, REGISTRY)).toBe('InvalidMessage("")');
		const nested = encodeErrorResult({abi: tokenABI, errorName: 'InsufficientBalance', args: [USER, 3n]});
		expect(decoder.revert(nested, REGISTRY)).toBe(`InsufficientBalance(${USER}, 3)`);
		expect(decoder.revert(nested)).toBe(`InsufficientBalance(${USER}, 3)`);
	});

	it('gives every reading when contracts disagree on a selector, but the called one wins', () => {
		// a known collision: two signatures of one selector
		const a = parseAbi(['error transferFrom(address a, address b, uint256 c)']);
		const b = parseAbi(['error gasprice_bit_ether(int128 a)']);
		const data = `0x23b872dd${'0'.repeat(62)}01${'0'.repeat(62)}02${'0'.repeat(62)}03` as const;
		const two = createContractDecoder([
			{name: 'A', address: REGISTRY, abi: a},
			{name: 'B', address: TOKEN, abi: b},
		]);
		expect(two.revert(data)).toBe(
			`transferFrom(0x${'0'.repeat(39)}1, 0x${'0'.repeat(39)}2, 3) or gasprice_bit_ether(1)`,
		);
		expect(two.revert(data, TOKEN)).toBe('gasprice_bit_ether(1)');
	});

	it('answers undefined for what nobody declares, and never throws', () => {
		expect(decoder.nameOf(USER)).toBeUndefined();
		expect(decoder.call(USER, '0x12345678')).toBeUndefined();
		expect(decoder.call(REGISTRY, '0x')).toBeUndefined();
		expect(decoder.call(REGISTRY, '0x12345678')).toBeUndefined();
		expect(decoder.event({address: TOKEN, topics: [], data: '0x'})).toBeUndefined();
		expect(decoder.event({address: REGISTRY, topics: [`0x${'11'.repeat(32)}`], data: '0x'})).toBeUndefined();
		expect(decoder.revert('0x12345678', REGISTRY)).toBeUndefined();
		expect(decoder.revert('0x', REGISTRY)).toBeUndefined();
		// a call whose data is cut short
		expect(
			decoder.call(
				REGISTRY,
				encodeFunctionData({abi: registryABI, functionName: 'setMessage', args: ['a', []]}).slice(
					0,
					20,
				) as `0x${string}`,
			),
		).toBeUndefined();
	});

	it('names an event the record at the address lacks, as a proxy running new code has', () => {
		const later = parseAbi(['event Initialized(uint64 version)']);
		const log = {
			address: REGISTRY,
			topics: encodeEventTopics({abi: later, eventName: 'Initialized'}) as `0x${string}`[],
			data: encodeAbiParameters([{type: 'uint64'}], [1n]),
		};
		const proxied = createContractDecoder([
			{name: 'Box_Proxy', address: REGISTRY, abi: proxyABI},
			{name: 'Box_Implementation', address: TOKEN, abi: later},
		]);
		expect(proxied.event(log)).toBe('Box_Proxy emitted Initialized(version: 1)');
		expect(proxied.event({...log, address: USER})).toBe(`${USER} emitted Initialized(version: 1)`);
	});

	it('leaves out a contract that is not one, and a malformed entry of an ABI', () => {
		const odd = createContractDecoder([
			undefined as never,
			{name: 'NoABI', address: TOKEN} as never,
			{address: REGISTRY, abi: proxyABI} as never,
			{name: 'NoAddress', abi: registryABI} as never,
			{
				name: 'Odd',
				address: USER,
				abi: [{type: 'event', name: 'Broken'}, {type: 'error', name: 'Broken', inputs: [{}]}, null] as never,
			},
			{name: 'Registry', address: REGISTRY, abi: registryABI},
		]);
		const data = encodeErrorResult({abi: registryABI, errorName: 'InvalidMessage', args: ['']});
		expect(odd.revert(data, TOKEN)).toBe('InvalidMessage("")');
		expect(odd.revert('0x12345678', USER)).toBeUndefined();
		expect(odd.nameOf(REGISTRY)).toBe('Registry');
		expect(odd.event({address: USER, topics: [`0x${'11'.repeat(32)}`], data: '0x'})).toBeUndefined();
	});

	it('lets no control character through', () => {
		const text = decoder.call(
			REGISTRY,
			encodeFunctionData({abi: registryABI, functionName: 'setMessage', args: ['\u001b[2J\u009b2J\n', []]}),
		);
		expect(text).toBe('Registry.setMessage("\\u001b[2J\\u009b2J\\n", [])');
	});

	it('needs no ABI for a require and a panic', () => {
		const none = createContractDecoder([]);
		const nope = encodeErrorResult({abi: parseAbi(['error Error(string)']), args: ['nope']});
		expect(none.revert(nope)).toBe('Error("nope")');
		const panic = encodeErrorResult({abi: parseAbi(['error Panic(uint256)']), args: [0x11n]});
		expect(none.revert(panic)).toBe('Panic(0x11): arithmetic underflow or overflow');
	});
});

describe('baseRecordName', () => {
	it('is the stem of the others, whatever their order', () => {
		expect(baseRecordName(['Registry_Proxy', 'Registry'])).toBe('Registry');
		expect(baseRecordName(['Bank', 'Ape'])).toBe('Ape');
		expect(baseRecordName([])).toBeUndefined();
	});
});
