/**
 * `@rocketh/core/solidity-trace`: WHERE in the Solidity source a call failed, and WHY when the contract gave
 * no reason. It takes what a node says ran (webevm's `RpcError.trace`) and what a compiler said of the code,
 * and gives the lines Hardhat would print:
 *
 *     Vault._check (src/Vault.sol:23:9)
 *     Vault.take (src/Vault.sol:18:9)
 *     Game.play (src/Game.sol:58:9)
 *
 * It has no dependency and touches no file, so it runs in a browser too. Who reads the compiler's output is
 * `@rocketh/forge/solidity-build`.
 *
 * A WRONG LINE IS WORSE THAN NONE. Whatever cannot be told is left out: a contract is known by its code and
 * not by its address, a source that changed since it was compiled gives no line, and what an optimizer may
 * have moved is marked approximate.
 *
 * Written from solc's documentation (source mappings, the layout of its output) and its own output.
 */

import type {FailedFrame, FailureTrace} from './solidity-error.js';

export type {FailedFrame, FailureTrace} from './solidity-error.js';

type Hex = `0x${string}`;

/** A frame, and the code it ran when that is known. */
type Frame = FailedFrame & {readonly code?: Hex};

function withCodes({frames, codes}: FailureTrace): Frame[] {
	return frames.map((frame) => {
		const isCreation = frame.kind.startsWith('CREATE');
		const code = isCreation ? (frame.dataDropped ? undefined : frame.input) : codes?.[frame.codeAddress ?? ''];
		return code === undefined || frame.failure === undefined ? frame : {...frame, code};
	});
}

// ------------------------------------------------------------------------------------------------
// What the compiler said
// ------------------------------------------------------------------------------------------------

/** A function, a modifier, or a contract's constructor, `receive` or `fallback`. */
export type SolidityFunction = {
	/** `take`, or `constructor`, `receive`, `fallback`. */
	name: string;
	/** The contract or library it is written in. Absent for a free function. */
	contract?: string;
	/** The AST id of that contract. */
	contractId?: number;
	isLibrary: boolean;
	isModifier: boolean;
	/** A public variable, which no code is in but that of its initial value. */
	isGetter?: boolean;
	/** Only callable from outside, so never part of an internal call path. */
	isExternal: boolean;
	/** Four bytes, without `0x`. */
	selector?: string;
	/** Its place in the source, in bytes. */
	start: number;
	end: number;
};

export type SoliditySource = {
	/** Relative to the project. */
	path: string;
	/** As it was compiled. Absent when that is not known. */
	content?: string;
	/** Absent without the compiler's AST: lines are then given without the internal function's name. */
	functions?: readonly SolidityFunction[];
};

type ByteRange = {start: number; length: number};

/** The code of one kind (creation, or deployed) of one contract. */
export type SolidityCode = {
	/** With the compiler's `__$...$__` where a library's address goes. */
	object: string;
	sourceMap: string;
	/** What differs once deployed: immutables and the addresses of libraries. */
	variable: readonly ByteRange[];
};

export type SolidityContract = {
	name: string;
	creation: SolidityCode;
	deployed: SolidityCode;
	/** `take(uint256)` to `2e1a7d4d`. */
	methodIdentifiers: Readonly<Record<string, string>>;
	hasReceive: boolean;
	hasFallback: boolean;
	/** What takes value: selectors without `0x`, and `constructor`, `receive`, `fallback`. */
	payable: ReadonlySet<string>;
	/** The name of each error it can revert with, by its selector with `0x`. */
	errors: Readonly<Record<string, string>>;
	/** The AST ids of the contract and of all it inherits from. Absent without the AST. */
	bases?: readonly number[];
	/** What its source map can be trusted for. */
	compiledWith: 'no-optimizer' | 'optimizer' | 'via-ir';
	/** The source a source map's file number means. */
	source(id: number): SoliditySource | undefined;
};

/** The contracts of a project, to recognise the code that ran. */
export type SolidityBuild = {
	/** Those whose code of this kind has `length` bytes, or fewer for a creation, whose arguments follow it. */
	candidates(kind: 'creation' | 'deployed', length: number): Iterable<SolidityContract>;
};

type AstNode = {
	nodeType?: string;
	id?: number;
	name?: string;
	src?: string;
	kind?: string;
	visibility?: string;
	contractKind?: string;
	functionSelector?: string;
	linearizedBaseContracts?: number[];
	nodes?: AstNode[];
};

