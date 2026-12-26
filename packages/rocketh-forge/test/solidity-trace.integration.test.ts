/**
 * Where, and why, a call failed on the in-process chain, from what forge compiled: `fixtures/failures`, whose
 * output is committed (see its `foundry.toml`). The lines were compared with Hardhat's when they were written.
 */
import {cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {deploy} from '@rocketh/deploy';
import {setupEnvironmentFromFiles} from '@rocketh/node';
import {createInProcessChain, type InProcessChainOptions} from '@rocketh/node/in-process-chain';
import * as readExecute from '@rocketh/read-execute';
import {encodeDeployData, encodeFunctionData, type Abi} from 'viem';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {failureTraceOf, type WithSolidityTrace} from '@rocketh/core';
import forgeBuild from '../src/webevm-node.js';

const FAILURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'failures');
const NOBODY = '0x000000000000000000000000000000000000dEaD';
type Hex = `0x${string}`;
type Failure = Error & WithSolidityTrace & {data?: unknown};

afterEach(() => vi.unstubAllEnvs());

/** The contracts of the fixture, deployed from the build of `profile`, on a chain told where that build is. */
async function deployed(
	profile = 'default',
	{root = FAILURES, ...options}: {root?: string} & InProcessChainOptions = {},
) {
	vi.stubEnv('FOUNDRY_PROFILE', profile);
	const artifact = (name: string) => {
		const {abi, bytecode} = JSON.parse(
			readFileSync(join(root, 'out', profile, 'Failures.sol', `${name}.json`), 'utf8'),
		);
		return {abi: abi as Abi, bytecode: bytecode.object as Hex, metadata: '{}'};
	};
	const chain = await createInProcessChain({solidityTrace: {root}, consoleLog: false, ...options});
	const request = (method: string, ...params: unknown[]) =>
		chain.provider.request({method, params} as never) as Promise<any>;
	const [from] = (await request('eth_accounts')) as Hex[];
	const create = async (name: string, args: unknown[] = [], library?: Hex) => {
		const {abi, bytecode} = artifact(name);
		const linked = library ? (bytecode.replace(/__\$\w{34}\$__/g, library.slice(2)) as Hex) : bytecode;
		const hash = await request('eth_sendTransaction', {from, data: encodeDeployData({abi, bytecode: linked, args})});
		return (await request('eth_getTransactionReceipt', hash)).contractAddress as Hex;
	};
	const vault = await create('Vault', [], await create('Sums'));
	const game = await create('Game', [vault]);
	const proxy = await create('Proxy', [vault]);
	const {abi} = artifact('Game');
	const failureOf = (functionName: string, args: unknown[] = [], more: object = {}, method = 'eth_estimateGas') =>
		request(method, {from, to: game, data: encodeFunctionData({abi, functionName, args}), ...more}).then(
			() => expect.unreachable(`${functionName} did not fail`),
			(error: Failure) => error,
		) as Promise<Failure>;
	return {chain, request, from, vault, game, proxy, artifact, failureOf};
}

