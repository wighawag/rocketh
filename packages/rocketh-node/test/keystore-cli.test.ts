/**
 * `rocketh keystore set|list|delete|path`: Hardhat's keystore, filled without Hardhat. The commands start
 * from argv, as the `rocketh` command does, with only the human at the terminal faked, and every
 * assertion on a stored secret reads it back as a deploy run does.
 *
 * Hardhat reading what these commands wrote is tested in hardhat-deploy, which has its plugin installed;
 * here the keystores Hardhat wrote are the files of `support/hardhat-config-folder.ts`.
 */
import {spawnSync} from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {PromptExecutor, SecretPromptRequest, TextPromptAnswer} from '@rocketh/core/types';
import {createConfigurationVariableResolver} from '../src/environment/configuration-variables.js';
import {createNodePromptExecutor} from '../src/environment/prompt.js';
import {runKeystoreCLI} from '../src/keystore-cli.js';
import {
	FIXTURE_PASSWORD,
	stateOfRealKeystores,
	useTemporaryHardhatConfig,
	type TemporaryHardhatConfig,
} from './support/hardhat-config-folder.js';
import {useTypedTerminal} from './support/typed-terminal.js';

// A keystore's password is stretched slowly, on purpose, and a busy machine makes it slower.
vi.setConfig({testTimeout: 30_000});

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const KEY_1 = '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';
const PASSWORD = 'my own password';

const realKeystoresBefore = stateOfRealKeystores();
let config: TemporaryHardhatConfig;
let production: string;
let development: string;

beforeEach(() => {
	config = useTemporaryHardhatConfig();
	production = path.join(config.folder, 'keystore.json');
	development = path.join(config.folder, 'dev.keystore.json');
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	config.remove();
});

type Answer = string | TextPromptAnswer | (() => string | Promise<string>);

/** A human at a terminal giving these answers, in order; with none, a run that has no terminal. */
function human(answers: Answer[]) {
	const asked: SecretPromptRequest[] = [];
	const executor: PromptExecutor = {prompt: async () => ({proceed: true}), exit() {}};
	if (answers.length > 0) {
		executor.promptSecret = async (request) => {
			asked.push(request);
			const answer = answers.shift();
			if (answer === undefined) throw new Error('asked once too many');
			if (typeof answer === 'function') return {value: await answer()};
			return typeof answer === 'string' ? {value: answer} : answer;
		};
	}
	return {executor, asked};
}

/** `rocketh keystore <argv>`. Nothing it says may hold an answer, whatever came of it. */
async function keystore(argv: string[], ...answers: Answer[]) {
	const typed = answers.filter((answer) => typeof answer === 'string' && answer.trim() !== '') as string[];
	const {executor, asked} = human([...answers]);
	const printed: string[] = [];
	const errors: string[] = [];
	const code = await runKeystoreCLI(argv, executor, {
		print: (message) => printed.push(message),
		error: (message) => errors.push(message),
	});
	const said = [...printed, ...errors, ...asked.map(({message}) => message)].join('\n');
	for (const secret of [...typed, FIXTURE_PASSWORD, TEST_MNEMONIC, KEY_1]) {
		expect(said).not.toContain(secret);
	}
	return {code, asked: asked.length, printed: printed.join('\n'), error: errors.join('\n')};
}

/** What a deploy run finds under a name, giving the password when it is asked for. */
function read(name: string, password = PASSWORD) {
	return createConfigurationVariableResolver(human([password]).executor)(name);
}

/** Everything in Hardhat's folder, byte for byte: a leftover file would show too. */
function filesOnDisk(): Record<string, string> {
	if (!fs.existsSync(config.folder)) return {};
	return Object.fromEntries(
		fs.readdirSync(config.folder).map((name) => [name, fs.readFileSync(path.join(config.folder, name), 'utf8')]),
	);
}

/** The error of a command that must change nothing on disk. */
async function refusalOf(argv: string[], ...answers: Answer[]): Promise<string> {
	const before = filesOnDisk();
	const {code, printed, error} = await keystore(argv, ...answers);
	expect(code).toBe(1);
	expect(printed).not.toMatch(/^Key/m);
	expect(filesOnDisk()).toEqual(before);
	return error;
}