function rangeOf(src: string | undefined): {start: number; end: number} | undefined {
	const [start, length] = (src ?? '').split(':').map(Number);
	return Number.isInteger(start) && Number.isInteger(length) ? {start, end: start + length} : undefined;
}

/** The functions a source's AST declares. */
export function functionsOfAst(ast: unknown): SolidityFunction[] {
	const found: SolidityFunction[] = [];
	const visit = (nodes: readonly AstNode[] | undefined, contract?: AstNode) => {
		for (const node of nodes ?? []) {
			if (node.nodeType === 'ContractDefinition') {
				visit(node.nodes, node);
				continue;
			}
			const isModifier = node.nodeType === 'ModifierDefinition';
			const range = rangeOf(node.src);
			// the compiler writes a function that reads a public variable
			const isGetter = node.nodeType === 'VariableDeclaration' && node.functionSelector !== undefined;
			if (!range || (!isModifier && !isGetter && node.nodeType !== 'FunctionDefinition')) {
				continue;
			}
			found.push({
				name: node.name || node.kind || 'fallback',
				...(contract && {contract: contract.name, contractId: contract.id}),
				isLibrary: contract?.contractKind === 'library',
				isModifier,
				...(isGetter && {isGetter}),
				isExternal: node.visibility === 'external',
				...(node.functionSelector && {selector: node.functionSelector}),
				...range,
			});
		}
	};
	visit((ast as AstNode | undefined)?.nodes);
	return found;
}

/** The AST ids of a contract and of what it inherits from. */
export function basesOfAst(ast: unknown, contract: string): number[] | undefined {
	return (ast as AstNode | undefined)?.nodes?.find(
		(node) => node.nodeType === 'ContractDefinition' && node.name === contract,
	)?.linearizedBaseContracts;
}

// ------------------------------------------------------------------------------------------------
// Recognising a contract by its code
// ------------------------------------------------------------------------------------------------

function bytesOf(hex: string): Uint8Array {
	const start = hex.startsWith('0x') ? 2 : 0;
	const bytes = new Uint8Array((hex.length - start) >> 1);
	for (let i = 0; i < bytes.length; i++) {
		// a library's placeholder is no number: 0, and it is in `variable`
		bytes[i] = parseInt(hex.slice(start + 2 * i, start + 2 * i + 2), 16) || 0;
	}
	return bytes;
}

/** Where solc's metadata starts: the last two bytes are its length. The whole code when there is none. */
function endOfInstructions(code: Uint8Array): number {
	const length = code.length < 2 ? 0 : (code[code.length - 2] << 8) | code[code.length - 1];
	const start = code.length - 2 - length;
	// a CBOR map
	return length > 0 && start > 0 && (code[start] & 0xe0) === 0xa0 ? start : code.length;
}

type Prepared = {bytes: Uint8Array; end: number; variable: Uint8Array; at?: Map<number, MapEntry>};

type MapEntry = {start: number; length: number; file: number; jump: string};

/** Decodes a source map: each entry gives only what differs from the one before. */
function decodeSourceMap(map: string): MapEntry[] {
	const entries: MapEntry[] = [];
	let [start, length, file, jump] = [0, 0, -1, '-'];
	for (const entry of map.split(';')) {
		const fields = entry.split(':');
		start = fields[0] ? Number(fields[0]) : start;
		length = fields[1] ? Number(fields[1]) : length;
		file = fields[2] ? Number(fields[2]) : file;
		jump = fields[3] || jump;
		entries.push({start, length, file, jump});
	}
	return entries;
}

const prepared = new WeakMap<SolidityCode, Prepared>();

function prepare(code: SolidityCode): Prepared {
	let known = prepared.get(code);
	if (!known) {
		const bytes = bytesOf(code.object);
		const variable = new Uint8Array(bytes.length);
		for (const {start, length} of code.variable) {
			variable.fill(1, start, start + length);
		}
		// a library starts by pushing its own address, zero until it is deployed
		if (bytes[0] === 0x73 && bytes.subarray(1, 21).every((b) => b === 0) && bytes[21] === 0x30) {
			variable.fill(1, 1, 21);
		}
		known = {bytes, end: endOfInstructions(bytes), variable};
		prepared.set(code, known);
	}
	return known;
}

