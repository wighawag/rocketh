/**
 * A Solidity interface from an ABI.
 *
 * Used where a deployment has no single Solidity type to return: a diamond, whose ABI is the merge
 * of its facets (the merged ABI is already in its deployment record, ADR 0015), and a deployment
 * whose contract is not part of the forge build (a proxy from hardhat-deploy's bundled artifacts,
 * for instance). The interface declares every function, event and error of the ABI, and a struct
 * for every tuple, named after the struct's `internalType` when the ABI carries it.
 */
import {toSolidityIdentifier} from './identifiers.js';

export type AbiParameterLike = {
	name?: string;
	type: string;
	internalType?: string;
	indexed?: boolean;
	components?: readonly AbiParameterLike[];
};

export type AbiItemLike = {
	type: string;
	name?: string;
	inputs?: readonly AbiParameterLike[];
	outputs?: readonly AbiParameterLike[];
	stateMutability?: string;
	anonymous?: boolean;
};

type StructDefinition = {name: string; key: string; members: string[]};

function canonicalType(param: AbiParameterLike): string {
	if (param.type.startsWith('tuple')) {
		const suffix = param.type.slice('tuple'.length);
		return `(${(param.components ?? []).map(canonicalType).join(',')})${suffix}`;
	}
	return param.type;
}

/** The canonical signature of an ABI item, `name(type1,type2)`, used to dedupe overloads. */
export function abiItemSignature(item: AbiItemLike): string {
	return `${item.type}:${item.name ?? ''}(${(item.inputs ?? []).map(canonicalType).join(',')})`;
}

function structNameFromInternalType(internalType: string | undefined): string | undefined {
	if (!internalType || !internalType.startsWith('struct ')) {
		return undefined;
	}
	const qualified = internalType.slice('struct '.length).replace(/(\[[0-9]*\])+$/, '');
	const last = qualified.split('.').pop();
	return last && last.length > 0 ? last : undefined;
}

type StructRegistry = {
	readonly structs: StructDefinition[];
	typeOf(param: AbiParameterLike): string;
};

function createStructRegistry(reserved: ReadonlySet<string>): StructRegistry {
	const structs: StructDefinition[] = [];
	const byKey = new Map<string, string>();
	const usedNames = new Set<string>();

	function nameFor(param: AbiParameterLike): string {
		const components = param.components ?? [];
		const members = components.map((c, i) => {
			const memberName = toSolidityIdentifier(c.name && c.name.length > 0 ? c.name : `field${i}`);
			return `${typeOf(c)} ${memberName};`;
		});
		const preferred = structNameFromInternalType(param.internalType);
		const key = `${preferred ?? ''}|${members.join(' ')}`;
		const known = byKey.get(key);
		if (known) {
			return known;
		}
		const base = toSolidityIdentifier(preferred ?? 'Tuple', reserved);
		let name = base;
		let counter = 1;
		while (usedNames.has(name)) {
			counter++;
			name = `${base}${counter}`;
		}
		usedNames.add(name);
		byKey.set(key, name);
		structs.push({name, key, members});
		return name;
	}

	function typeOf(param: AbiParameterLike): string {
		if (param.type.startsWith('tuple')) {
			const suffix = param.type.slice('tuple'.length);
			return `${nameFor(param)}${suffix}`;
		}
		if (param.type === 'function') {
			// an external function reference: 20 bytes of address and a 4-byte selector
			return 'bytes24';
		}
		return param.type;
	}

	return {structs, typeOf};
}

function isReferenceType(param: AbiParameterLike): boolean {
	return (
		param.type === 'string' ||
		param.type === 'bytes' ||
		param.type.endsWith(']') ||
		param.type.startsWith('tuple')
	);
}

function parameterList(
	params: readonly AbiParameterLike[],
	registry: StructRegistry,
	location: 'calldata' | 'memory' | undefined,
	withIndexed: boolean,
): string {
	const used = new Set<string>();
	return params
		.map((param, i) => {
			const parts = [registry.typeOf(param)];
			if (location && isReferenceType(param)) {
				parts.push(location);
			}
			if (withIndexed && param.indexed) {
				parts.push('indexed');
			}
			if (param.name && param.name.length > 0) {
				let name = toSolidityIdentifier(param.name);
				while (used.has(name)) {
					name = `${name}_${i}`;
				}
				used.add(name);
				parts.push(name);
			}
			return parts.join(' ');
		})
		.join(', ');
}

/**
 * The source of `interface <name> { ... }` for `abi`. Duplicate entries (the same function, event
 * or error listed twice, as a merge of facets can) are declared once.
 */
export function abiToSolidityInterface(name: string, abi: readonly unknown[], indent: string = '\t'): string {
	const registry = createStructRegistry(new Set([name]));
	const seen = new Set<string>();
	const declarations: string[] = [];
	for (const raw of abi as readonly AbiItemLike[]) {
		if (!raw || typeof raw !== 'object') {
			continue;
		}
		if (raw.type !== 'function' && raw.type !== 'event' && raw.type !== 'error') {
			continue;
		}
		const signature = abiItemSignature(raw);
		if (seen.has(signature)) {
			continue;
		}
		seen.add(signature);
		const itemName = toSolidityIdentifier(raw.name ?? '');
		const inputs = raw.inputs ?? [];
		if (raw.type === 'function') {
			const mutability =
				raw.stateMutability === 'view' || raw.stateMutability === 'pure' || raw.stateMutability === 'payable'
					? ` ${raw.stateMutability}`
					: '';
			const outputs = raw.outputs ?? [];
			const returns =
				outputs.length > 0 ? ` returns (${parameterList(outputs, registry, 'memory', false)})` : '';
			declarations.push(
				`function ${itemName}(${parameterList(inputs, registry, 'calldata', false)}) external${mutability}${returns};`,
			);
		} else if (raw.type === 'event') {
			declarations.push(
				`event ${itemName}(${parameterList(inputs, registry, undefined, true)})${raw.anonymous ? ' anonymous' : ''};`,
			);
		} else {
			declarations.push(`error ${itemName}(${parameterList(inputs, registry, undefined, false)});`);
		}
	}

	const lines: string[] = [`interface ${name} {`];
	for (const struct of registry.structs) {
		lines.push(`${indent}struct ${struct.name} {`);
		for (const member of struct.members) {
			lines.push(`${indent}${indent}${member}`);
		}
		lines.push(`${indent}}`);
		lines.push('');
	}
	for (const declaration of declarations) {
		lines.push(`${indent}${declaration}`);
	}
	if (lines[lines.length - 1] === '') {
		lines.pop();
	}
	lines.push('}');
	return lines.join('\n');
}