describe('rocketh keystore set', () => {
	it('creates the production keystore, for a password typed twice, and stores a secret a deploy finds', async () => {
		const {code, printed, asked} = await keystore(['set', 'DEPLOYER_MNEMONIC'], PASSWORD, PASSWORD, TEST_MNEMONIC);
		expect({code, asked}).toEqual({code: 0, asked: 3});
		expect(printed).toContain('Key "DEPLOYER_MNEMONIC" set in the production keystore');
		expect(await read('DEPLOYER_MNEMONIC')).toBe(TEST_MNEMONIC);

		// one file, only the user's, with nothing of the secret in it
		expect(Object.keys(filesOnDisk())).toEqual(['keystore.json']);
		expect(filesOnDisk()['keystore.json']).not.toContain('junk');
		if (process.platform !== 'win32') {
			expect(fs.statSync(production).mode & 0o777).toBe(0o600);
		}
	});

	it('creates the development keystore asking for the secret only', async () => {
		const {code, asked} = await keystore(['set', 'DEPLOYER_KEY', '--dev'], KEY_1);
		expect({code, asked}).toEqual({code: 0, asked: 1});
		expect(Object.keys(filesOnDisk()).sort()).toEqual(['dev.keystore.json', 'hardhat.checksum']);
		expect(await createConfigurationVariableResolver(human([]).executor)('DEPLOYER_KEY')).toBe(KEY_1);
		if (process.platform !== 'win32') {
			// the password of the keystore is one of them
			for (const name of ['dev.keystore.json', 'hardhat.checksum']) {
				expect(fs.statSync(path.join(config.folder, name)).mode & 0o777, name).toBe(0o600);
			}
		}
	});

	it('takes the password however its characters were typed, as Hardhat does', async () => {
		/**
		 * NFKC: an accent typed on its own, and the letters a ligature or a full-width form stands for, are the
		 * same password. Another keyboard or system may give the other form.
		 */
		const composed = 'mot de passe \u00e9 \ufb01 \uff11';
		const typedApart = 'mot de passe e\u0301 fi 1';
		expect((await keystore(['set', 'A'], composed, composed, 'a secret')).code).toBe(0);
		expect(await read('A', typedApart)).toBe('a secret');
		expect((await keystore(['set', 'B'], typedApart, 'another secret')).code).toBe(0);
		expect(await read('B', composed)).toBe('another secret');
	});

	it('keeps the password of the development keystore that is already there', async () => {
		/** Hardhat writes it before it asks for the secret, so it can be there first. */
		config.install('hardhat.checksum');
		const before = filesOnDisk()['hardhat.checksum'];
		await keystore(['set', 'DEPLOYER_KEY', '--dev'], KEY_1);
		expect(filesOnDisk()['hardhat.checksum']).toBe(before);
		expect(await read('DEPLOYER_KEY')).toBe(KEY_1);
	});

	it.each([
		['production', [], [FIXTURE_PASSWORD]],
		['development', ['--dev'], []],
	])('adds to a %s keystore Hardhat wrote, and keeps every other secret', async (_, flags, firstAnswers) => {
		config.install();
		const file = flags.length > 0 ? development : production;
		const before = JSON.parse(fs.readFileSync(file, 'utf8'));
		const {code} = await keystore(['set', 'ADDED', ...flags], ...firstAnswers, 'another secret');
		expect(code).toBe(0);

		const {hmac, secrets, ...rest} = JSON.parse(fs.readFileSync(file, 'utf8'));
		const {hmac: hmacBefore, secrets: secretsBefore, ...restBefore} = before;
		expect(rest).toEqual(restBefore);
		expect(secrets).toEqual({...secretsBefore, ADDED: secrets.ADDED});
		expect(hmac).not.toBe(hmacBefore);
		expect(await read('ADDED', FIXTURE_PASSWORD)).toBe('another secret');
		expect(await read('DEPLOYER_MNEMONIC', FIXTURE_PASSWORD)).toBe(TEST_MNEMONIC);
		expect(await read('DEV_DEPLOYER_KEY')).toBe(KEY_1);
	});

	it('refuses a name that is already there, unless `--force` is given', async () => {
		config.install();
		expect(await refusalOf(['set', 'DEPLOYER_MNEMONIC'], FIXTURE_PASSWORD)).toMatch(
			/"DEPLOYER_MNEMONIC" already exists in the production keystore.*--force/,
		);
		const {code} = await keystore(['set', 'DEPLOYER_MNEMONIC', '--force'], FIXTURE_PASSWORD, 'replaced');
		expect(code).toBe(0);
		expect(await read('DEPLOYER_MNEMONIC', FIXTURE_PASSWORD)).toBe('replaced');
	});

	it('asks again for a password that is too short, or typed differently the second time', async () => {
		const {code, error} = await keystore(
			['set', 'A'],
			'short',
			'mistyped password',
			PASSWORD,
			PASSWORD,
			PASSWORD,
			'a secret',
		);
		expect(code).toBe(0);
		expect(error).toMatch(/at least 8 characters[\s\S]*not the same/);
		expect(await read('A')).toBe('a secret');
	});

	it('changes nothing when a prompt is cancelled or the secret is empty', async () => {
		const cancelled = {cancelled: true} as const;
		expect(await refusalOf(['set', 'A'], cancelled)).toMatch(/^Cancelled/m);
		expect(await refusalOf(['set', 'A'], PASSWORD, cancelled)).toMatch(/^Cancelled/m);
		expect(await refusalOf(['set', 'A'], PASSWORD, PASSWORD, cancelled)).toMatch(/^Cancelled/m);
		expect(await refusalOf(['set', 'A'], PASSWORD, PASSWORD, ' ')).toMatch(/empty/);
		expect(await refusalOf(['set', 'A', '--dev'], cancelled)).toMatch(/^Cancelled/m);
		expect(filesOnDisk()).toEqual({});
	});

	it('needs a terminal, and says so without waiting for one', async () => {
		config.install();
		for (const flags of [[], ['--dev']]) {
			expect(await refusalOf(['set', 'ADDED', ...flags])).toMatch(/needs a terminal/);
		}
	});
});