/** The entry of each instruction, by program counter. */
function entriesByPc(code: SolidityCode): Map<number, MapEntry> {
	const known = prepare(code);
	if (!known.at) {
		known.at = new Map();
		const entries = decodeSourceMap(code.sourceMap);
		for (let pc = 0, i = 0; pc < known.bytes.length && i < entries.length; i++) {
			known.at.set(pc, entries[i]);
			const opcode = known.bytes[pc];
			pc += opcode >= 0x60 && opcode <= 0x7f ? opcode - 0x5e : 1;
		}
	}
	return known.at;
}

/** The contract whose code this is: `undefined` when it is none, or when two could be. */
function recognise(build: SolidityBuild | undefined, frame: Frame): SolidityContract | undefined {
	if (!build || !frame.code) {
		return undefined;
	}
	const kind = frame.kind.startsWith('CREATE') ? 'creation' : 'deployed';
	const ran = bytesOf(frame.code);
	const same: SolidityContract[] = [];
	const identical: SolidityContract[] = [];
	for (const contract of build.candidates(kind, ran.length)) {
		const {bytes, end, variable} = prepare(contract[kind]);
		// the arguments of a constructor follow its code
		if (kind === 'deployed' ? bytes.length !== ran.length : bytes.length > ran.length) {
			continue;
		}
		const equalUpTo = (from: number, to: number) => {
			for (let i = from; i < to; i++) {
				if (bytes[i] !== ran[i] && !variable[i]) {
					return false;
				}
			}
			return true;
		};
		if (bytes.length > 0 && equalUpTo(0, end)) {
			same.push(contract);
			if (equalUpTo(end, bytes.length)) {
				identical.push(contract);
			}
		}
	}
	// the metadata holds a hash of the sources: with it, only a contract compiled twice is there twice
	const found = identical.length > 0 ? identical : same;
	return found.length === 1 ? found[0] : undefined;
}

// ------------------------------------------------------------------------------------------------
// From a program counter to a line
// ------------------------------------------------------------------------------------------------

/** The bytes of a source, and where each of its lines starts. */
const texts = new WeakMap<SoliditySource, {bytes: Uint8Array; lines: number[]}>();

function textOf(source: SoliditySource): {bytes: Uint8Array; lines: number[]} | undefined {
	if (source.content === undefined) {
		return undefined;
	}
	let text = texts.get(source);
	if (!text) {
		const bytes = new TextEncoder().encode(source.content);
		const lines = [0];
		for (let i = 0; i < bytes.length; i++) {
			if (bytes[i] === 0x0a) {
				lines.push(i + 1);
			}
		}
		text = {bytes, lines};
		texts.set(source, text);
	}
	return text;
}

/** The source at an entry of a source map, its first characters when it is long. */
function sourceAt(source: SoliditySource, {start, length}: MapEntry): string | undefined {
	return new TextDecoder().decode(textOf(source)?.bytes.subarray(start, start + Math.min(length, 1000))) || undefined;
}

/** The line and the column of a byte of a source, from 1. The compiler counts bytes, an editor characters. */
function positionAt(source: SoliditySource, offset: number): {line?: number; column?: number} {
	const starts = textOf(source)?.lines;
	if (!starts) {
		return {};
	}
	let low = 0;
	let high = starts.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (starts[middle] <= offset) {
			low = middle;
		} else {
			high = middle - 1;
		}
	}
	const before = new TextDecoder().decode(textOf(source)!.bytes.subarray(starts[low], offset));
	return {line: low + 1, column: before.length + 1};
}

/** One line of the answer. */
export type SolidityPlace = {
	/** `Vault._check`, `Vault`, or an address nothing is known of. */
	name: string;
	/** Relative to the project. Absent when the line cannot be told. */
	file?: string;
	line?: number;
	column?: number;
	/** The line may be a neighbour of the right one, or in another function. */
	isApproximate: boolean;
	/** How many times it is there in a row, in a recursion. */
	times: number;
};

type Located = {
	entry: MapEntry;
	source: SoliditySource;
	fn?: SolidityFunction;
	/** It is all of a function or a contract, and no place in it: what leads to it, or reads its arguments. */
	isWhole: boolean;
};

