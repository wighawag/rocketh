/**
 * How `@rocketh/node` looks a configuration variable up: as Hardhat does, without Hardhat. The
 * environment variable of that name, then (never on CI) Hardhat's development keystore, whose password
 * Hardhat keeps in a file, then its production keystore, whose password a human is asked for.
 *
 * The keystores are files the real plugin wrote (see `support/hardhat-config-folder.ts`); the plugin
 * writing and rocketh reading, in one run, is tested in hardhat-deploy, which has it installed.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {PromptExecutor, SecretPromptRequest, TextPromptAnswer} from '@rocketh/core/types';
import {createConfigurationVariableResolver} from '../src/environment/configuration-variables.js';
import {hardhatConfigFolder} from '../src/environment/hardhat-keystore.js';
import {createNodePromptExecutor} from '../src/environment/prompt.js';
import {
	CI_VARIABLES,
	FIXTURE_PASSWORD,
	stateOfRealKeystores,
	useTemporaryHardhatConfig,
	type TemporaryHardhatConfig,
} from './support/hardhat-config-folder.js';
import {useTypedTerminal} from './support/typed-terminal.js';

const cipher = vi.hoisted(() => ({loaded: 0}));
vi.mock('@noble/ciphers/aes', async (importOriginal) => {
	cipher.loaded++;
	return importOriginal();
});

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const KEY_1 = '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d';

// A keystore's password is stretched slowly, on purpose, and a busy machine makes it slower.
vi.setConfig({testTimeout: 30_000});

const realKeystoresBefore = stateOfRealKeystores();
let config: TemporaryHardhatConfig;

beforeEach(() => {
	config = useTemporaryHardhatConfig();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	config.remove();
});

/** A human at a terminal, giving these answers; with none, a run that has no terminal. */
function human(...answers: (string | TextPromptAnswer)[]) {
	const asked: SecretPromptRequest[] = [];
	const executor: PromptExecutor = {
		prompt: async () => ({proceed: true}),
		exit() {},
	};
	if (answers.length > 0) {
		executor.promptSecret = async (request) => {
			asked.push(request);
			const answer = answers.shift();
			if (answer === undefined) throw new Error('asked once too many');
			return typeof answer === 'string' ? {value: answer} : answer;
		};
	}
	return {executor, asked};
}

/** The message of a lookup that is refused, checked to hold neither the password nor a secret. */
async function refusalOf(lookup: Promise<unknown>): Promise<string> {
	const error = await lookup.then(
		(value) => {
			throw new Error(`expected a refusal, got ${value === undefined ? 'nothing' : 'a value'}`);
		},
		(err) => err as Error,
	);
	const shown = `${error.message}\n${error.stack}\n${String(error.cause)}`;
	for (const secret of [FIXTURE_PASSWORD, 'another password', TEST_MNEMONIC, KEY_1]) {
		expect(shown).not.toContain(secret);
	}
	// core cuts a longer one
	expect(error.message.length).toBeLessThan(300);
	return error.message;
}

// First in this file: the cipher is loaded once, whatever number of tests use it.
it('loads the cipher only when a secret is decrypted', async () => {
	config.install();
	const resolve = createConfigurationVariableResolver(human().executor);
	vi.stubEnv('FROM_THE_ENVIRONMENT', 'a value');
	await resolve('FROM_THE_ENVIRONMENT');
	await resolve('NOT_STORED');
	expect(cipher.loaded).toBe(0);
	await resolve('DEV_DEPLOYER_KEY');
	expect(cipher.loaded).toBe(1);
});

it('refuses a password pasted with more than one line, before trying it', async () => {
	config.install();
	const terminal = useTypedTerminal();
	const {executor} = human();
	executor.promptSecret = createNodePromptExecutor({isStdinInteractive: () => true}).promptSecret;
	const refusal = refusalOf(createConfigurationVariableResolver(executor)('DEPLOYER_MNEMONIC'));
	await terminal.type('Password of', [`${FIXTURE_PASSWORD}\r`, `${TEST_MNEMONIC}\r`]);
	expect(await refusal).toMatch(/more than one line/);
});