describe.runIf(process.platform !== 'win32')('a keystore that is a symbolic link', () => {
	/** Example: kept in a folder of configuration files that is backed up. Returns the file linked to. */
	function link(name: string, {target}: {target: string}) {
		const folder = path.join(path.dirname(config.folder), 'my-files');
		const file = path.join(folder, target);
		fs.mkdirSync(folder, {recursive: true});
		fs.mkdirSync(config.folder, {recursive: true});
		if (fs.existsSync(path.join(config.folder, name))) {
			fs.renameSync(path.join(config.folder, name), file);
		}
		fs.symlinkSync(path.relative(config.folder, file), path.join(config.folder, name));
		return file;
	}

	it('stays one: the file it points to is the one changed, in its own folder, in one step', async () => {
		config.install();
		const target = link('keystore.json', {target: 'secrets.json'});
		const rename = vi.spyOn(fs.promises, 'rename');

		expect((await keystore(['set', 'ADDED'], FIXTURE_PASSWORD, 'another secret')).code).toBe(0);
		expect((await keystore(['delete', 'IN_BOTH_KEYSTORES'], FIXTURE_PASSWORD)).code).toBe(0);

		expect(fs.lstatSync(production).isSymbolicLink()).toBe(true);
		expect(Object.keys(JSON.parse(fs.readFileSync(target, 'utf8')).secrets)).toEqual(['DEPLOYER_MNEMONIC', 'ADDED']);
		expect(await read('ADDED', FIXTURE_PASSWORD)).toBe('another secret');
		// written next to the target, since a rename from another file system would fail
		expect(rename.mock.calls.map(([from, to]) => [path.dirname(String(from)), to])).toEqual(
			Array(2).fill([fs.realpathSync(path.dirname(target)), fs.realpathSync(target)]),
		);
		expect(fs.readdirSync(path.dirname(target))).toEqual(['secrets.json']);
		expect(Object.keys(filesOnDisk()).sort()).toEqual(['dev.keystore.json', 'hardhat.checksum', 'keystore.json']);
	});

	it.each([
		{name: 'keystore.json', flags: []},
		{name: 'dev.keystore.json', flags: ['--dev']},
	])('is refused by every command when it points nowhere, before anything is asked ($name)', async ({name, flags}) => {
		const target = link(name, {target: 'gone.json'});
		for (const argv of [['set', 'A'], ['delete', 'A'], ['list']]) {
			const {code, error, asked} = await keystore([...argv, ...flags], PASSWORD, PASSWORD, 'a secret');
			expect({code, asked}).toEqual({code: 1, asked: 0});
			expect(error).toBe(`${path.join(config.folder, name)} is a symbolic link to a file that does not exist`);
		}
		expect(fs.readdirSync(path.dirname(target))).toEqual([]);
		expect(fs.readdirSync(config.folder)).toEqual([name]);
	});

	it('is refused by every command when it is the folder that points nowhere, before anything is asked', async () => {
		const target = path.join(path.dirname(config.folder), 'my-files');
		fs.mkdirSync(path.dirname(config.folder), {recursive: true});
		fs.rmSync(config.folder, {recursive: true, force: true});
		fs.symlinkSync(target, config.folder);
		for (const argv of [['set', 'A'], ['set', 'A', '--dev'], ['delete', 'A'], ['list']]) {
			const {code, error, asked} = await keystore(argv, PASSWORD, PASSWORD, 'a secret');
			expect({code, asked}).toEqual({code: 1, asked: 0});
			expect(error).toBe(`${config.folder} is a symbolic link to a folder that does not exist`);
		}
		expect(fs.existsSync(target)).toBe(false);

		// once it is there, an empty folder is where the first keystore goes
		fs.mkdirSync(target);
		expect((await keystore(['set', 'A'], PASSWORD, PASSWORD, 'a secret')).code).toBe(0);
		expect(fs.readdirSync(target)).toEqual(['keystore.json']);
	});
});

