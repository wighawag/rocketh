import {describe, expect, it, vi} from 'vitest';
import {
	addSolidityTrace,
	addToMessage,
	failureTraceOf,
	nameAddresses,
	solidityTraceOf,
	takeSolidityTrace,
} from '../src/index.js';
import {explainFailure, formatPlaces, type FailedFrame, type SolidityPlace} from '../src/solidity-trace.js';

// What a compiler's output is needed for is tested in `@rocketh/forge`, which reads it.

const A = `0x${'aa'.repeat(20)}` as const;
const B = `0x${'bb'.repeat(20)}` as const;
const frame = (more: Partial<FailedFrame>): FailedFrame => ({
	kind: 'CALL',
	depth: 0,
	to: A,
	codeAddress: A,
	value: 0n,
	gasLimit: 1000n,
	input: '0x12345678',
	output: '0x',
	jumps: [],
	jumpsDropped: false,
	...more,
});

describe('explainFailure, with no compiler output', () => {
	const inner = frame({depth: 1, to: B, codeAddress: B, failure: 'out-of-gas', lastPc: 3});
	// RETURNDATACOPY RETURNDATASIZE PUSH0 REVERT, or REVERT(0, 0)
	const [passesOn, ofItsOwn] = ['0x3d5f5f3e3d5ffd', '0x60006000fd'] as const;

	it('names the contracts it was given, and says what is certain', () => {
		const frames = [frame({failure: 'revert', lastPc: 6}), inner];
		const nameOf = (address: string) => (address === B ? 'Vault' : undefined);
		expect(explainFailure({frames, codes: {[A]: passesOn}}, {nameOf})).toEqual({
			reason: 'Vault ran out of gas: it had 1000',
			places: [expect.objectContaining({name: 'Vault'}), expect.objectContaining({name: A})],
		});
	});

	it('does not blame a call whose failure was not passed on', () => {
		const frames = [frame({failure: 'revert', lastPc: 4}), inner];
		const {places, reason} = explainFailure({frames, codes: {[A]: ofItsOwn}})!;
		expect(places.map(({name}) => name)).toEqual([A]);
		expect(reason).toBeUndefined();
		// nor when what it said is not what came out
		const said = [frame({failure: 'revert', lastPc: 6, output: '0x01'}), {...inner, output: '0x02' as const}];
		expect(explainFailure({frames: said, codes: {[A]: passesOn}})!.places).toHaveLength(1);
	});

	it('follows a failure through the proxies there are, and not past a contract that wrote its own', () => {
		const output = '0x5300ed8d' as const; // Shared()
		const endsWith = (code: string) => {
			const frames = [frame({failure: 'revert', lastPc: code.length / 2 - 1, output}), {...inner, output}];
			return explainFailure({frames, codes: {[A]: `0x${code}`}})!.places.length;
		};
		for (const proxy of [
			'5af43d82803e903d91602b57fd', // ERC-1167
			'5af43d6000803e3d6000fd',
			'5af43d8082833e8280156101d7578183f35b8183fd',
			'5af43d81823e81801561013d573d82f35b3d82fd',
			'5af43d5f5f3e805f81146042573d5ff35b3d5ffd', // a switch
			'5b80518060208301fd', // revert(add(32, data), mload(data))
		]) {
			expect(endsWith(proxy), proxy).toBe(2);
		}
		for (const own of [
			'5af13d6000803e60405163a600769b60e31b815260040160405180910390fd',
			'5b6040516329807' + '6c760e11b8152600490fd',
			'5b635300ed8d60e01b5f5260045ffd',
			'5b5f52805160045260245ffd', // it writes what it reverts with
			'5b5f526004601cfd', // the length is written in the code
		]) {
			expect(endsWith(own), own).toBe(1);
		}
	});

	it('gives no reason to a failure that has data, and nothing for a success', () => {
		expect(explainFailure({frames: [frame({failure: 'revert', output: '0x08c379a0'})]})).toEqual({
			places: [expect.objectContaining({name: A})],
		});
		expect(explainFailure({frames: [frame({})]})).toBeUndefined();
	});
});

