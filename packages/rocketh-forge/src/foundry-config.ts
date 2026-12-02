import fs from 'node:fs';
import path from 'node:path';

/**
 * The parts of a project's `foundry.toml` rocketh reads: where forge finds the sources, where it
 * writes what it compiles, where its dependencies live, and the solc version it pins. The ACTIVE
 * profile is read (`FOUNDRY_PROFILE`, else `default`); as in forge, a profile other than the default
 * inherits what it does not set from the default profile, and forge's own defaults fill the rest.
 */
export type FoundryConfig = {
	/** The project root: the folder holding `foundry.toml`. Absolute. */
	root: string;
	/** The profile read (`FOUNDRY_PROFILE`, else `default`). */
	profile: string;
	/** forge's `src`, relative to the root (default `src`). */
	src: string;
	/** forge's `out`, relative to the root (default `out`). */
	out: string;
	/** forge's `test`, relative to the root (default `test`). */
	test: string;
	/** forge's `script`, relative to the root (default `script`). */
	script: string;
	/** forge's `cache_path`, relative to the root (default `cache`). */
	cache: string;
	/** forge's `libs`, relative to the root (default `["lib"]`). */
	libs: string[];
	/**
	 * The solc version forge compiles everything with, when the profile pins one (`solc` or
	 * `solc_version`, as a version: a path to a compiler binary says nothing of its version).
	 */
	solc?: string;
	/** Whether a `foundry.toml` was found at all. */
	found: boolean;
	/** The raw text of `foundry.toml`, when found. */
	text?: string;
};

type TomlValue = string | number | boolean | TomlValue[];

/**
 * A deliberately small TOML reader: the `key = value` lines of one table, where a value is a
 * string, a number, a boolean or an array of those. It is enough for the handful of path settings
 * rocketh needs from `foundry.toml`, without a TOML dependency; anything it cannot read is skipped,
 * so an unusual line elsewhere in the file never stops generation.
 */
export function readTomlTable(text: string, table: string): Record<string, TomlValue> {
	const result: Record<string, TomlValue> = {};
	let current: string | undefined;
	const lines = text.split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		let line = stripComment(lines[i]).trim();
		if (line.length === 0) {
			continue;
		}
		const header = line.match(/^\[\s*([^\[\]]+?)\s*\]$/);
		if (header) {
			current = header[1].replace(/\s*\.\s*/g, '.');
			continue;
		}
		if (current !== table) {
			continue;
		}
		const assignment = line.match(/^([A-Za-z0-9_\-]+)\s*=\s*(.*)$/);
		if (!assignment) {
			continue;
		}
		let rawValue = assignment[2];
		// a multi-line array: keep reading until its brackets balance
		while (rawValue.startsWith('[') && !bracketsBalanced(rawValue) && i + 1 < lines.length) {
			i++;
			rawValue += ' ' + stripComment(lines[i]).trim();
		}
		const value = parseTomlValue(rawValue.trim());
		if (value !== undefined) {
			result[assignment[1]] = value;
		}
	}
	return result;
}

function stripComment(line: string): string {
	let inString: string | undefined;
	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (inString) {
			if (c === '\\' && inString === '"') {
				i++;
			} else if (c === inString) {
				inString = undefined;
			}
		} else if (c === '"' || c === "'") {
			inString = c;
		} else if (c === '#') {
			return line.slice(0, i);
		}
	}
	return line;
}

function bracketsBalanced(value: string): boolean {
	let depth = 0;
	let inString: string | undefined;
	for (let i = 0; i < value.length; i++) {
		const c = value[i];
		if (inString) {
			if (c === '\\' && inString === '"') {
				i++;
			} else if (c === inString) {
				inString = undefined;
			}
		} else if (c === '"' || c === "'") {
			inString = c;
		} else if (c === '[') {
			depth++;
		} else if (c === ']') {
			depth--;
		}
	}
	return depth === 0;
}

function parseTomlValue(raw: string): TomlValue | undefined {
	if (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) {
		return JSON.parse(raw);
	}
	if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
		return raw.slice(1, -1);
	}
	if (raw === 'true' || raw === 'false') {
		return raw === 'true';
	}
	if (/^-?[0-9_]+(\.[0-9_]+)?$/.test(raw)) {
		return Number(raw.replace(/_/g, ''));
	}
	if (raw.startsWith('[') && raw.endsWith(']')) {
		const inner = raw.slice(1, -1);
		const items: TomlValue[] = [];
		let depth = 0;
		let inString: string | undefined;
		let start = 0;
		for (let i = 0; i <= inner.length; i++) {
			const c = inner[i];
			if (i === inner.length || (c === ',' && depth === 0 && !inString)) {
				const item = inner.slice(start, i).trim();
				if (item.length > 0) {
					const parsed = parseTomlValue(item);
					if (parsed === undefined) {
						return undefined;
					}
					items.push(parsed);
				}
				start = i + 1;
				continue;
			}
			if (inString) {
				if (c === '\\' && inString === '"') {
					i++;
				} else if (c === inString) {
					inString = undefined;
				}
			} else if (c === '"' || c === "'") {
				inString = c;
			} else if (c === '[' || c === '{') {
				depth++;
			} else if (c === ']' || c === '}') {
				depth--;
			}
		}
		return items;
	}
	return undefined;
}

function asString(value: TomlValue | undefined): string | undefined {
	return typeof value === 'string' ? value : undefined;
}

function normalize(relativePath: string): string {
	const normalized = path.posix.normalize(relativePath.replace(/\\/g, '/')).replace(/\/$/, '');
	return normalized.startsWith('./') ? normalized.slice(2) : normalized;
}

function asVersion(value: TomlValue | undefined): string | undefined {
	return typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value.trim()) ? value.trim() : undefined;
}

/**
 * Read `<root>/foundry.toml` (its `profile`, by default the active one: `FOUNDRY_PROFILE`, else
 * `default`), falling back to the default profile and then to forge's defaults for every setting it
 * does not give, and for all of them when there is no `foundry.toml`.
 */
export function readFoundryConfig(
	root: string = process.cwd(),
	profile: string = process.env.FOUNDRY_PROFILE || 'default',
): FoundryConfig {
	const absoluteRoot = path.resolve(root);
	const filepath = path.join(absoluteRoot, 'foundry.toml');
	let text: string | undefined;
	try {
		text = fs.readFileSync(filepath, 'utf8');
	} catch {
		text = undefined;
	}
	const defaults = text ? readTomlTable(text, 'profile.default') : {};
	const table = text && profile !== 'default' ? {...defaults, ...readTomlTable(text, `profile.${profile}`)} : defaults;
	const libs = Array.isArray(table.libs)
		? table.libs.filter((v): v is string => typeof v === 'string').map(normalize)
		: ['lib'];
	return {
		root: absoluteRoot,
		profile,
		src: normalize(asString(table.src) ?? asString(table.contracts) ?? 'src'),
		out: normalize(asString(table.out) ?? 'out'),
		test: normalize(asString(table.test) ?? 'test'),
		script: normalize(asString(table.script) ?? 'script'),
		libs,
		cache: normalize(asString(table.cache_path) ?? 'cache'),
		solc: asVersion(table.solc_version ?? table.solc),
		found: text !== undefined,
		text,
	};
}