function locate(contract: SolidityContract, entry: MapEntry | undefined): Located | undefined {
	// a file number of -1, or of no source, is code the compiler wrote
	const source = entry && entry.file >= 0 ? contract.source(entry.file) : undefined;
	if (!entry || !source) {
		return undefined;
	}
	const fn = source.functions?.find(
		(f) => !f.isGetter && f.start <= entry.start && entry.start + entry.length <= f.end,
	);
	const isWhole = source.functions
		? fn !== undefined && entry.start === fn.start && entry.start + entry.length === fn.end
		: /^(function|constructor|fallback|receive|modifier|(abstract )?contract|library)\b/.test(
				sourceAt(source, entry) ?? '',
			);
	return {entry, source, ...(fn && {fn}), isWhole};
}

const selectorOf = (frame: Frame) => (frame.input.length >= 10 ? frame.input.slice(2, 10).toLowerCase() : undefined);

/** The function a frame was called for, which its input says for certain. */
function calledFunction(contract: SolidityContract, frame: Frame): string | undefined {
	if (frame.kind.startsWith('CREATE')) {
		return 'constructor';
	}
	const selector = selectorOf(frame);
	const signature =
		selector && Object.entries(contract.methodIdentifiers).find(([, id]) => id.toLowerCase() === selector)?.[0];
	if (signature) {
		return signature.slice(0, signature.indexOf('('));
	}
	if (frame.input === '0x' && contract.hasReceive) {
		return 'receive';
	}
	return contract.hasFallback ? 'fallback' : undefined;
}

/**
 * Whether a function can be part of what a frame ran. An optimizer keeps one copy of identical code and one
 * source for it, so a `require` can be placed in a function that never ran.
 */
function canBeIn(contract: SolidityContract, frame: Frame, fn: SolidityFunction): boolean {
	if (fn.isExternal && fn.selector !== undefined && fn.selector.toLowerCase() !== selectorOf(frame)) {
		return false;
	}
	if (fn.name === 'constructor' && !fn.isModifier && !frame.kind.startsWith('CREATE')) {
		return false;
	}
	return fn.contractId === undefined || fn.isLibrary || !contract.bases || contract.bases.includes(fn.contractId);
}

/** The custom error a place raises, when it is the one a frame ended with. */
function errorRaisedAt(contract: SolidityContract, frame: Frame, located: Located): string | undefined {
	const error = contract.errors[frame.output.slice(0, 10).toLowerCase()];
	return error !== undefined && new RegExp(`^(revert\\s+)?([\\w.]+\\.)?${error}\\s*\\(`).test(textAt(located) ?? '')
		? error
		: undefined;
}

/**
 * Whether a place is likely the one that raised the error that came out: no other in the sources names it. An
 * optimizer keeps one copy of identical `revert`s with the source of one of them, and may drop the others' sources
 * altogether, so this is never certain in what it compiled.
 */
function likelyRaised(contract: SolidityContract, frame: Frame, located: Located): boolean {
	const error = errorRaisedAt(contract, frame, located);
	if (error === undefined || (located.fn && !canBeIn(contract, frame, located.fn))) {
		return false;
	}
	let uses = 0;
	for (const {content} of sourcesOf(contract, frame)) {
		if (content === undefined) {
			return false;
		}
		uses += content.match(new RegExp(`(?<!\\berror\\s+)\\b${error}\\s*\\(`, 'g'))?.length ?? 0;
	}
	return uses === 1;
}

/** The sources of the code a frame ran. */
function sourcesOf(contract: SolidityContract, frame: Frame): SoliditySource[] {
	const files = new Set([...entriesByPc(codeRunBy(contract, frame)).values()].map(({file}) => file));
	return [...files].flatMap((file) => (file < 0 ? [] : (contract.source(file) ?? [])));
}

const codeRunBy = (contract: SolidityContract, frame: Frame) =>
	contract[frame.kind.startsWith('CREATE') ? 'creation' : 'deployed'];

const nameOfFunction = (fn: SolidityFunction) => (fn.contract ? `${fn.contract}.${fn.name}` : fn.name);