describe('the order a configuration variable is looked up in', () => {
	it('is the environment, then the development keystore, then the production one', async () => {
		config.install();
		const {executor, asked} = human(FIXTURE_PASSWORD);
		const resolve = createConfigurationVariableResolver(executor);

		vi.stubEnv('IN_BOTH_KEYSTORES', 'the environment value');
		expect(await resolve('IN_BOTH_KEYSTORES')).toBe('the environment value');
		vi.stubEnv('IN_BOTH_KEYSTORES', undefined);
		expect(await resolve('IN_BOTH_KEYSTORES')).toBe('the development value');
		expect(await resolve('DEV_DEPLOYER_KEY')).toBe(KEY_1);
		expect(asked).toEqual([]);

		expect(await resolve('DEPLOYER_MNEMONIC')).toBe(TEST_MNEMONIC);
		expect(asked).toHaveLength(1);
		expect(asked[0].message).toContain('DEPLOYER_MNEMONIC');
	});

	it('is the production keystore when there is no development one', async () => {
		config.install('keystore.json');
		const {executor} = human(FIXTURE_PASSWORD);
		expect(await createConfigurationVariableResolver(executor)('IN_BOTH_KEYSTORES')).toBe('the production value');
	});

	it('takes an environment variable that is set but empty, as Hardhat does', async () => {
		config.install();
		vi.stubEnv('IN_BOTH_KEYSTORES', '');
		expect(await createConfigurationVariableResolver(human().executor)('IN_BOTH_KEYSTORES')).toBe('');
	});

	it('finds nothing where there is no keystore, and creates none', async () => {
		expect(await createConfigurationVariableResolver(human().executor)('DEPLOYER_MNEMONIC')).toBeUndefined();
		expect(fs.existsSync(config.folder)).toBe(false);
	});

	it.each(CI_VARIABLES)('never reads a keystore on CI (%s)', async (variable) => {
		config.install();
		// would be refused by name if it were read
		config.edit('dev.keystore.json', (keystore) => (keystore.version = 'unread'));
		vi.stubEnv(variable, 'true');
		const {executor, asked} = human(FIXTURE_PASSWORD);
		expect(await createConfigurationVariableResolver(executor)('IN_BOTH_KEYSTORES')).toBeUndefined();
		expect(asked).toEqual([]);
	});

	it('leaves the production keystore alone in a Hardhat test run, as Hardhat does', async () => {
		config.install();
		vi.stubEnv('HH_TEST', 'true');
		const {executor, asked} = human(FIXTURE_PASSWORD);
		const resolve = createConfigurationVariableResolver(executor);
		expect(await resolve('IN_BOTH_KEYSTORES')).toBe('the development value');
		expect(await refusalOf(resolve('DEPLOYER_MNEMONIC'))).toMatch(/not read during a Hardhat test run/);
		expect(asked).toEqual([]);
	});
});

describe('the password of the production keystore', () => {
	it('is asked for once, whatever number of variables are read', async () => {
		config.install('keystore.json');
		const {executor, asked} = human(FIXTURE_PASSWORD);
		const resolve = createConfigurationVariableResolver(executor);
		expect(await Promise.all(['DEPLOYER_MNEMONIC', 'IN_BOTH_KEYSTORES'].map(resolve))).toEqual([
			TEST_MNEMONIC,
			'the production value',
		]);
		expect(asked).toHaveLength(1);
	});

	it('is not asked for a variable the keystore does not list', async () => {
		config.install();
		const {executor, asked} = human(FIXTURE_PASSWORD);
		const resolve = createConfigurationVariableResolver(executor);
		expect(await resolve('NOT_STORED')).toBeUndefined();
		expect(await resolve('toString')).toBeUndefined();
		expect(asked).toEqual([]);
	});

	it('is reported when it is wrong, and not asked for again', async () => {
		config.install('keystore.json');
		const {executor, asked} = human('another password');
		const resolve = createConfigurationVariableResolver(executor);
		const message = await refusalOf(resolve('DEPLOYER_MNEMONIC'));
		expect(message).toBe(`the password is wrong, or ${path.join(config.folder, 'keystore.json')} is damaged`);
		expect(await refusalOf(resolve('IN_BOTH_KEYSTORES'))).toBe(message);
		expect(asked).toHaveLength(1);
	});

	it('is reported when the human gives none', async () => {
		config.install('keystore.json');
		const {executor} = human({cancelled: true});
		expect(await refusalOf(createConfigurationVariableResolver(executor)('DEPLOYER_MNEMONIC'))).toMatch(
			/no password was given/,
		);
	});

	it('is not asked for without a terminal: the message says where the variable is and what to do', async () => {
		config.install('keystore.json');
		expect(await refusalOf(createConfigurationVariableResolver(human().executor)('DEPLOYER_MNEMONIC'))).toBe(
			`it is in Hardhat's keystore (${path.join(config.folder, 'keystore.json')}), whose password can only be asked ` +
				'for on a terminal. Without one, set the environment variable of that name',
		);
	});
});

