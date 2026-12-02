/**
 * Mapping a deployment name (or an ABI name) to a valid Solidity identifier, predictably.
 *
 * The rule, in order: every character that is not a letter, a digit, `_` or `$` becomes `_`; a
 * name starting with a digit gets a leading `_`; a name that is a Solidity keyword, a reserved
 * word, an elementary type name or one of the names the generated code already uses gets a
 * trailing `_`; a name starting with a reserved prefix (one the generated code keeps for itself,
 * as `deploy_`) gets a leading `_`. Two names mapping to the same identifier is an error naming both
 * (`assignIdentifiers`), never a silent drop.
 */

const KEYWORDS = new Set([
	// keywords
	'abstract',
	'address',
	'anonymous',
	'as',
	'assembly',
	'bool',
	'break',
	'bytes',
	'calldata',
	'catch',
	'constant',
	'constructor',
	'continue',
	'contract',
	'delete',
	'do',
	'else',
	'emit',
	'enum',
	'error',
	'event',
	'external',
	'fallback',
	'false',
	'fixed',
	'for',
	'function',
	'global',
	'hex',
	'if',
	'immutable',
	'import',
	'indexed',
	'interface',
	'internal',
	'is',
	'layout',
	'library',
	'mapping',
	'memory',
	'modifier',
	'new',
	'override',
	'payable',
	'pragma',
	'private',
	'public',
	'pure',
	'receive',
	'return',
	'returns',
	'revert',
	'storage',
	'string',
	'struct',
	'super',
	'this',
	'transient',
	'true',
	'try',
	'type',
	'ufixed',
	'unchecked',
	'unicode',
	'using',
	'view',
	'virtual',
	'while',
	// units
	'wei',
	'gwei',
	'ether',
	'seconds',
	'minutes',
	'hours',
	'days',
	'weeks',
	'years',
	// reserved for future use
	'after',
	'alias',
	'apply',
	'auto',
	'byte',
	'case',
	'copyof',
	'default',
	'define',
	'final',
	'implements',
	'in',
	'inline',
	'let',
	'macro',
	'match',
	'mutable',
	'null',
	'of',
	'partial',
	'promise',
	'reference',
	'relocatable',
	'sealed',
	'sizeof',
	'static',
	'supports',
	'switch',
	'typedef',
	'typeof',
	'var',
	// global builtins a declaration should not shadow
	'abi',
	'block',
	'msg',
	'tx',
	'now',
	'assert',
	'require',
	'keccak256',
	'sha256',
	'ripemd160',
	'ecrecover',
	'addmod',
	'mulmod',
	'selfdestruct',
	'gasleft',
	'blockhash',
	'blobhash',
	'_',
]);

const ELEMENTARY =
	/^(u?int(8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)?|bytes([1-9]|[12][0-9]|3[0-2])|u?fixed[0-9x]*)$/;

export function isReservedSolidityWord(name: string): boolean {
	return KEYWORDS.has(name) || ELEMENTARY.test(name);
}

/**
 * The Solidity identifier for `name`. `reserved` adds names to avoid besides the language's own
 * (the names the generated code declares itself), and `reservedPrefixes` the prefixes to avoid.
 */
export function toSolidityIdentifier(
	name: string,
	reserved: ReadonlySet<string> = new Set(),
	reservedPrefixes: readonly string[] = [],
): string {
	let identifier = name.replace(/[^A-Za-z0-9_$]/g, '_');
	if (identifier.length === 0) {
		identifier = '_';
	}
	if (/^[0-9]/.test(identifier)) {
		identifier = `_${identifier}`;
	}
	if (isReservedSolidityWord(identifier) || reserved.has(identifier)) {
		identifier = `${identifier}_`;
	}
	if (reservedPrefixes.some((prefix) => identifier.startsWith(prefix) && identifier.length > prefix.length)) {
		identifier = `_${identifier}`;
	}
	return identifier;
}

/**
 * The identifier of every name, refusing two names that map to the same one. The error names both,
 * so the user can rename one of the deployments.
 */
export function assignIdentifiers(
	names: readonly string[],
	reserved: ReadonlySet<string> = new Set(),
	reservedPrefixes: readonly string[] = [],
): Map<string, string> {
	const result = new Map<string, string>();
	const owner = new Map<string, string>();
	for (const name of names) {
		const identifier = toSolidityIdentifier(name, reserved, reservedPrefixes);
		const existing = owner.get(identifier);
		if (existing !== undefined && existing !== name) {
			throw new Error(
				`the deployments "${existing}" and "${name}" both map to the Solidity identifier "${identifier}"; rename one of them`,
			);
		}
		owner.set(identifier, name);
		result.set(name, identifier);
	}
	return result;
}