/** Where a frame was when it ended, innermost first. `last` is that place, when it is in a source. */
function placesOf(contract: SolidityContract, frame: Frame): {places: SolidityPlace[]; last?: Located} {
	const code = codeRunBy(contract, frame);
	const called = calledFunction(contract, frame);
	const name = called ? `${contract.name}.${called}` : contract.name;
	const nothing = {places: [{name, isApproximate: false, times: 1}]};
	if (frame.lastPc === undefined) {
		return nothing;
	}
	const at = entriesByPc(code);
	// Internal calls: a jump into a function is on the call that made it, and a jump out ends it.
	const calls: (Located | undefined)[] = [];
	let last: Located | undefined;
	for (const pc of [...frame.jumps, frame.lastPc]) {
		const entry = at.get(pc);
		const place = locate(contract, entry);
		// the last instruction is where it ended, and no call was made by it
		if (pc !== frame.lastPc || frame.jumps.at(-1) === pc) {
			if (entry?.jump === 'i') {
				calls.push(place);
			} else if (entry?.jump === 'o') {
				calls.pop();
			}
		}
		last = place ?? last;
	}
	const placed = (located: Located, isApproximate: boolean): SolidityPlace => ({
		name: located.fn ? nameOfFunction(located.fn) : contract.name,
		file: located.source.path,
		...positionAt(located.source, located.entry.start),
		isApproximate,
		times: 1,
	});

	if (contract.compiledWith === 'via-ir') {
		// Its source maps lose most internal calls. The called function is certain; a line is given when it is in it.
		const own = [last, ...calls.slice().reverse()].find(
			(l) =>
				l?.fn &&
				!l.isWhole &&
				!l.fn.isModifier &&
				!l.fn.isLibrary &&
				l.fn.name === called &&
				canBeIn(contract, frame, l.fn),
		);
		const ofCalled = own ? {...placed(own, true), name} : nothing.places[0];
		if (last?.fn && likelyRaised(contract, frame, last)) {
			const isCalled = last.fn.name === called && !last.fn.isLibrary;
			return {places: [placed(last, true), ...(isCalled ? [] : [ofCalled])], last};
		}
		return {places: [ofCalled], last};
	}
	if (frame.jumpsDropped) {
		return last?.fn ? {places: [placed(last, contract.compiledWith !== 'no-optimizer')], last} : {...nothing, last};
	}
	const isApproximate = contract.compiledWith === 'optimizer';
	// Without the AST, a place that is all of a contract is told by nothing: it is the dispatch of a call.
	const inFunction = (l: Located | undefined): l is Located =>
		l !== undefined &&
		!l.isWhole &&
		(l.fn ? canBeIn(contract, frame, l.fn) : !l.source.functions && called !== undefined);
	const path = [...calls, last].filter(inFunction);
	// the end is usually on the last call as well, for what the compiler wrote itself (a panic, say)
	const places: SolidityPlace[] = [];
	for (const located of path.reverse()) {
		const place = placed(located, isApproximate);
		const inner = places.at(-1);
		if (inner && inner.name === place.name && inner.file === place.file && inner.line === place.line) {
			continue;
		}
		places.push(place);
	}
	// The function that was called, by its declaration: for a failure before any of its statements, or in a
	// modifier, whose code is in the function's with nothing to say so. Another contract of the file can have one
	// with the same selector.
	const declaration = (): SolidityPlace | undefined => {
		const selector = selectorOf(frame);
		if (!called || !selector) {
			return undefined;
		}
		// What it overrides, and the interfaces it implements, have the same one: `bases` starts with the most derived.
		let found: {source: SoliditySource; fn: SolidityFunction; rank: number} | undefined;
		for (const source of sourcesOf(contract, frame)) {
			for (const fn of source.functions ?? []) {
				if (fn.selector !== selector) {
					continue;
				}
				const isKnown = contract.bases !== undefined && fn.contractId !== undefined;
				const rank = isKnown ? contract.bases!.indexOf(fn.contractId!) : fn.contract === contract.name ? 0 : -1;
				if (rank >= 0 && (!found || rank < found.rank)) {
					found = {source, fn, rank};
				}
			}
		}
		return (
			found && {name, file: found.source.path, ...positionAt(found.source, found.fn.start), isApproximate, times: 1}
		);
	};
	if (places.length > 0 && !last?.source.functions && called) {
		// without the AST, only the function that was called has a name
		places[places.length - 1].name = name;
	}
	if (places.length > 0) {
		// `path` was reversed: its end is the outermost place
		const guarded = path[path.length - 1].fn?.isModifier ? declaration() : undefined;
		return {places: guarded ? [...places, guarded] : places, last};
	}
	const declared = declaration();
	if (declared) {
		return {places: [declared], last};
	}
	if (last && !last.fn && last.source.functions && !called) {
		return {places: [{...placed(last, isApproximate), name}], last};
	}
	return {...nothing, last};
}

