/**
 * Hardhat's keystores, read (ADR 0027) and written (ADR 0028) without Hardhat.
 *
 * `npx hardhat keystore set [--dev] <name>` stores secrets in files of the user, not of the project,
 * and `rocketh keystore` (`keystore-cli.ts`) in the same ones. Hardhat publishes no function for them,
 * so this follows the FILE FORMAT of `@nomicfoundation/hardhat-keystore` 3 (`keystores/encryption.ts`),
 * which names its version:
 *
 * - scrypt makes a master key from the password. Its parameters are the version's, not the file's.
 * - The master key opens two others, each stored as the hex text of the key: one for the secrets, one
 *   for the HMAC over the whole file. That HMAC is checked before anything of the file is used.
 * - Everything is encrypted with AES-256-GCM-SIV, which `node:crypto` does not have.
 *
 * No message here holds a password or a secret, or quotes the content of a file.
 */
import {createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {ConfigurationVariableResolver, PromptExecutor} from '@rocketh/core/types';

const KEYSTORE_VERSION = 'hardhat-v3-keystore-1';

/** How the version makes the master key, as a file states it. */
const MASTER_KEY_DERIVATION = {
	algorithm: 'scrypt',
	paramN: 131_072,
	paramP: 1,
	paramR: 8,
	unicodeNormalizationForm: 'NFKC',
	keyLength: 256,
} as const;

/** A keystore that cannot be used, or a change to one that is refused. The message is for the user. */
export class KeystoreError extends Error {
	override readonly name = 'KeystoreError';
}

/** Hex text without `0x`, as every buffer in the file. */
type Encrypted = {iv: string; cypherText: string};

/** The fields of a keystore file that are read here; the HMAC covers the others too. */
export type KeystoreFile = {
	version: typeof KEYSTORE_VERSION;
	crypto: {masterKeyDerivation: {salt: string}};
	dataEncryptionKey: Encrypted;
	hmacKey: Encrypted;
	hmac: string;
	secrets: Record<string, Encrypted>;
};

/**
 * The folder Hardhat keeps the user's keystores in: `config` of the `env-paths` package, for the name
 * `hardhat`. Refused when the environment gives a relative one, which Hardhat takes as it is: the secrets
 * would be written in the current folder, the project.
 */
export function hardhatConfigFolder(): string {
	switch (process.platform) {
		case 'darwin':
			return path.join(homeFolder('HOME'), 'Library', 'Preferences', 'hardhat-nodejs');
		case 'win32':
			return path.join(
				absoluteFolder('APPDATA') ?? path.join(homeFolder('USERPROFILE'), 'AppData', 'Roaming'),
				'hardhat-nodejs',
				'Config',
			);
		default:
			return path.join(absoluteFolder('XDG_CONFIG_HOME') ?? path.join(homeFolder('HOME'), '.config'), 'hardhat-nodejs');
	}
}

/** The user's folder; `variable` is where Node takes it from when it is set, even to nothing. */
function homeFolder(variable: string): string {
	return checkAbsolute(variable, os.homedir());
}

/** The folder a variable gives, or `undefined` when it is unset or empty. */
function absoluteFolder(variable: string): string | undefined {
	const folder = process.env[variable];
	return folder ? checkAbsolute(variable, folder) : undefined;
}

function checkAbsolute(variable: string, folder: string): string {
	if (!path.isAbsolute(folder)) {
		throw new KeystoreError(
			`The folder of Hardhat's keystore cannot be told: ${variable} is not an absolute path, so it would be in the current folder`,
		);
	}
	return folder;
}

export type KeystoreLocation = {readonly kind: 'production' | 'development'; readonly file: string};

export function keystoreLocation({dev = false}: {dev?: boolean} = {}): KeystoreLocation {
	const folder = hardhatConfigFolder();
	return dev
		? {kind: 'development', file: path.join(folder, 'dev.keystore.json')}
		: {kind: 'production', file: path.join(folder, 'keystore.json')};
}

/** Where the password of the development keystore is, which Hardhat makes up and keeps next to it. */
function developmentPasswordFile(): string {
	return path.join(hardhatConfigFolder(), 'hardhat.checksum');
}

export function readDevelopmentPassword(): Promise<string> {
	return readText(developmentPasswordFile());
}

/**
 * The password for a development keystore about to be created. One that is already there is kept: a
 * keystore another command is creating at the same time may be encrypted with it.
 */
export async function createDevelopmentPassword(): Promise<string> {
	const file = developmentPasswordFile();
	const password = randomBytes(16).toString('hex');
	try {
		await fs.mkdir(path.dirname(file), {recursive: true});
		await fs.writeFile(file, password, {flag: 'wx', mode: 0o600, flush: true});
		return password;
	} catch (err) {
		if (errorCode(err) === 'EEXIST') {
			return readText(file);
		}
		throw notWritten(file, err);
	}
}

/**
 * Looks a name up in the development keystore, then in the production one. A file is read, and a
 * password asked for, at most once, whatever came of it.
 */
export function createHardhatKeystoreResolver(promptExecutor: PromptExecutor): ConfigurationVariableResolver {
	const productionFile = keystoreLocation().file;
	const development = keystoreAt(keystoreLocation({dev: true}).file, readDevelopmentPassword);
	const production = keystoreAt(productionFile, async (name) => {
		if (process.env.HH_TEST === 'true') {
			throw new KeystoreError(
				`it is in Hardhat's keystore (${productionFile}), which is not read during a Hardhat test run`,
			);
		}
		if (!promptExecutor.promptSecret) {
			throw new KeystoreError(
				`it is in Hardhat's keystore (${productionFile}), whose password can only be asked for on a terminal. ` +
					'Without one, set the environment variable of that name',
			);
		}
		const answer = await promptExecutor.promptSecret({
			type: 'secret',
			name: 'password',
			message: `Password of Hardhat's keystore, which holds ${name}`,
		});
		if ('cancelled' in answer) {
			throw new KeystoreError(`no password was given for Hardhat's keystore (${productionFile})`);
		}
		return answer.value;
	});

	return async (name) => (await development(name)) ?? (await production(name));
}

/** One keystore. `getPassword` is told the variable it is needed for. */
function keystoreAt(file: string, getPassword: (name: string) => Promise<string>): ConfigurationVariableResolver {
	let content: Promise<KeystoreFile | undefined> | undefined;
	let opened: Promise<OpenKeystore> | undefined;
	return async (name) => {
		content ??= readKeystore(file);
		const keystore = await content;
		// The names are not encrypted, so nobody is asked for the password of a keystore without this one.
		if (!keystore || !Object.hasOwn(keystore.secrets, name)) {
			return undefined;
		}
		opened ??= getPassword(name).then((password) => openKeystore(file, keystore, password));
		return (await opened).read(name);
	};
}

async function readText(file: string): Promise<string> {
	try {
		return await fs.readFile(file, 'utf8');
	} catch (err) {
		const code = errorCode(err);
		throw Object.assign(new KeystoreError(`${file} could not be read (${code})`), {code});
	}
}

function errorCode(err: unknown): string | undefined {
	return (err as NodeJS.ErrnoException).code;
}

function notWritten(file: string, err: unknown): KeystoreError {
	return new KeystoreError(`${file} could not be written (${errorCode(err)})`);
}

/**
 * The keystore in `file`, not yet verified; `undefined` when there is no such file. A symbolic link that
 * points nowhere, the file or its folder, is refused: its keystore is missing rather than not made yet.
 */
export async function readKeystore(file: string): Promise<KeystoreFile | undefined> {
	let text: string;
	try {
		text = await readText(file);
	} catch (err) {
		if (errorCode(err) !== 'ENOENT') {
			throw err;
		}
		if (await isLinkToNothing(file)) {
			throw new KeystoreError(`${file} is a symbolic link to a file that does not exist`);
		}
		const folder = path.dirname(file);
		if (await isLinkToNothing(folder)) {
			throw new KeystoreError(`${folder} is a symbolic link to a folder that does not exist`);
		}
		return undefined;
	}
	let content: unknown;
	try {
		content = JSON.parse(text);
	} catch {
		// Not a cause: it quotes the text.
		throw malformed(file);
	}
	const version = isRecord(content) ? content.version : undefined;
	if (typeof version === 'string' && version !== KEYSTORE_VERSION) {
		throw new KeystoreError(
			`${file} has the version ${JSON.stringify(version.slice(0, 40))}, and rocketh reads only "${KEYSTORE_VERSION}"`,
		);
	}
	if (!isKeystore(content)) {
		throw malformed(file);
	}
	return content;
}

async function isLinkToNothing(link: string): Promise<boolean> {
	const isLink = await fs.lstat(link).then(
		(stats) => stats.isSymbolicLink(),
		() => false,
	);
	return (
		isLink &&
		fs.stat(link).then(
			() => false,
			() => true,
		)
	);
}

function malformed(file: string): Error {
	return new KeystoreError(`${file} is not a keystore of Hardhat's format, or is damaged`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `Buffer.from(text, 'hex')` silently stops at the first character that is not hex. */
function isHex(value: unknown): value is string {
	return typeof value === 'string' && /^(?:[0-9a-f]{2})+$/i.test(value);
}

function isEncrypted(value: unknown): value is Encrypted {
	return isRecord(value) && isHex(value.iv) && isHex(value.cypherText);
}

function isKeystore(value: unknown): value is KeystoreFile {
	return (
		isRecord(value) &&
		value.version === KEYSTORE_VERSION &&
		isRecord(value.crypto) &&
		isRecord(value.crypto.masterKeyDerivation) &&
		isHex(value.crypto.masterKeyDerivation.salt) &&
		isEncrypted(value.dataEncryptionKey) &&
		isEncrypted(value.hmacKey) &&
		isHex(value.hmac) &&
		isRecord(value.secrets) &&
		Object.values(value.secrets).every(isEncrypted)
	);
}

/** A keystore whose password was right and whose HMAC was checked. */
export type OpenKeystore = {
	/** The secret of a name that is there. */
	read(name: string): string;
	/** The content of the file with a secret added or replaced. Nothing is written. */
	withSecret(name: string, secret: string): KeystoreFile;
	/** The content of the file without a secret. Nothing is written. */
	withoutSecret(name: string): KeystoreFile;
};

/** Opens a keystore with its password and verifies it. */
export async function openKeystore(file: string, keystore: KeystoreFile, password: string): Promise<OpenKeystore> {
	const {decrypt} = await loadCipher();
	const masterKey = await deriveMasterKey(password, Buffer.from(keystore.crypto.masterKeyDerivation.salt, 'hex'));
	let hmacKey: Buffer;
	try {
		hmacKey = Buffer.from(decrypt(masterKey, keystore.hmacKey), 'hex');
	} catch {
		throw new KeystoreError(`the password is wrong, or ${file} is damaged`);
	}

	const expected = Buffer.from(hmacOf(keystore, hmacKey), 'hex');
	const written = Buffer.from(keystore.hmac, 'hex');
	if (written.length !== expected.length || !timingSafeEqual(written, expected)) {
		throw changed(file);
	}
	let dataKey: Buffer;
	try {
		dataKey = Buffer.from(decrypt(masterKey, keystore.dataEncryptionKey), 'hex');
	} catch {
		throw changed(file);
	}
	return withKeys(file, keystore, {dataKey, hmacKey});
}

/** An empty keystore for `password`, to be stored in `file`. Nothing is written. */
export async function createKeystore(file: string, password: string): Promise<OpenKeystore> {
	const {encrypt} = await loadCipher();
	const salt = randomBytes(32);
	const masterKey = await deriveMasterKey(password, salt);
	const dataKey = randomBytes(32);
	const hmacKey = randomBytes(32);
	const crypto = {
		masterKeyDerivation: {...MASTER_KEY_DERIVATION, salt: salt.toString('hex')},
		encryption: {algorithm: 'AES-GCM-SIV', keyLength: 256},
		hmac: {algorithm: 'HMAC-SHA-256', keyLength: 256},
	};
	const content = {
		version: KEYSTORE_VERSION,
		crypto,
		hmacKey: encrypt(masterKey, hmacKey.toString('hex')),
		dataEncryptionKey: encrypt(masterKey, dataKey.toString('hex')),
		secrets: {},
	} as const;
	return withKeys(file, {...content, hmac: hmacOf(content, hmacKey)}, {dataKey, hmacKey});
}

async function withKeys(
	file: string,
	keystore: KeystoreFile,
	{dataKey, hmacKey}: {dataKey: Buffer; hmacKey: Buffer},
): Promise<OpenKeystore> {
	const {encrypt, decrypt} = await loadCipher();
	const withSecrets = (secrets: Record<string, Encrypted>): KeystoreFile => {
		const content = {...keystore, secrets};
		return {...content, hmac: hmacOf(content, hmacKey)};
	};
	return {
		read(name) {
			try {
				return decrypt(dataKey, keystore.secrets[name]);
			} catch {
				throw changed(file);
			}
		},
		withSecret: (name, secret) => withSecrets({...keystore.secrets, [name]: encrypt(dataKey, secret)}),
		withoutSecret(name) {
			const {[name]: _, ...others} = keystore.secrets;
			return withSecrets(others);
		},
	};
}

function changed(file: string): KeystoreError {
	return new KeystoreError(`${file} was changed or damaged after it was written, so nothing in it is used`);
}

/** Loaded on use: a run that needs no secret of a keystore does not pay for it. */
async function loadCipher() {
	const {gcmsiv} = await import('@noble/ciphers/aes');
	return {
		encrypt(key: Uint8Array, text: string): Encrypted {
			const iv = randomBytes(12);
			const cypherText = gcmsiv(key, iv).encrypt(Buffer.from(text, 'utf8'));
			return {iv: iv.toString('hex'), cypherText: Buffer.from(cypherText).toString('hex')};
		},
		/** Throws when the key is not the right one, or when what was encrypted has changed. */
		decrypt: (key: Uint8Array, {iv, cypherText}: Encrypted): string =>
			Buffer.from(gcmsiv(key, Buffer.from(iv, 'hex')).decrypt(Buffer.from(cypherText, 'hex'))).toString('utf8'),
	};
}

function deriveMasterKey(password: string, salt: Buffer): Promise<Buffer> {
	const {paramN: N, paramR: r, paramP: p, unicodeNormalizationForm, keyLength} = MASTER_KEY_DERIVATION;
	return new Promise((resolve, reject) => {
		// `maxmem` because these parameters need 128 MiB, more than Node allows by default.
		scrypt(
			password.normalize(unicodeNormalizationForm),
			salt,
			keyLength / 8,
			{N, r, p, maxmem: 256 * 1024 * 1024},
			(err, key) => (err ? reject(err) : resolve(key)),
		);
	});
}

/** The HMAC is over the file without it, as JSON with the keys of every object sorted. */
function hmacOf(keystore: Omit<KeystoreFile, 'hmac'>, hmacKey: Buffer): string {
	const content = JSON.stringify({...keystore, hmac: undefined}, (_, value: unknown) =>
		isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
	);
	return createHmac('sha256', hmacKey).update(content).digest('hex');
}

/**
 * Puts `next` in the place of the keystore that was read from `file` as `previous` (`undefined` when
 * there was none). The file is replaced in one step, so that it is never half written. When `file` is a
 * symbolic link, the file replaced is the one it points to, and the link stays.
 *
 * Refused when the file is not `previous` any more: a human was typing in between, the keystore is
 * shared by every project of the user, and what another command stored meanwhile would be lost.
 */
export async function replaceKeystore(
	file: string,
	previous: KeystoreFile | undefined,
	next: KeystoreFile,
): Promise<void> {
	const target = await fs.realpath(file).catch(() => file);
	// In the same folder, since a rename is one step only within a file system.
	const temporary = `${target}.${randomUUID()}.tmp`;
	try {
		await fs.mkdir(path.dirname(target), {recursive: true});
		await fs.writeFile(temporary, JSON.stringify(next, null, 2), {flag: 'wx', mode: 0o600, flush: true});
		if (JSON.stringify(await readKeystore(file)) !== JSON.stringify(previous)) {
			throw new KeystoreError(`${file} was changed by something else in the meantime, so it was left as it is`);
		}
		await fs.rename(temporary, target);
	} catch (err) {
		throw err instanceof KeystoreError ? err : notWritten(target, err);
	} finally {
		await fs.rm(temporary, {force: true}).catch(() => {});
	}
}