it.each([
	['an empty HOME', ''],
	['a relative HOME', 'home'],
])('refuses %s, which would put the keystore in the project', async (_what, home) => {
	const project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-keystore-project-'));
	const previous = process.cwd();
	try {
		process.chdir(project);
		for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, home);
		for (const name of ['APPDATA', 'XDG_CONFIG_HOME']) vi.stubEnv(name, undefined);
		for (const argv of [['set', 'A'], ['set', 'A', '--dev'], ['delete', 'A'], ['list'], ['path']]) {
			const {code, printed, error, asked} = await keystore(argv, PASSWORD, PASSWORD, 'a secret');
			expect({code, printed, asked}).toEqual({code: 1, printed: '', asked: 0});
			expect(error).toMatch(/^The folder of Hardhat's keystore cannot be told: \w+ is not an absolute path/);
		}
		expect(fs.readdirSync(project)).toEqual([]);
	} finally {
		process.chdir(previous);
		fs.rmSync(project, {recursive: true, force: true});
	}
});

describe('what `rocketh keystore` refuses to change', () => {
	/** Both commands that write, on a keystore Hardhat wrote and `change` altered. */
	async function refusals(change: (keystore: any) => void, password = FIXTURE_PASSWORD) {
		config.install('keystore.json');
		config.edit('keystore.json', change);
		return [
			await refusalOf(['set', 'ADDED', '--force'], password, 'a secret'),
			await refusalOf(['delete', 'DEPLOYER_MNEMONIC', '--force'], password),
		];
	}

	it('is a keystore whose password is another one', async () => {
		for (const error of await refusals(() => {}, 'another password')) {
			expect(error).toMatch(/the password is wrong, or .* is damaged/);
		}
	});

	it('is a keystore that was tampered with, whatever was changed', async () => {
		const changes: ((keystore: any) => void)[] = [
			({secrets}) => (secrets.DEPLOYER_MNEMONIC = secrets.IN_BOTH_KEYSTORES),
			({secrets}) => delete secrets.IN_BOTH_KEYSTORES,
			(keystore) => (keystore.hmac = '00'.repeat(32)),
		];
		for (const change of changes) {
			for (const error of await refusals(change)) {
				expect(error).toMatch(/was changed or damaged/);
			}
		}
	});

	it('is a keystore of another version, or not a keystore, before anything is asked', async () => {
		config.install('keystore.json');
		config.edit('keystore.json', (content) => (content.version = 'hardhat-v3-keystore-2'));
		for (const argv of [['set', 'ADDED'], ['delete', 'DEPLOYER_MNEMONIC'], ['list']]) {
			const before = filesOnDisk();
			const {code, error, asked} = await keystore(argv, FIXTURE_PASSWORD);
			expect({code, asked}).toEqual({code: 1, asked: 0});
			expect(error).toContain('has the version "hardhat-v3-keystore-2"');
			expect(filesOnDisk()).toEqual(before);
		}
		fs.writeFileSync(production, TEST_MNEMONIC);
		expect(await refusalOf(['set', 'ADDED'], FIXTURE_PASSWORD, 'a secret')).toMatch(/is not a keystore/);
	});

	it('is a keystore another command changed while the secret was typed', async () => {
		/** Writing what was read before the prompt would lose the secret the other command stored. */
		config.install('keystore.json');
		const outer = await keystore(['set', 'FIRST'], FIXTURE_PASSWORD, async () => {
			expect((await keystore(['set', 'MEANWHILE'], FIXTURE_PASSWORD, 'the other secret')).code).toBe(0);
			return 'a secret';
		});
		expect(outer.code).toBe(1);
		expect(outer.error).toMatch(/changed by something else/);
		expect((await keystore(['list'])).printed).not.toContain('FIRST');
		expect(await read('MEANWHILE', FIXTURE_PASSWORD)).toBe('the other secret');
	});

	it('is a keystore something else created while the first one was being made', async () => {
		const {code, error} = await keystore(['set', 'ADDED'], PASSWORD, PASSWORD, () => {
			config.install('keystore.json');
			return 'a secret';
		});
		expect(code).toBe(1);
		expect(error).toMatch(/changed by something else/);
		expect(await read('DEPLOYER_MNEMONIC', FIXTURE_PASSWORD)).toBe(TEST_MNEMONIC);
	});

	it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)(
		'leaves the previous file when the write fails',
		async () => {
			config.install();
			fs.chmodSync(config.folder, 0o500);
			try {
				expect(await refusalOf(['set', 'ADDED'], FIXTURE_PASSWORD, 'a secret')).toMatch(
					/keystore\.json could not be written \(EACCES\)/,
				);
				expect(await refusalOf(['delete', 'DEV_DEPLOYER_KEY', '--dev'])).toMatch(/could not be written \(EACCES\)/);
			} finally {
				fs.chmodSync(config.folder, 0o700);
			}
		},
	);

	it('leaves the previous file, and no other, when the last step of the write fails', async () => {
		/** The new content is on disk by then, next to the keystore, and cannot be put in its place. */
		config.install();
		vi.spyOn(fs.promises, 'rename').mockRejectedValue(Object.assign(new Error('mock'), {code: 'EIO'}));
		expect(await refusalOf(['set', 'ADDED'], FIXTURE_PASSWORD, 'a secret')).toMatch(/could not be written \(EIO\)/);
		expect(fs.promises.rename).toHaveBeenCalledTimes(1);
	});
});