describe('a keystore that cannot be trusted', () => {
	/** The lookup of a variable of the production keystore, once `change` was made to the file. */
	function afterChanging(change: (keystore: any) => void) {
		config.install('keystore.json');
		config.edit('keystore.json', change);
		return refusalOf(createConfigurationVariableResolver(human(FIXTURE_PASSWORD).executor)('DEPLOYER_MNEMONIC'));
	}
	const TAMPERED = /was changed or damaged after it was written/;

	it('is refused when a secret was swapped for another of the same keystore', async () => {
		/** Each decrypts, so only the HMAC tells. */
		expect(await afterChanging(({secrets}) => (secrets.DEPLOYER_MNEMONIC = secrets.IN_BOTH_KEYSTORES))).toMatch(
			TAMPERED,
		);
	});

	it('is refused when a name was added, a parameter changed or the HMAC replaced', async () => {
		expect(await afterChanging(({secrets}) => (secrets.ADDED = secrets.DEPLOYER_MNEMONIC))).toMatch(TAMPERED);
		expect(await afterChanging(({crypto}) => (crypto.masterKeyDerivation.paramN = 2))).toMatch(TAMPERED);
		expect(await afterChanging((keystore) => (keystore.extra = [null, true]))).toMatch(TAMPERED);
		expect(await afterChanging((keystore) => (keystore.hmac = '00'.repeat(32)))).toMatch(TAMPERED);
	});

	it('is refused when what the password opens was changed', async () => {
		expect(await afterChanging(({crypto}) => (crypto.masterKeyDerivation.salt = '00'.repeat(32)))).toMatch(
			/the password is wrong, or .* is damaged/,
		);
	});

	it('is refused by name when its version is another one, before the password is asked for', async () => {
		config.install('keystore.json');
		config.edit('keystore.json', (keystore) => (keystore.version = 'hardhat-v3-keystore-2'));
		const {executor, asked} = human(FIXTURE_PASSWORD);
		expect(await refusalOf(createConfigurationVariableResolver(executor)('DEPLOYER_MNEMONIC'))).toBe(
			`${path.join(config.folder, 'keystore.json')} has the version "hardhat-v3-keystore-2", and rocketh reads only ` +
				'"hardhat-v3-keystore-1"',
		);
		expect(asked).toEqual([]);
	});

	it('is refused when it is not a keystore, without quoting it', async () => {
		const malformed = /is not a keystore of Hardhat's format, or is damaged/;
		expect(await afterChanging((keystore) => delete keystore.version)).toMatch(malformed);
		expect(await afterChanging((keystore) => (keystore.secrets = null))).toMatch(malformed);
		expect(await afterChanging(({secrets}) => (secrets.DEPLOYER_MNEMONIC.iv = 'zz'))).toMatch(malformed);
		expect(await afterChanging((keystore) => (keystore.hmacKey = 'x'))).toMatch(malformed);
		for (const content of [TEST_MNEMONIC, 'null', '']) {
			fs.writeFileSync(path.join(config.folder, 'keystore.json'), content);
			expect(
				await refusalOf(createConfigurationVariableResolver(human(FIXTURE_PASSWORD).executor)('DEPLOYER_MNEMONIC')),
			).toMatch(malformed);
		}
	});

	it('stops at a development keystore it cannot read, rather than use the production value', async () => {
		config.install();
		const {executor, asked} = human(FIXTURE_PASSWORD);
		config.edit('dev.keystore.json', (keystore) => (keystore.version = 'hardhat-v3-keystore-2'));
		expect(await refusalOf(createConfigurationVariableResolver(executor)('IN_BOTH_KEYSTORES'))).toMatch(
			/dev\.keystore\.json has the version/,
		);

		config.install('dev.keystore.json');
		fs.rmSync(path.join(config.folder, 'hardhat.checksum'));
		expect(await refusalOf(createConfigurationVariableResolver(executor)('IN_BOTH_KEYSTORES'))).toMatch(
			/hardhat\.checksum could not be read \(ENOENT\)/,
		);
		expect(asked).toEqual([]);
	});
});

