/**
 * Project-level options for the `rocketh-forge` commands, and the command that regenerates what
 * they generated.
 *
 * A project puts the options it always passes in its `package.json`, under `"rocketh-forge"`, one
 * object per command, keyed by the option's name in camel case (`--mode` is `mode`, `--no-fixture`
 * is `"fixture": false`):
 *
 * ```json
 * {"rocketh-forge": {"artifacts": {"mode": "typescript"}, "solidity": {"solc": "0.8.28"}}}
 * ```
 *
 * An option given on the command line wins over the same one in `package.json`. `foundry.toml` is
 * not used for this: forge warns about any table it does not know.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {Command, Option} from 'commander';
import type {FoundryConfig} from './foundry-config.js';

/** The argument parser of a repeatable option: each value may itself be a comma-separated list. */
export function collect(value: string, previous: string[] | undefined): string[] {
	return [
		...(previous ?? []),
		...value
			.split(',')
			.map((v) => v.trim())
			.filter((v) => v.length > 0),
	];
}

/** The key of `package.json` holding the options. */
export const PACKAGE_JSON_KEY = 'rocketh-forge';

/** Options that change what is printed, not what is generated: left out of the regenerate command. */
const OUTPUT_ONLY_OPTIONS: ReadonlySet<string> = new Set(['logLevel', 'verbose']);

/** Options that cannot be set in `package.json`, which is itself found through them. */
const COMMAND_LINE_ONLY_OPTIONS: ReadonlySet<string> = new Set(['root']);

/** The options `<root>/package.json` sets for `commandName`, or `{}`. */
export function readPackageJsonOptions(root: string, commandName: string): Record<string, unknown> {
	let packageJson: unknown;
	try {
		packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
	} catch {
		return {};
	}
	const all = (packageJson as Record<string, unknown> | null)?.[PACKAGE_JSON_KEY];
	if (all === undefined) {
		return {};
	}
	if (!isObject(all)) {
		throw new Error(`package.json's "${PACKAGE_JSON_KEY}" must be an object, with one object per command`);
	}
	const forCommand = all[commandName];
	if (forCommand === undefined) {
		return {};
	}
	if (!isObject(forCommand)) {
		throw new Error(`package.json's "${PACKAGE_JSON_KEY}.${commandName}" must be an object of options`);
	}
	return forCommand;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionValue(option: Option, key: string, value: unknown, where: string): unknown {
	if (option.isBoolean() || option.negate) {
		if (typeof value !== 'boolean') {
			throw new Error(`${where}.${key} must be true or false`);
		}
		return value;
	}
	// a repeatable option (`--sources`, `--environments`) takes a list
	if (option.parseArg === collect) {
		const list = typeof value === 'string' ? value.split(',').map((v) => v.trim()) : value;
		if (!Array.isArray(list) || list.some((v) => typeof v !== 'string')) {
			throw new Error(`${where}.${key} must be a list of strings`);
		}
		return list.filter((v: string) => v.length > 0);
	}
	if (typeof value !== 'string') {
		throw new Error(`${where}.${key} must be a string`);
	}
	if (option.argChoices && !option.argChoices.includes(value)) {
		throw new Error(`${where}.${key} must be one of ${option.argChoices.join(', ')}, not "${value}"`);
	}
	return value;
}

/**
 * Sets on `command` the options `<root>/package.json` gives it, except those given on the command
 * line (or in the environment), which win.
 */
export function applyPackageJsonOptions(command: Command, root: string): void {
	const where = `package.json's "${PACKAGE_JSON_KEY}.${command.name()}"`;
	const options = readPackageJsonOptions(root, command.name());
	for (const [key, value] of Object.entries(options)) {
		const option = command.options.find((o) => o.attributeName() === key);
		if (!option || COMMAND_LINE_ONLY_OPTIONS.has(key)) {
			const known = command.options
				.map((o) => o.attributeName())
				.filter((k) => !COMMAND_LINE_ONLY_OPTIONS.has(k) && k !== 'help');
			throw new Error(`${where} has no option "${key}"; it has ${known.join(', ')}`);
		}
		const source = command.getOptionValueSource(key);
		if (source === 'cli' || source === 'env') {
			continue;
		}
		command.setOptionValueWithSource(key, optionValue(option, key, value, where), 'config');
	}
}

function shellQuote(argument: string): string {
	return /^[A-Za-z0-9_\-.,/:=@+]+$/.test(argument) ? argument : `'${argument.replace(/'/g, `'\\''`)}'`;
}

/**
 * The command-line arguments `command` was given that change what it generates, in a form that
 * gives it the same options again (`--mode typescript`, `--no-fixture`). Options from `package.json`
 * are not repeated: the command reads them again.
 */
export function commandLineArguments(command: Command): string[] {
	const values = command.opts();
	const result: string[] = [];
	for (const option of command.options) {
		const key = option.attributeName();
		if (OUTPUT_ONLY_OPTIONS.has(key) || command.getOptionValueSource(key) !== 'cli') {
			continue;
		}
		const value = values[key];
		const flag = option.long ?? option.short;
		if (!flag) {
			continue;
		}
		if (option.negate || option.isBoolean()) {
			result.push(flag);
		} else {
			result.push(flag, Array.isArray(value) ? value.join(',') : String(value));
		}
	}
	return result;
}

/** Where `rocketh-forge artifacts` records its arguments, for the regenerate command: in forge's cache. */
function argumentsRecordPath(config: Pick<FoundryConfig, 'root' | 'cache'>): string {
	return path.join(config.root, config.cache, 'rocketh-forge.json');
}

/** Records the arguments `rocketh-forge artifacts` was given (`commandLineArguments`). */
export function recordArtifactsArguments(config: Pick<FoundryConfig, 'root' | 'cache'>, args: string[]): void {
	const file = argumentsRecordPath(config);
	fs.mkdirSync(path.dirname(file), {recursive: true});
	fs.writeFileSync(file, JSON.stringify({artifacts: args}, null, 2) + '\n');
}

/** The arguments `rocketh-forge artifacts` was last given, `[]` when not recorded. */
export function readArtifactsArguments(config: Pick<FoundryConfig, 'root' | 'cache'>): string[] {
	try {
		const recorded = JSON.parse(fs.readFileSync(argumentsRecordPath(config), 'utf8'))?.artifacts;
		return Array.isArray(recorded) && recorded.every((a) => typeof a === 'string') ? recorded : [];
	} catch {
		return [];
	}
}

/** The command that regenerates the typed artifacts and the Solidity, with the arguments they were given. */
export function regenerateCommand(args: {artifacts: readonly string[]; solidity: readonly string[]}): string {
	const command = (name: string, list: readonly string[]) =>
		[`rocketh-forge ${name}`, ...list.map(shellQuote)].join(' ');
	return `forge build --skip test --skip script && ${command('artifacts', args.artifacts)} && ${command(
		'solidity',
		args.solidity,
	)}`;
}