/** `function, arguments, what is sent`, then the reason if there is one, then the lines, innermost first. */
const FAILS: [string, unknown[], object, string?, ...string[]][] = [
	['nestedRequire', [500n], {}, , 'Vault._check 63:9', 'Vault.take 58:9', 'Game.nestedRequire 147:9'],
	['customError', [5n], {}, , 'Vault.spend 68:20', 'Game.customError 152:9'],
	['panic', [3n], {}, , 'Vault.item 73:16', 'Game.panic 157:9'],
	[
		'nonContract',
		[NOBODY],
		{},
		`${NOBODY.toLowerCase()} was called and has no code, so it returned nothing where a value was expected`,
		'Game.nonContract 162:9',
	],
	[
		'nonContractNoReturn',
		[NOBODY],
		{},
		'a contract was called at an address that has no code',
		'Game.nonContractNoReturn 167:9',
	],
	['silent', [], {}, 'a require without a message', 'Vault.silent 77:9', 'Game.silent 172:9'],
	[
		'wrongSelector',
		[],
		{},
		'Vault has no function 0x5c36b186, and no fallback',
		'Vault 51:1',
		'Game.wrongSelector 177:9',
	],
	['outOfGas', [], {}, 'Vault.burn ran out of gas: it had 60000', 'Vault.burn 82:13', 'Game.outOfGas 182:9'],
	['plain', [], {value: '0x1'}, 'Game.plain is not payable, and was sent 1 wei', 'Game.plain 259:5'],
	// a modifier, and the function it guards
	['notOwner', [], {}, , 'Owned.onlyOwner 42:9', 'Vault.sweep 86:5', 'Game.notOwner 186:9'],
	['hooked', [7n], {}, , 'Owned._hook 47:9', 'Vault._hook 91:9', 'Vault.hooked 95:9', 'Game.hooked 190:9'],
	['linkedLibrary', [13n], {}, , 'Sums.linked 24:9', 'Vault.linked 99:9', 'Game.linkedLibrary 194:9'],
	['internalLibrary', [60n, 60n], {}, , 'Sums.checked 17:20', 'Game.internalLibrary 198:17'],
	['freeFunction', [3n], {}, , 'half 30:5', 'Game.freeFunction 202:17'],
	['failingConstructor', [5n], {}, , 'Refusing.constructor 107:9', 'Game.failingConstructor 206:24'],
	['createdThenFails', [], {}, , 'Refusing.fail 112:9', 'Game.createdThenFails 210:9'],
	// a failure that was caught is not the one to report
	['caughtThenFails', [], {}, , 'Game.caughtThenFails 218:13'],
	['caughtThenSilent', [], {}, 'a require without a message', 'Game.caughtThenSilent 227:9'],
	['lowLevelThenSilent', [NOBODY], {}, 'a require without a message', 'Game.lowLevelThenSilent 233:9'],
	[
		'sendsTooMuch',
		[NOBODY],
		{},
		`${NOBODY.toLowerCase()} was to be sent 1000000000000000000 wei, more than its caller has`,
		'Game.sendsTooMuch 237:9',
	],
	['recursive', [3n], {}, , 'Game.recursive 241:9', 'Game.recursive 242:9, 3 times'],
];

/** `at Vault.take (src/Failures.sol:58:9)` as `Vault.take 58:9`. */
const brief = (trace = '') =>
	trace.split('\n').map((line) => line.replace(/^at /, '').replace(/ \(src\/Failures\.sol:([\d:]+)\)/, ' $1'));

describe('the Solidity lines and the reason of a failure', () => {
	it('says where each one is, and why when the contract gave no reason', async () => {
		const {failureOf, chain} = await deployed();
		const got = [];
		for (const [name, args, more] of FAILS) {
			const error = await failureOf(name, args, more);
			got.push([name, error.solidityReason, ...brief(error.solidityTrace)]);
		}
		expect(got).toEqual(FAILS.map(([name, , , reason, ...lines]) => [name, reason, ...lines]));
		await chain.close();
	});

	it('goes through a proxy it knows', async () => {
		const {failureOf, proxy} = await deployed();
		expect(brief((await failureOf('throughProxy', [proxy, 500n])).solidityTrace)).toEqual([
			'Vault._check 63:9',
			'Vault.take 58:9',
			'Proxy.fallback 131:22',
			'Game.throughProxy 256:9',
		]);
	});

	it('gives the same lines without the AST, and names only the function that was called', async () => {
		const {failureOf} = await deployed('no-ast');
		expect(brief((await failureOf('hooked', [7n])).solidityTrace)).toEqual([
			'Vault 47:9',
			'Vault 91:9',
			'Vault.hooked 95:9',
			'Game.hooked 190:9',
		]);
		const wrong = await failureOf('wrongSelector');
		expect(wrong.solidityReason).toBe('Vault has no function 0x5c36b186, and no fallback');
		expect(brief(wrong.solidityTrace)).toEqual(['Vault', 'Game.wrongSelector 177:9']);
	});

	for (const profile of ['optimizer', 'via-ir']) {
		it(`names no function that did not run, and says that every line is approximate, with ${profile}`, async () => {
			const {failureOf} = await deployed(profile);
			for (const [name, args, more, reason, ...lines] of FAILS) {
				const error = await failureOf(name, args, more);
				// what the build without an optimizer tells is the truth
				const ran = new Set([...lines.map((line) => line.split(' ')[0]), `Game.${name}`]);
				const got = error.solidityTrace!.split('\n');
				for (const line of got) {
					const [, place, , isApproximate] =
						line.match(/^at ([\w.]+)( \(.*\)(, approximately)?)?(?:, \d+ times)?$/) ?? [];
					expect(ran, `${name}: ${line}`).toContain(place);
					// one that is given as certain is one of them
					if (line.includes('(') && !isApproximate) {
						expect(lines, `${name}: ${line}`).toContain(brief(line)[0]);
					}
				}
				expect(got.at(-1), name).toMatch(new RegExp(`^at Game\\.${name}\\b`));
				// a reason that is given is the right one
				if (error.solidityReason) {
					expect(error.solidityReason, name).toBe(reason);
				}
			}
			// the place of an error that nothing else raises is found, and still not certain
			expect(brief((await failureOf('customError', [5n])).solidityTrace)[0]).toBe('Vault.spend 68:20, approximately');
			const reasonOf = async (...failure: Parameters<typeof failureOf>) => (await failureOf(...failure)).solidityReason;
			expect(await reasonOf('outOfGas')).toBe('Vault.burn ran out of gas: it had 60000');
			expect(await reasonOf('wrongSelector')).toBe('Vault has no function 0x5c36b186, and no fallback');
			expect(await reasonOf('plain', [], {value: '0x1'})).toBe('Game.plain is not payable, and was sent 1 wei');
		});
	}
});