describe('formatPlaces', () => {
	const place = (more: Partial<SolidityPlace>): SolidityPlace => ({
		name: 'V.f',
		isApproximate: false,
		times: 1,
		...more,
	});

	it('writes what is known', () => {
		expect(
			formatPlaces([
				place({file: 'src/V.sol', line: 3, column: 5}),
				place({file: 'src/V.sol', line: 3, column: 5, isApproximate: true, times: 2}),
				place({file: 'src/V.sol'}),
				place({}),
			]),
		).toEqual([
			'at V.f (src/V.sol:3:5)',
			'at V.f (src/V.sol:3:5), approximately, 2 times',
			'at V.f (src/V.sol)',
			'at V.f',
		]);
	});

	it('cuts a long path in the middle', () => {
		const lines = formatPlaces(Array.from({length: 100}, (_, i) => place({name: `f${i}`})));
		expect(lines).toHaveLength(25);
		expect([lines[0], lines[12], lines[24]]).toEqual(['at f0', '... 76 more ...', 'at f99']);
	});
});

describe('an error with a Solidity trace', () => {
	it('asks for the lines once, and only when they are read', () => {
		const lines = vi.fn(() => 'at V.f (src/V.sol:3:5)');
		const error = new Error('several\nlines');
		addSolidityTrace(error, lines);
		expect(lines).not.toHaveBeenCalled();
		expect(error.message).toBe('several\nlines');
		expect(Object.keys(error)).toEqual([]);
		expect(error.stack).toMatch(
			/^Error: several\nlines\n {4}at V\.f \(src\/V\.sol:3:5\)\n {4}at .*solidity-trace\.test/,
		);
		expect(solidityTraceOf(error)).toBe('at V.f (src/V.sol:3:5)');
		expect(error.stack).toBe(error.stack);
		expect(lines).toHaveBeenCalledOnce();
	});

	it('stays as it was when they cannot be told', () => {
		for (const lines of [
			() => undefined,
			() => {
				throw new Error('of another kind');
			},
		]) {
			const error = new Error('it');
			const {stack} = error;
			addSolidityTrace(error, lines);
			expect(error.stack).toBe(stack);
			expect(solidityTraceOf(error)).toBeUndefined();
		}
		const frozen = Object.freeze(new Error('it'));
		expect(() => addSolidityTrace(frozen, () => 'at V.f')).not.toThrow();
		expect(() => addToMessage(frozen, 'more')).not.toThrow();
	});

	it('has a line added to its message in its stack as well', () => {
		const error = new Error('it costs $& and $1');
		addToMessage(error, 'Reason: $&');
		expect(error.message).toBe('it costs $& and $1\nReason: $&');
		expect(error.stack).toMatch(/^Error: it costs \$& and \$1\nReason: \$&\n {4}at /);
	});

	it('gives them to an error made from it, with the names of contracts', () => {
		const cause = new Error('node');
		addSolidityTrace(cause, () => `at ${A}\nat ${B}`);
		const error = new Error('rocketh', {cause});
		takeSolidityTrace(error, cause, (address) => (address === A ? 'Proxy' : undefined));
		expect(solidityTraceOf(error)).toBe(`at Proxy\nat ${B}`);
		const other = new Error('other');
		takeSolidityTrace(other, new Error('without'));
		takeSolidityTrace(other, undefined);
		expect(other).not.toHaveProperty('solidityTrace');
	});

	it('names addresses, and not what is longer', () => {
		expect(nameAddresses(`${A} ${A}00`, () => 'Named')).toBe(`Named ${A}00`);
	});
});

describe('failureTraceOf', () => {
	it('finds the trace of a node under what wraps it', () => {
		const trace = {frames: [frame({failure: 'revert'})]};
		const wrapped = new Error('outer', {cause: new Error('inner', {cause: {trace}})});
		expect(failureTraceOf(wrapped)).toBe(trace);
		for (const none of [undefined, 'text', new Error('x'), {trace: 'at x'}, {trace: {frames: []}}]) {
			expect(failureTraceOf(none)).toBeUndefined();
		}
		const loop = new Error('loop');
		loop.cause = loop;
		expect(failureTraceOf(loop)).toBeUndefined();
	});
});
