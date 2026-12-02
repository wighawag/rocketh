import {describe, it, expect, afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Command, Option} from 'commander';
import {
	applyPackageJsonOptions,
	collect,
	commandLineArguments,
	readArtifactsArguments,
	recordArtifactsArguments,
	regenerateCommand,
} from '../src/project-options.js';

/**
 * A project keeps the options it always gives `rocketh-forge` in its package.json, under
 * "rocketh-forge", and the command a stale fixture asks to run repeats the options the generation
 * was given on the command line, so running it as written regenerates the same thing.
 */
function solidityCommand(): Command {
	const command = new Command('solidity')
		.exitOverride()
		.option('--root <folder>', 'root')
		.option('--output <folder>', 'output', 'generated/solidity')
		.option('-e, --environments <names>', 'environments', collect)
		.option('--solc <version>', 'solc')
		.option('--no-fixture', 'no fixture')
		.option('--verbose', 'verbose')
		.option('--log-level <level>', 'log level')
		.addOption(new Option('--mode <mode>', 'mode').choices(['javascript', 'typescript']).default('javascript'))
		.action(() => {});
	return command;
}

describe('@rocketh/forge - project options', () => {
	let tmp: string | undefined;
	afterEach(() => {
		if (tmp) {
			fs.rmSync(tmp, {recursive: true, force: true});
			tmp = undefined;
		}
	});

	function project(options: unknown): string {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-options-'));
		fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({name: 'p', 'rocketh-forge': options}));
		return tmp;
	}

	it("takes a command's options from package.json, the command line winning", () => {
		const root = project({solidity: {mode: 'typescript', solc: '0.8.28', fixture: false, environments: 'a, b'}});
		const command = solidityCommand();
		command.parse(['--solc', '0.8.30'], {from: 'user'});
		applyPackageJsonOptions(command, root);
		expect(command.opts()).toMatchObject({
			mode: 'typescript',
			solc: '0.8.30',
			fixture: false,
			environments: ['a', 'b'],
			output: 'generated/solidity',
		});
	});

	it('refuses an unknown option, a wrong value, and the root (package.json is found through it)', () => {
		const apply = (options: unknown) => {
			const command = solidityCommand();
			command.parse([], {from: 'user'});
			applyPackageJsonOptions(command, project(options));
		};
		expect(() => apply({solidity: {mod: 'typescript'}})).toThrow(
			`package.json's "rocketh-forge.solidity" has no option "mod"; it has output, environments, solc, fixture, verbose, logLevel, mode`,
		);
		expect(() => apply({solidity: {root: '..'}})).toThrow('has no option "root"');
		expect(() => apply({solidity: {mode: 'ts'}})).toThrow('.mode must be one of javascript, typescript, not "ts"');
		expect(() => apply({solidity: {fixture: 'no'}})).toThrow('.fixture must be true or false');
		expect(() => apply({solidity: []})).toThrow('"rocketh-forge.solidity" must be an object of options');
	});

	it('repeats the command-line options that change what is generated, quoted for a shell', () => {
		const command = solidityCommand();
		command.parse(['--mode', 'typescript', '-e', 'a,b', '--no-fixture', '--verbose', '--output', 'my out'], {
			from: 'user',
		});
		const solidity = commandLineArguments(command);
		expect(solidity).toEqual(['--output', 'my out', '--environments', 'a,b', '--no-fixture', '--mode', 'typescript']);
		expect(regenerateCommand({artifacts: ['--mode', 'typescript'], solidity})).toBe(
			"forge build --skip test --skip script && rocketh-forge artifacts --mode typescript && rocketh-forge solidity --output 'my out' --environments a,b --no-fixture --mode typescript",
		);
		expect(regenerateCommand({artifacts: [], solidity: []})).toBe(
			'forge build --skip test --skip script && rocketh-forge artifacts && rocketh-forge solidity',
		);
	});

	it("records the artifacts command's arguments in forge's cache, for the solidity command to repeat", () => {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-options-'));
		const config = {root: tmp, cache: 'cache'};
		expect(readArtifactsArguments(config)).toEqual([]);
		recordArtifactsArguments(config, ['--mode', 'typescript']);
		expect(readArtifactsArguments(config)).toEqual(['--mode', 'typescript']);
	});
});