// ------------------------------------------------------------------------------------------------
// Why
// ------------------------------------------------------------------------------------------------

/** `REVERT(0, 0)`, as solc has written it. */
const REVERT_NOTHING = '(?:5f5ffd|5f80fd|600080fd|60006000fd)$';
const JUMP_OVER = '(?:60..|61....)57';
/** `if (callvalue()) revert(0, 0)` */
const REFUSES_VALUE = new RegExp(`348015${JUMP_OVER}${REVERT_NOTHING}`);
/** `if (extcodesize(a) == 0) revert(0, 0)` */
const NEEDS_CODE = new RegExp(`3b(?:80)?15(?:80)?(?:15)?${JUMP_OVER}${REVERT_NOTHING}`);
/** `if (size < 32) revert(0, 0)`, before a value is read out of what was returned */
const NEEDS_VALUE = new RegExp(`0312(?:15)?${JUMP_OVER}${REVERT_NOTHING}`);
/** `returndatacopy(p, 0, returndatasize()) revert(p, returndatasize())` */
const PASSES_ON = /3e3d[0-9a-f]{0,6}fd$/;

/** The code up to and with the last instruction. */
const codeToItsEnd = ({code, lastPc}: Frame) =>
	code && lastPc !== undefined ? code.slice(2, 2 + 2 * (lastPc + 1)).toLowerCase() : '';

/** EQ, ISZERO, RETURNDATASIZE, POP, jumps, pushes, copies and swaps on the stack, RETURN and REVERT. */
const movesOnly = (op: number) =>
	[0x14, 0x15, 0x3d, 0x50, 0x56, 0x57, 0x5b, 0xf3, 0xfd].includes(op) || (op >= 0x5f && op <= 0x9f);

/**
 * Whether the code a frame ended with reverts with data it was given: of the size of what was returned, as a proxy
 * does, or of the size written before it in memory, as a library does with the `bytes` of a call.
 */
function revertsWithGivenData(frame: Frame): boolean {
	const code = codeToItsEnd(frame);
	// what ran in a row up to the end, since a jump or a place that is jumped to
	let row: string[] = [];
	// all that is after the last copy of returned data, jumps included
	let sinceCopy: number[] | undefined;
	for (let i = 0; i < code.length;) {
		const op = parseInt(code.slice(i, i + 2), 16);
		const size = 2 * (op >= 0x60 && op <= 0x7f ? op - 0x5e : 1);
		if (op === 0x3e) {
			sinceCopy = [];
		} else {
			sinceCopy?.push(op);
		}
		if (op === 0x56 || op === 0x57 || op === 0x5b) {
			row = [];
		} else {
			row.push(code.slice(i, i + size));
		}
		i += size;
	}
	const selector = frame.output.slice(2, 10).toLowerCase().replace(/0+$/, '');
	if (row.at(-1) !== 'fd' || row.some((op) => op.length >= 8 && op.includes(selector))) {
		return false; // it wrote the error itself
	}
	// a proxy copies it, looks at whether the call succeeded, and returns or reverts: it writes nothing
	if (sinceCopy?.every(movesOnly)) {
		return true;
	}
	const MLOAD = '51';
	const MSTORE = '52'; // it writes what it reverts with
	const SUB = '03'; // solc's own: the end of what it wrote, less its start
	const isFreePointer = (i: number) => row[i - 1] === '6040' || (row[i - 2] === '6040' && row[i - 1] === '80');
	return !row.includes(SUB) && !row.includes(MSTORE) && row.some((op, i) => op === MLOAD && !isFreePointer(i));
}

/** 1 to 0x11, and 0x100. An L2 may have more, and is not what is explained here. */
const isPrecompile = (address: Hex | undefined) => /^0x0{37}(?:0(?!00)[01][0-9a-f]|100)$/i.test(address ?? '');

/**
 * Whether `frame` failed because `child`, its last call, did. It can also have ignored that failure and then have
 * failed by itself with the same data (an error, a message, a panic), so it takes code that passes data on.
 */
function failedBecauseOf(frame: Frame, child: Frame, failsByItself: (frame: Frame) => boolean): boolean {
	if (child.failure === undefined || frame.failure !== 'revert' || child.dataDropped || frame.dataDropped) {
		return false;
	}
	if (child.output !== frame.output) {
		return false;
	}
	// Empty data is everywhere, so it takes the code that passes a failure on.
	return (
		PASSES_ON.test(codeToItsEnd(frame)) ||
		(child.output !== '0x' && !failsByItself(frame) && revertsWithGivenData(frame))
	);
}