/** Calls `src/Tricky.sol`, compiled with `profile`. */
async function tricky(profile: string, options?: {root?: string} & InProcessChainOptions) {
	const {request, from} = await deployed(profile, options);
	const {abi, bytecode} = JSON.parse(readFileSync(join(FAILURES, 'out', profile, 'Tricky.sol', 'Tricky.json'), 'utf8'));
	const hash = await request('eth_sendTransaction', {from, data: bytecode.object});
	const {contractAddress: to} = await request('eth_getTransactionReceipt', hash);
	return async (functionName: string, args: unknown[] = [], value?: Hex) => {
		const data = encodeFunctionData({abi: abi as Abi, functionName, args});
		const error: Failure = await request('eth_call', {from, to, data, ...(value && {value})}, 'latest').then(
			() => expect.unreachable(`${functionName} did not fail`),
			(e) => e,
		);
		const lines = error.solidityTrace!.split('\n').map((l) => l.replace(/^at /, '').replace(/ \(src\/\w+\.sol:/, ' '));
		return {lines: lines.map((l) => l.replace(')', '')), reason: error.solidityReason};
	};
}

/** `src/Tricky.sol`: the line of each failure, with what the optimizer may not say for certain. */
describe('a failure that is easily blamed on the wrong place', () => {
	const NO_CODE = 'was called and has no code';
	const lineOf = (file: string, text: string, nth = 0) => {
		const lines = readFileSync(join(FAILURES, 'src', file), 'utf8').split('\n');
		const [line] = lines
			.map((l, i) => (l.includes(text) ? i : -1))
			.filter((i) => i >= 0)
			.slice(nth);
		return `${line + 1}:${lines[line].indexOf(text) + 1}`;
	};

	it('is told right without the optimizer', async () => {
		const failureOf = await tricky('default');
		const T = 'Tricky.sol';
		expect((await failureOf('second', [9n])).lines).toEqual([`Tricky.second ${lineOf(T, 'Shared()', 3)}`]);
		expect((await failureOf('merged', [2n])).lines[0]).toMatch(`Tricky.merged ${lineOf(T, 'v != 2').split(':')[0]}:`);
		expect((await failureOf('messages', [2n])).lines).toEqual([`Tricky.messages ${lineOf(T, 'require(v != 2')}`]);
		expect((await failureOf('ignored')).lines).toHaveLength(1);
		expect((await failureOf('ignoredMessage')).lines).toEqual([
			`Tricky.ignoredMessage ${lineOf(T, 'require(ok, "same"')}`,
		]);
		expect((await failureOf('ignoredPanic', [0n])).lines).toEqual([`Tricky.ignoredPanic ${lineOf(T, 'v - 1', 1)}`]);
		expect((await failureOf('ignoredThenAssembly')).lines).toHaveLength(1);
		expect((await failureOf('ignoredThenEncoded', [[1n]])).lines).toHaveLength(1);
		expect((await failureOf('total', [], '0x1')).lines).toEqual([`Tricky.total ${lineOf(T, 'uint256 public total')}`]);
		for (const name of ['near', 'overridden']) {
			const declared = `Tricky.${name} ${lineOf(T, `function ${name}()`, 1)}`;
			expect((await failureOf(name, [], '0x1')).lines).toEqual([declared]);
		}
		expect((await failureOf('guardedNear')).lines.at(-1)).toBe(
			`Tricky.guardedNear ${lineOf(T, 'function guardedNear()', 1)}`,
		);
		const passedOn = (await failureOf('passedOnByHand')).lines;
		expect(passedOn.map((l) => l.split(' ')[0])).toEqual(['Inner.fail', 'Tricky.passedOnByHand']);
		expect((await failureOf('slice', [NOBODY, '0x01'])).reason ?? '').not.toContain(NO_CODE);
		expect((await failureOf('decode', [NOBODY, '0x01'])).reason ?? '').not.toContain(NO_CODE);
		expect((await failureOf('requiredName')).reason ?? '').not.toContain('require');
		expect((await failureOf('guarded')).lines.map((l) => l.split(' ')[0])).toEqual([
			'Guarded._checkOwner',
			'Guarded.onlyOwner',
			'Tricky.guarded',
		]);
		expect((await failureOf('notAscii', [1n])).lines).toEqual([`Tricky.notAscii ${lineOf(T, 'require(v != 1, "no"')}`]);
	});

	for (const profile of ['optimizer', 'details', 'via-ir', 'no-ast']) {
		it(`is never told for certain when it is not, with ${profile}`, async () => {
			const calls: [string, unknown[]?][] = [
				['first', [9n]],
				['second', [9n]],
				['merged', [1n]],
				['merged', [2n]],
				['messages', [1n]],
				['messages', [2n]],
				['ignored'],
				['ignoredMessage'],
				['ignoredPanic', [0n]],
				['ignoredThenAssembly'],
				['ignoredThenEncoded', [[1n]]],
				['helper', [1n]],
				['helper', [5n]],
				['passedOnByHand'],
				['guardedNear'],
				['guarded'],
				['requiredName'],
				['slice', [NOBODY, '0x01']],
				['decode', [NOBODY, '0x01']],
			];
			// one after the other: which build is read depends on the environment at the first failure
			const all = async (failureOf: Awaited<ReturnType<typeof tricky>>) => {
				const failures = [];
				for (const [name, args] of calls) {
					failures.push(await failureOf(name, args));
				}
				return failures;
			};
			const truth = await all(await tricky('default'));
			const told = await all(await tricky(profile));
			for (const [i, [name, args]] of calls.entries()) {
				const {lines, reason} = told[i];
				const {lines: right, reason: rightReason} = truth[i];
				for (const line of lines) {
					const what = `${name}(${args ?? ''}): ${line}`;
					expect(
						[...right.map((l) => l.split(' ')[0]), `Tricky.${name}`, ...(profile === 'no-ast' ? ['Tricky'] : [])],
						what,
					).toContain(line.split(' ')[0]);
					if (/\d$/.test(line)) {
						expect(profile, what).toBe('no-ast');
						expect(
							right.map((l) => l.split(' ')[1]),
							what,
						).toContain(line.split(' ')[1]);
					}
				}
				if (reason) {
					expect(reason, name).toBe(rightReason);
				}
			}
		});
	}
});

describe('the error', () => {
	it('keeps its message, and has the lines in its stack above the JavaScript ones', async () => {
		const off = await deployed('default', {solidityTrace: false});
		const on = await deployed();
		const without = await off.failureOf('nestedRequire', [500n]);
		const error = await on.failureOf('nestedRequire', [500n]);
		expect(error.message).toBe(without.message);
		expect(error.data).toBe(without.data);
		expect(Object.keys(error)).toEqual(Object.keys(without));
		expect(without.solidityTrace).toBeUndefined();
		expect(without.stack).not.toContain('Failures.sol');
		const [head, ...frames] = error.stack!.split('\n').filter((line) => line !== '');
		expect(head).toContain('Vault: too much');
		expect(frames.slice(0, 4)).toEqual([
			'    at Vault._check (src/Failures.sol:63:9)',
			'    at Vault.take (src/Failures.sol:58:9)',
			'    at Game.nestedRequire (src/Failures.sol:147:9)',
			expect.stringMatching(/^ {4}at .*\.[jt]s:\d+:\d+\)?$/),
		]);
	});

	it('ends its message with the reason when there was none, in its stack too', async () => {
		const {failureOf} = await deployed();
		const error = await failureOf('silent');
		expect(error.message).toMatch(/It returned no revert data\..*\nReason: a require without a message$/s);
		expect(error.stack).toMatch(/\nReason: a require without a message\n {4}at Vault\.silent /);
	});

	it('is one of rocketh, for a transaction, a read, and a transaction that was mined', async () => {
		const {chain, artifact} = await deployed();
		const {loadEnvironmentFromFiles} = setupEnvironmentFromFiles({...readExecute, deploy});
		const env = await loadEnvironmentFromFiles({
			provider: chain.provider,
			environment: 'memory',
			saveDeployments: false,
			config: {accounts: {deployer: {default: 0}}},
		} as never);
		const account = env.namedAccounts.deployer!;
		const {deployments} = env;
		const vault = await env.deploy('Vault', {
			account,
			artifact: {
				...artifact('Vault'),
				bytecode: artifact('Vault').bytecode.replace(/__\$\w{34}\$__/g, NOBODY.slice(2)) as Hex,
			},
		} as never);
		const game = await env.deploy('Game', {account, artifact: artifact('Game'), args: [vault.address]} as never);
		expect(Object.keys(deployments)).toContain('Game');
		const thrown = (run: Promise<unknown>) =>
			run.then(
				() => expect.unreachable('it did not fail'),
				(e: Failure) => e,
			) as Promise<Failure>;
		const execute = (functionName: string, args: unknown[], more = {}) =>
			thrown(env.execute(game as never, {account, functionName, args, ...more} as never));
		const lines = ['Vault._check 63:9', 'Vault.take 58:9', 'Game.nestedRequire 147:9'];

		const refused = await execute('nestedRequire', [500n]);
		expect(refused.name).toBe('TransactionRevertedError');
		expect(refused.message).toBe('nestedRequire on Game reverted with Error("Vault: too much")');
		expect(brief(refused.solidityTrace)).toEqual(lines);

		const read = await thrown(env.read(vault as never, {functionName: 'item', args: [0n]} as never));
		expect(read.message).toBe('item on Vault reverted with Panic(0x32): array index out of bounds');
		expect(brief(read.solidityTrace)).toEqual(['Vault.item 73:16']);

		const mined = await execute('nestedRequire', [500n], {gas: 200_000n});
		expect(mined.name).toBe('UnsuccessfulTransactionError');
		expect(mined.message).toMatch(/It reverted with Error\("Vault: too much"\)\.$/);
		expect(brief(mined.solidityTrace)).toEqual(lines);

		// It ran out of gas, which a replay cannot place for certain, and with more gas it fails for another reason.
		const accessList = [{address: game.address, storageKeys: []}];
		for (const more of [{gas: 45_000n}, {gas: 47_400n, accessList}]) {
			const spent = await execute('nestedRequire', [500n], more);
			expect(BigInt((spent as any).receipt.gasUsed)).toBe(more.gas);
			expect(spent.message).not.toContain('too much');
			expect(spent.message).toMatch(/or out of gas\)\.$/);
			expect(spent).not.toHaveProperty('solidityTrace');
		}
		const reverted = await execute('nestedRequire', [500n], {gas: 200_000n, accessList});
		expect(reverted.message).toContain('Vault: too much');

		// What it calls ran out, so some of its gas is left. With more it gets to a `require`, which is not why.
		const {abi, bytecode} = JSON.parse(
			readFileSync(join(FAILURES, 'out', 'default', 'Tricky.sol', 'Tricky.json'), 'utf8'),
		);
		const tricky = await env.deploy('Tricky', {
			account,
			artifact: {abi, bytecode: bytecode.object, metadata: '{}'},
		} as never);
		// slots of `Tricky`, which its `readsInfo` reads
		const listOfSlots = [
			{
				address: tricky.address,
				storageKeys: Array.from({length: 11}, (_, n) => `0x${n.toString(16).padStart(64, '0')}`),
			},
		];
		const withList = (functionName: string, gas: bigint) =>
			thrown(env.execute(tricky as never, {account, functionName, gas, accessList: listOfSlots} as never));
		const costly = (gas: bigint) =>
			thrown(env.execute(tricky as never, {account, functionName: 'callsCostly', gas} as never));
		expect((await costly(1_000_000n)).message).toContain('It reverted with Error("later")');
		const inside = await costly(710_000n);
		expect(BigInt((inside as any).receipt.gasUsed)).toBeLessThan(710_000n);
		expect(inside.message).not.toContain('later');
		expect(inside.message).toMatch(/or out of gas\)\.$/);

		// The list makes reads cheaper, in the transaction only. With just enough gas for that a replay runs out, and
		// the transaction did not, which is certain when it makes no call.
		const cost = BigInt(((await withList('readsThenFails', 300_000n)) as any).receipt.gasUsed);
		const just = await withList('readsThenFails', cost + 1000n);
		expect(BigInt((just as any).receipt.gasUsed)).toBe(cost);
		expect(just.message).toContain('It reverted with Error("after reading")');
		// With a call that ran out before those reads, a replay runs out altogether as well, and that proves nothing.
		for (const gas of [710_000n, 720_000n, 730_000n]) {
			const unclear = await withList('callsThenReads', gas);
			expect(BigInt((unclear as any).receipt.gasUsed)).toBeLessThan(gas);
			expect(unclear.message).not.toContain('later');
		}
		// Nor does one that runs out in a call that the transaction had the gas for.
		const plenty = await withList('readsThenCalls', 1_000_000n);
		expect(plenty.message).toContain('It reverted with Error("not allowed")');
		const whole = BigInt((plenty as any).receipt.gasUsed);
		for (const more of [2_000n, 6_000n, 10_000n, 14_000n]) {
			const unclear = await withList('readsThenCalls', whole + more);
			expect(BigInt((unclear as any).receipt.gasUsed)).toBe(whole);
			expect(unclear.message).not.toContain('call failed');
		}
		// One that has more gas goes further, and one with the same gas does not even fail.
		const done = await withList('callsTwo', 1_500_000n);
		expect(done.message).toContain('It reverted with Error("both done")');
		const all = BigInt((done as any).receipt.gasUsed);
		const said = [];
		for (let less = 2_000n; less <= 20_000n; less += 2_000n) {
			const short = await withList('callsTwo', all - less);
			if (BigInt((short as any).receipt.gasUsed) < all - less) {
				expect(short.message, `${less} less`).not.toContain('both done');
			}
			said.push(short.message.split('\n').at(-1));
		}
		expect(said.join('\n')).toContain('does not tell, since a replay');
		await chain.close();
	});
});