/** Typed into the real prompt: what it returned for these was another text than the one pasted. */
describe('a paste the prompt cannot take as it is', () => {
	/** What the command says, given these chunks at the last of its prompts and whole lines at the others. */
	async function paste(argv: string[], prompts: [message: string, ...chunks: string[]][]) {
		const terminal = useTypedTerminal();
		const said: string[] = [];
		const keep = (message: string) => said.push(message);
		const [code] = await Promise.all([
			runKeystoreCLI(argv, createNodePromptExecutor({isStdinInteractive: () => true}), {print: keep, error: keep}),
			(async () => {
				for (const [message, ...chunks] of prompts) {
					await terminal.type(message, chunks);
				}
			})(),
		]);
		return {code, said: said.join('\n'), everything: said.join('\n') + terminal.shown()};
	}

	const TWO_LINES = `${KEY_1}\n${TEST_MNEMONIC}\n`;
	it.each<[string, string[], [string, ...string[]][]]>([
		['as the secret', ['set', 'ADDED', '--dev'], [['Secret to store', TWO_LINES]]],
		['as the secret, in two chunks', ['set', 'ADDED', '--dev'], [['Secret to store', `${KEY_1}\r`, TEST_MNEMONIC]]],
		['as the secret, bracketed', ['set', 'ADDED', '--dev'], [['Secret to store', `\x1b[200~${KEY_1}\x1b[201~`, '\r']]],
		[
			'as the secret of a production keystore',
			['set', 'DEPLOYER_MNEMONIC', '--force'],
			[
				['Password of', `${FIXTURE_PASSWORD}\r`],
				['Secret to store', TWO_LINES],
			],
		],
		['as the password', ['set', 'ADDED'], [['Password of', `${FIXTURE_PASSWORD}\n${TEST_MNEMONIC}`]]],
		['as the password, to delete', ['delete', 'DEPLOYER_MNEMONIC'], [['Password of', `${FIXTURE_PASSWORD}\t`, '\r']]],
	])('changes nothing %s', async (_, argv, prompts) => {
		config.install();
		const before = filesOnDisk();
		const {code, said, everything} = await paste(argv, prompts);
		expect(said).toMatch(/more than one line.*Nothing was changed\.$/);
		expect(code).toBe(1);
		expect(filesOnDisk()).toEqual(before);
		for (const secret of [KEY_1, 'junk', FIXTURE_PASSWORD]) {
			expect(everything).not.toContain(secret);
		}
	});

	it('creates no keystore, as its first password or its first secret', async () => {
		const chosen: [string, ...string[]] = ['New password', `${PASSWORD}\r`];
		const again: [string, ...string[]] = ['The same password again', `${PASSWORD}\r`];
		for (const prompts of [
			[['New password', TWO_LINES]],
			[chosen, ['The same password again', TWO_LINES]],
			[chosen, again, ['Secret to store', TWO_LINES]],
		] as [string, ...string[]][][]) {
			expect(await paste(['set', 'A'], prompts)).toMatchObject({
				code: 1,
				said: expect.stringMatching(/more than one line/),
			});
			expect(filesOnDisk()).toEqual({});
		}
		expect((await paste(['set', 'A', '--dev'], [['Secret to store', TWO_LINES]])).code).toBe(1);
		expect(filesOnDisk()).toEqual({});
	});

	it('is not one line, with the line break it ends with', async () => {
		expect((await paste(['set', 'A', '--dev'], [['Secret to store', `${TEST_MNEMONIC}\r\n`]])).code).toBe(0);
		expect(await read('A')).toBe(TEST_MNEMONIC);
	});
});