type Step = {frame: Frame; index: number};

/** The frames the failure came up through, the call itself first. */
function failurePath(frames: readonly Frame[], failsByItself: (frame: Frame) => boolean): Step[] {
	const path: Step[] = [{frame: frames[0], index: 0}];
	for (;;) {
		const {frame, index} = path[path.length - 1];
		const child = lastCallOf(frames, index);
		if (!child || !failedBecauseOf(frame, child.frame, failsByItself)) {
			return path;
		}
		path.push(child);
	}
}

function lastCallOf(frames: readonly Frame[], index: number): Step | undefined {
	let found: Step | undefined;
	for (let i = index + 1; i < frames.length && frames[i].depth > frames[index].depth; i++) {
		if (frames[i].depth === frames[index].depth + 1) {
			found = {frame: frames[i], index: i};
		}
	}
	return found;
}

/** What failed without words, said from facts alone: `undefined` rather than a guess. */
function reasonOf(
	step: Step,
	frames: readonly Frame[],
	contract: SolidityContract | undefined,
	last: Located | undefined,
	name: string,
	nameAt: (address: Hex | undefined) => string,
): string | undefined {
	const {frame} = step;
	const called = contract && calledFunction(contract, frame);
	const what = called ? `${name}.${called}` : name;
	switch (frame.failure) {
		case 'out-of-gas':
			return `${what} ran out of gas: it had ${frame.gasLimit}`;
		case 'insufficient-balance':
			return `${nameAt(frame.to)} was to be sent ${frame.value} wei, more than its caller has`;
		case 'call-too-deep':
			return 'more than 1024 calls inside one another';
		case 'invalid':
			return `${what} reached an INVALID instruction (an assert before Solidity 0.8, or inline assembly)`;
		case 'unknown-opcode':
			return `${what} has an instruction this chain's hardfork does not know: it may be compiled for a later one`;
		case 'static-call-violation':
			return `${what} tried to change the state, inside a call that must not (from a view function, or a staticcall)`;
		case 'code-rejected':
			return `the code of ${name} was refused: it is over the size limit, or starts with 0xef`;
		case 'create-collision':
			return `there is a contract already at the address ${name} was to be created at`;
		case 'revert':
			break;
		default:
			return undefined;
	}
	const code = codeToItsEnd(frame);
	const isRefused = contract
		? called !== undefined && !contract.payable.has(isNamed(called) ? called : (selectorOf(frame) ?? called))
		: REFUSES_VALUE.test(code);
	if (frame.value > 0n && frame.kind !== 'DELEGATECALL' && isRefused) {
		return `${what} is not payable, and was sent ${frame.value} wei`;
	}
	const child = lastCallOf(frames, step.index)?.frame;
	if (contract && !called && !last?.fn) {
		if (frame.input === '0x') {
			return `${name} has no receive or fallback function, and was called without data`;
		}
		return selectorOf(frame)
			? `${name} has no function 0x${selectorOf(frame)}, and no fallback`
			: `${name} was called with less than the 4 bytes of a function, and has no fallback`;
	}
	if (NEEDS_CODE.test(code)) {
		return 'a contract was called at an address that has no code';
	}
	if (
		contract &&
		child &&
		child.failure === undefined &&
		child.lastPc === undefined &&
		child.output === '0x' &&
		!child.kind.startsWith('CREATE') &&
		child.input !== '0x' &&
		!isPrecompile(child.codeAddress) &&
		// `abi.decode` has the same check, of data that comes from anywhere
		last &&
		!last.isWhole &&
		isCallExpression(textAt(last)) &&
		(NEEDS_VALUE.test(code) || contract.compiledWith === 'no-optimizer')
	) {
		return `${nameAt(child.codeAddress)} was called and has no code, so it returned nothing where a value was expected`;
	}
	if (contract?.compiledWith === 'no-optimizer') {
		const text = textAt(last);
		if (text !== undefined && /^require\b/.test(text)) {
			return 'a require without a message';
		}
		if (text !== undefined && /^revert\b/.test(text)) {
			return 'a revert without a reason';
		}
	}
	return undefined;
}