describe('a replay that goes wrong', () => {
	/** A failure that was mined, through a provider that answers some requests otherwise. */
	async function minedThrough(
		answer: (method: string, given: () => Promise<any>, request: {params?: any}) => Promise<unknown>,
		options?: InProcessChainOptions,
		args: object = {functionName: 'customError', args: [5n], gas: 200_000n},
	) {
		const {chain, artifact, vault} = await deployed('default', options);
		const {loadEnvironmentFromFiles} = setupEnvironmentFromFiles({...readExecute, deploy});
		let isOn = false;
		const env = await loadEnvironmentFromFiles({
			provider: {
				// the very object, which can be marked
				request: (request: {method: string; params?: any}) => {
					const given = () => chain.provider.request(request as never) as Promise<any>;
					return isOn ? answer(request.method, given, request) : given();
				},
			},
			environment: 'memory',
			saveDeployments: false,
			config: {accounts: {deployer: {default: 0}}},
		} as never);
		const account = env.namedAccounts.deployer!;
		const game = await env.deploy('Game', {account, artifact: artifact('Game'), args: [vault]} as never);
		isOn = true;
		return env.execute(game as never, {account, ...args} as never).then(
			() => expect.unreachable('it did not fail'),
			(error: Failure) => error,
		) as Promise<Failure>;
	}

	it('keeps the reason of the first when something else stops the second', async () => {
		let calls = 0;
		// with other gas in the receipt, the first replay does not prove that it is the same
		const error = await minedThrough(async (method, given) => {
			if (method === 'eth_call' && ++calls === 2) {
				throw Object.assign(new Error('header not found'), {code: -32000});
			}
			return method === 'eth_getTransactionReceipt'
				? given().then((receipt) => receipt && {...receipt, gasUsed: '0x7530'})
				: given();
		});
		expect(calls).toBe(2);
		expect(error.message).toMatch(/It reverted with .*0x52d826c5/);
	});

	it('takes the reason of the replay with the same gas, though the one with more used as much', async () => {
		let calls = 0;
		const error = await minedThrough((method, given) =>
			method === 'eth_call' && ++calls === 1
				? given().catch((e) => {
						throw Object.assign(e, {data: '0xbad00bad'});
					})
				: given(),
		);
		expect(calls).toBe(2);
		expect(error.message).toMatch(/It reverted with .*0x52d826c5/);
		expect(brief(error.solidityTrace)[0]).toBe('Vault.spend 68:20');
	});

	it('replays the lists of a transaction that the node does not return', async () => {
		const accessList = [{address: NOBODY, storageKeys: []}];
		const replayed: unknown[] = [];
		await minedThrough(
			(method, given, {params}) => {
				if (method === 'eth_call') {
					replayed.push(params[0].accessList);
				}
				return method === 'eth_getTransactionByHash' ? Promise.resolve(null) : given();
			},
			undefined,
			{functionName: 'customError', args: [5n], gas: 200_000n, accessList},
		);
		expect(replayed.length).toBeGreaterThan(0);
		for (const list of replayed) {
			expect(list).toEqual(accessList);
		}
	});

	it('keeps the reason when a receipt has no gas', async () => {
		const error = await minedThrough((method, given) =>
			method === 'eth_getTransactionReceipt'
				? given().then((receipt) => receipt && {...receipt, gasUsed: undefined})
				: given(),
		);
		expect(error.message).toMatch(/It reverted with .*0x52d826c5/);
	});

	it.each([
		['gas', 'eth_getTransactionByHash', null],
		['gasUsed', 'eth_getTransactionReceipt', '0x'],
	])('keeps the reason when a node gives no usable %s', async (field, of, value) => {
		const error = await minedThrough(
			(method, given) => (method === of ? given().then((it) => it && {...it, [field]: value}) : given()),
			{solidityTrace: false},
		);
		expect(error.message).toMatch(/It reverted with .*0x52d826c5/);
	});
});