describe('a secret given on the command line', () => {
	it.each([
		['as a second argument', ['set', 'DEPLOYER_MNEMONIC', TEST_MNEMONIC]],
		['as an option', ['set', 'DEPLOYER_KEY', `--value=${KEY_1}`]],
		['as the name: a key', ['set', `0x${KEY_1}`]],
		['as the name: a key without its 0x', ['set', `a${KEY_1.slice(1)}`]],
		['as the name: a phrase', ['set', TEST_MNEMONIC]],
		['as the command', [`${KEY_1}`]],
	])('is refused %s, before anything is asked, and not repeated', async (_, argv) => {
		const {code, error, asked} = await keystore(argv, PASSWORD);
		expect({code, asked}).toEqual({code: 1, asked: 0});
		expect(error).not.toContain(KEY_1.slice(1));
		expect(error).toMatch(/not shown/);
		expect(filesOnDisk()).toEqual({});
	});

	it('is refused as a name to delete too', async () => {
		config.install();
		const error = await refusalOf(['delete', `a${KEY_1.slice(1)}`], FIXTURE_PASSWORD);
		expect(error).toMatch(/not found in the production keystore/);
		expect(error).not.toContain(KEY_1.slice(1));
	});

	it.each(['1ST', 'A-B', 'A.B', 'A B', '', '__proto__'])(
		'refuses the name %j, which Hardhat could not use',
		async (name) => {
			expect(await refusalOf(['set', name], PASSWORD)).toMatch(/letters, digits and `_`/);
		},
	);
});