/**
 * A failure of the user's own, and not of a call: `require(...)`, `revert(...)`, `assert(...)`. The `revert` of
 * inline assembly has two arguments, and is how a library passes on what a call failed with.
 */
function isStatement(text: string | undefined): boolean {
	if (text === undefined || !/^(require|revert|assert)\b/.test(text)) {
		return false;
	}
	let depth = 0;
	const isTwo = [...text.replace(/"[^"]*"|'[^']*'/g, '')].some((c) => {
		depth += c === '(' ? 1 : c === ')' ? -1 : 0;
		return c === ',' && depth === 1;
	});
	return !(text.startsWith('revert') && isTwo);
}

/** `token.balanceOf(account)`, and nothing the compiler has a meaning of its own for. */
const isCallExpression = (text: string | undefined) =>
	text !== undefined && /\)$/.test(text) && !/^(require|revert|assert|abi)\b/.test(text);

const isNamed = (called: string) => ['constructor', 'receive', 'fallback'].includes(called);

const textAt = (located: Located | undefined) => located && sourceAt(located.source, located.entry);

// ------------------------------------------------------------------------------------------------
// The answer
// ------------------------------------------------------------------------------------------------

export type SolidityFailure = {
	/** Only for a failure that came with no data: there is nothing else to say why. One line. */
	reason?: string;
	/** Innermost first. */
	places: SolidityPlace[];
};

export type ExplainOptions = {
	/** Without it, contracts are named by `nameOf` and have no line. */
	build?: SolidityBuild;
	/** The name of what is at an address, for a contract that is not in the build. */
	nameOf?(address: Hex): string | undefined;
};

/** Says where, and why when nothing else does, a call failed. `undefined` when it did not. */
export function explainFailure(trace: FailureTrace, options: ExplainOptions = {}): SolidityFailure | undefined {
	const {build, nameOf} = options;
	const frames = withCodes(trace);
	if (frames[0]?.failure === undefined) {
		return undefined;
	}
	const nameAt = (address: Hex | undefined) => (address && nameOf?.(address)) ?? address ?? 'the new contract';
	const places: SolidityPlace[] = [];
	const add = (place: SolidityPlace) => {
		const inner = places.at(-1);
		if (inner && inner.name === place.name && inner.file === place.file && inner.line === place.line) {
			inner.times += place.times;
		} else {
			places.push({...place});
		}
	};
	const path = failurePath(frames, (frame) => {
		const contract = recognise(build, frame);
		const last = contract && placesOf(contract, frame).last;
		return last !== undefined && (errorRaisedAt(contract!, frame, last) !== undefined || isStatement(textAt(last)));
	});
	let reason: string | undefined;
	for (const step of path.slice().reverse()) {
		const {frame} = step;
		const contract = recognise(build, frame);
		const name = contract?.name ?? nameAt(frame.codeAddress ?? frame.to);
		const located = contract && placesOf(contract, frame);
		if (step === path[path.length - 1] && frames[0].output === '0x' && !frames[0].dataDropped) {
			reason = reasonOf(step, frames, contract, located?.last, name, nameAt);
		}
		if (frame.failure === 'insufficient-balance' || frame.failure === 'call-too-deep') {
			continue; // it never ran: the place is its caller's
		}
		for (const place of located?.places ?? [{name, isApproximate: false, times: 1}]) {
			add(place);
		}
	}
	return {...(reason && {reason}), places};
}

/** More places than this are cut in the middle: a recursion between two functions is not a line per call. */
const MOST_LINES = 24;

/**
 * The places as lines of a stack trace, without indentation: `at Vault.take (src/Vault.sol:18:9)`. With the
 * column, as JavaScript has it: vitest leaves out a line without one.
 */
export function formatPlaces(places: readonly SolidityPlace[]): string[] {
	const lines = places.map(({name, file, line, column, isApproximate, times}) => {
		const where = file ? ` (${file}${line === undefined ? '' : `:${line}:${column}`})` : '';
		const more = times > 1 ? `, ${times} times` : '';
		return `at ${name}${where}${isApproximate && file ? ', approximately' : ''}${more}`;
	});
	return lines.length <= MOST_LINES
		? lines
		: [...lines.slice(0, MOST_LINES / 2), `... ${lines.length - MOST_LINES} more ...`, ...lines.slice(-MOST_LINES / 2)];
}