describe('what it takes', () => {
	const copies: string[] = [];
	afterEach(() => copies.splice(0).forEach((folder) => rmSync(folder, {recursive: true})));
	/** The fixture somewhere it can be changed, and from where `@rocketh/forge` is found as well. */
	const copy = () => {
		const folder = mkdtempSync(join(FAILURES, '..', 'copy-'));
		copies.push(folder);
		cpSync(FAILURES, folder, {recursive: true});
		return folder;
	};

	it('gives no line of a source that changed since it was compiled', async () => {
		const root = copy();
		const file = join(root, 'src', 'Failures.sol');
		writeFileSync(file, `// a line more\n${readFileSync(file, 'utf8')}`);
		const {failureOf} = await deployed('default', {root});
		expect((await failureOf('nestedRequire', [500n])).solidityTrace).toBe(
			[
				'at Vault._check (src/Failures.sol)',
				'at Vault.take (src/Failures.sol)',
				'at Game.nestedRequire (src/Failures.sol)',
			].join('\n'),
		);
	});

	it('keeps the inherited functions of a file that another run of the compiler compiled', async () => {
		const root = copy();
		// `Tricky.sol` was built again and `Guarded.sol` was not, whose numbers are then of another run
		const out = join(root, 'out', 'default');
		const [info] = readdirSync(join(out, 'build-info'));
		cpSync(join(out, 'build-info', info), join(out, 'build-info', 'earlier.json'));
		const guarded = join(out, 'Guarded.sol', 'Guarded.json');
		const artifact = readFileSync(guarded, 'utf8').replace(/"id":(\d+)/g, (_, id) => `"id":${Number(id) + 5000}`);
		writeFileSync(guarded, artifact);
		const built = (file: string, build_id: string) => ({artifacts: {X: {'0.8.28': {default: {path: file, build_id}}}}});
		mkdirSync(join(root, 'cache', 'default'), {recursive: true});
		writeFileSync(
			join(root, 'cache', 'default', 'solidity-files-cache.json'),
			JSON.stringify({
				files: {
					'src/Guarded.sol': built('Guarded.sol/Guarded.json', 'earlier'),
					'src/Tricky.sol': built('Tricky.sol/Tricky.json', info.replace('.json', '')),
				},
			}),
		);
		const failureOf = await tricky('default', {root});
		expect((await failureOf('guarded')).lines.map((line) => line.split(' ')[0])).toEqual([
			'Guarded._checkOwner',
			'Guarded.onlyOwner',
			'Tricky.guarded',
		]);
	});

	it('is given to webevm-node by a hook, read again after a build', () => {
		const root = copy();
		const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
		try {
			const cache = join(root, 'cache', 'default', 'solidity-files-cache.json');
			mkdirSync(dirname(cache), {recursive: true});
			writeFileSync(cache, '{}');
			const {solidityBuild} = forgeBuild();
			const first = solidityBuild();
			expect(first).toHaveProperty('candidates');
			expect(solidityBuild()).toBe(first);
			utimesSync(cache, 1, 1);
			expect(solidityBuild()).not.toBe(first);
		} finally {
			cwd.mockRestore();
		}
	});

	it('takes a folder relative to the current one', async () => {
		const {failureOf} = await deployed('default', {solidityTrace: {root: relative(process.cwd(), FAILURES)}});
		expect((await failureOf('silent')).solidityReason).toBe('a require without a message');
	});

	it('recognises nothing in the output of another compilation, and then gives addresses', async () => {
		const root = copy();
		const {failureOf, vault, game} = await deployed('default', {root});
		// recompiled since: the code on the chain is not the one in `out`
		for (const name of ['Vault', 'Game']) {
			const file = join(root, 'out', 'default', 'Failures.sol', `${name}.json`);
			const artifact = JSON.parse(readFileSync(file, 'utf8'));
			artifact.deployedBytecode.object = artifact.deployedBytecode.object.replace('0x6080', '0x6060');
			writeFileSync(file, JSON.stringify(artifact));
		}
		const error = await failureOf('nestedRequire', [500n]);
		expect(error.solidityTrace).toBe(`at ${vault}\nat ${game}`.toLowerCase());
	});

	const expectNothing = async (options: InProcessChainOptions) => {
		const {failureOf} = await deployed('default', options);
		const error = await failureOf('silent');
		expect(error.message).toContain('execution reverted');
		expect(error.message).not.toContain('Reason:');
		expect(failureTraceOf(error)).toBeUndefined();
		expect(error).not.toHaveProperty('solidityTrace');
	};

	it('does nothing when it is off', () => expectNothing({solidityTrace: false}));

	it('does nothing without a foundry.toml', async () => {
		const elsewhere = mkdtempSync(join(tmpdir(), 'elsewhere-'));
		copies.push(elsewhere);
		await expectNothing({solidityTrace: {root: elsewhere}});
	});
});