describe('rocketh keystore list, delete and path', () => {
	it('lists the names, asking nothing', async () => {
		config.install();
		expect((await keystore(['list'])).printed.split('\n')).toEqual([
			'Keys in the production keystore:',
			...Object.keys(JSON.parse(fs.readFileSync(production, 'utf8')).secrets),
		]);
		expect((await keystore(['list', '--dev'])).printed).toContain('DEV_DEPLOYER_KEY');
	});

	it('deletes one secret and keeps the others', async () => {
		config.install();
		const {code, printed} = await keystore(['delete', 'IN_BOTH_KEYSTORES'], FIXTURE_PASSWORD);
		expect({code, printed}).toEqual({
			code: 0,
			printed: 'Key "IN_BOTH_KEYSTORES" deleted from the production keystore',
		});
		expect((await keystore(['list'])).printed).not.toContain('IN_BOTH_KEYSTORES');
		expect(await read('DEPLOYER_MNEMONIC', FIXTURE_PASSWORD)).toBe(TEST_MNEMONIC);

		// the development keystore asks nothing, so needs no terminal
		expect((await keystore(['delete', 'IN_BOTH_KEYSTORES', '--dev'])).code).toBe(0);
		expect(await read('IN_BOTH_KEYSTORES')).toBeUndefined();
		expect(await read('DEV_DEPLOYER_KEY')).toBe(KEY_1);
	});

	it('reports a name that is not there, unless `--force` is given', async () => {
		config.install();
		for (const name of ['NOT_STORED', 'toString']) {
			expect(await refusalOf(['delete', name], FIXTURE_PASSWORD)).toBe(
				`Key "${name}" not found in the production keystore`,
			);
		}
		const before = filesOnDisk();
		expect((await keystore(['delete', 'NOT_STORED', '--force'], FIXTURE_PASSWORD)).code).toBe(0);
		expect(filesOnDisk()).toEqual(before);
	});

	it('needs a terminal to delete from the production keystore', async () => {
		config.install();
		expect(await refusalOf(['delete', 'DEPLOYER_MNEMONIC'])).toMatch(/needs a terminal/);
	});

	it('says when there is no keystore, or nothing in it', async () => {
		for (const argv of [['list'], ['delete', 'A', '--force']]) {
			expect(await refusalOf(argv, PASSWORD)).toContain('No production keystore found');
			expect(await refusalOf([...argv, '--dev'], PASSWORD)).toContain('`rocketh keystore set <name> --dev`');
		}
		await keystore(['set', 'A', '--dev'], 'a secret');
		await keystore(['delete', 'A', '--dev']);
		expect(await keystore(['list', '--dev'])).toMatchObject({
			code: 0,
			printed: 'The development keystore does not contain any keys.',
		});
	});

	it('prints where each keystore is, whether it exists or not', async () => {
		expect((await keystore(['path'])).printed).toBe(production);
		expect((await keystore(['path', '--dev'])).printed).toBe(development);
		expect(filesOnDisk()).toEqual({});
	});

	it('names the commands there are for one there is not, such as `get`', async () => {
		const {code, error} = await keystore(['get', 'DEPLOYER_MNEMONIC']);
		expect(code).toBe(1);
		expect(error).toMatch(/set, list, delete and path/);
	});

	it('prints its help', async () => {
		const {code, printed} = await keystore(['--help']);
		expect(code).toBe(0);
		expect(printed).toMatch(/set[\s\S]*list[\s\S]*delete[\s\S]*path/);
	});
});

describe('the `rocketh` command itself', () => {
	/** The bin script, in a project of its own, with no terminal. */
	function rocketh(...argv: string[]) {
		const project = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-keystore-cli-'));
		try {
			const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
			const {status, stdout, stderr} = spawnSync(
				process.execPath,
				['--import', import.meta.resolve('tsx'), cli, ...argv],
				{cwd: project, env: process.env, encoding: 'utf8', timeout: 25_000, stdio: ['ignore', 'pipe', 'pipe']},
			);
			return {status, stdout, stderr};
		} finally {
			fs.rmSync(project, {recursive: true, force: true});
		}
	}

	it('runs `rocketh keystore`, and gives its exit code', () => {
		config.install();
		expect(rocketh('keystore', 'path')).toMatchObject({status: 0, stdout: `${production}\n`});
		const refused = rocketh('keystore', 'set', 'ADDED');
		expect(refused.status).toBe(1);
		expect(refused.stderr).toMatch(/needs a terminal/);
		expect(refused.stderr).not.toMatch(/\n\s+at /);
	});

	it('still deploys to an environment named `keystore`', () => {
		/** It gets as far as needing the environment's chain: the name was taken as the one of `-e`. */
		const {status, stdout, stderr} = rocketh('-e', 'keystore', '--skip-prompts');
		expect(status).not.toBe(0);
		expect(stdout + stderr).toMatch(/environment/i);
		expect(stdout + stderr).toContain('keystore');
		expect(stdout + stderr).not.toMatch(/rocketh keystore|set, list, delete/);
	});

	it('names the keystore commands in its help', () => {
		expect(rocketh('--help').stdout).toContain('rocketh keystore');
	});
});

it("never touches the developer's own keystores", () => {
	expect(stateOfRealKeystores()).toEqual(realKeystoresBefore);
});