describe.runIf(process.platform !== 'win32')('a keystore that is a symbolic link', () => {
	it('is read where it points', async () => {
		config.install();
		fs.renameSync(path.join(config.folder, 'keystore.json'), path.join(config.folder, 'elsewhere.json'));
		fs.symlinkSync('elsewhere.json', path.join(config.folder, 'keystore.json'));
		const {executor} = human(FIXTURE_PASSWORD);
		expect(await createConfigurationVariableResolver(executor)('DEPLOYER_MNEMONIC')).toBe(TEST_MNEMONIC);
	});

	it('is refused when it points nowhere, rather than taken as no keystore', async () => {
		/** The development one: going on would use the production value, which may be another key. */
		config.install();
		const link = path.join(config.folder, 'dev.keystore.json');
		fs.rmSync(link);
		fs.symlinkSync('not-there.json', link);
		const {executor, asked} = human(FIXTURE_PASSWORD);
		expect(await refusalOf(createConfigurationVariableResolver(executor)('IN_BOTH_KEYSTORES'))).toBe(
			`${link} is a symbolic link to a file that does not exist`,
		);
		expect(asked).toEqual([]);
	});
});

describe('where the keystores are', () => {
	const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
	afterEach(() => Object.defineProperty(process, 'platform', platform));

	/** Compared with the folder Hardhat itself uses in hardhat-deploy's tests. */
	it.each([
		['linux', {HOME: '/home/me'}, ['/home/me', '.config', 'hardhat-nodejs']],
		['linux', {HOME: '/home/me', XDG_CONFIG_HOME: '/xdg'}, ['/xdg', 'hardhat-nodejs']],
		['darwin', {HOME: '/Users/me', XDG_CONFIG_HOME: '/xdg'}, ['/Users/me', 'Library', 'Preferences', 'hardhat-nodejs']],
		['win32', {HOME: '/me', USERPROFILE: '/me', APPDATA: '/roaming'}, ['/roaming', 'hardhat-nodejs', 'Config']],
		['win32', {HOME: '/me', USERPROFILE: '/me'}, ['/me', 'AppData', 'Roaming', 'hardhat-nodejs', 'Config']],
	] as const)('is the folder of Hardhat on %s with %o', (name, env, folder) => {
		for (const variable of ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME']) {
			vi.stubEnv(variable, (env as Record<string, string>)[variable]);
		}
		Object.defineProperty(process, 'platform', {...platform, value: name});
		expect(hardhatConfigFolder()).toBe(path.join(...folder));
	});

	/** Hardhat takes them as they are, and so reads and writes in the current folder: the project. */
	it.each([
		['linux', {HOME: ''}, 'HOME'],
		['linux', {HOME: 'me'}, 'HOME'],
		['linux', {HOME: '/home/me', XDG_CONFIG_HOME: 'config'}, 'XDG_CONFIG_HOME'],
		['darwin', {HOME: ''}, 'HOME'],
		['win32', {HOME: '', USERPROFILE: ''}, 'USERPROFILE'],
		['win32', {HOME: '/me', USERPROFILE: '/me', APPDATA: 'roaming'}, 'APPDATA'],
	] as const)('is refused on %s with %o, which is not a whole path', async (name, env, variable) => {
		for (const each of ['HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME']) {
			vi.stubEnv(each, (env as Record<string, string>)[each]);
		}
		Object.defineProperty(process, 'platform', {...platform, value: name});
		expect(() => hardhatConfigFolder()).toThrow(
			`The folder of Hardhat's keystore cannot be told: ${variable} is not an absolute path`,
		);
		// a variable that is set needs no keystore, so it is still read
		vi.stubEnv('FROM_THE_ENVIRONMENT', 'a value');
		const resolve = createConfigurationVariableResolver(human().executor);
		expect(await resolve('FROM_THE_ENVIRONMENT')).toBe('a value');
		expect(await refusalOf(resolve('NOT_STORED'))).toContain(`${variable} is not an absolute path`);
	});
});

it("never touches the developer's own keystores", () => {
	expect(stateOfRealKeystores()).toEqual(realKeystoresBefore);
});
