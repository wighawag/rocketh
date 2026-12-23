/**
 * Hardhat's keystores, read without Hardhat (ADR 0027).
 *
 * `npx hardhat keystore set [--dev] <name>` stores secrets in files of the user, not of the project.
 * Hardhat publishes no function to read them, so this follows the FILE FORMAT of
 * `@nomicfoundation/hardhat-keystore` 3 (`keystores/encryption.ts`), which names its version:
 *
 * - scrypt makes a master key from the password. Its parameters are the version's, not the file's.
 * - The master key opens two others, each stored as the hex text of the key: one for the secrets, one
 *   for the HMAC over the whole file. That HMAC is checked before anything of the file is used.
 * - Everything is encrypted with AES-256-GCM-SIV, which `node:crypto` does not have.
 *
 * No message here holds a password or a secret, or quotes the content of a file.
 */
import {createHmac, scrypt, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {ConfigurationVariableResolver, PromptExecutor} from '@rocketh/core/types';

const KEYSTORE_VERSION = 'hardhat-v3-keystore-1';

/** Hex text without `0x`, as every buffer in the file. */
type Encrypted = {iv: string; cypherText: string};

/** The fields of a keystore file that are read here; the HMAC covers the others too. */
type KeystoreFile = {
	version: typeof KEYSTORE_VERSION;
	crypto: {masterKeyDerivation: {salt: string}};
	dataEncryptionKey: Encrypted;
	hmacKey: Encrypted;
	hmac: string;
	secrets: Record<string, Encrypted>;
};

/**
 * The folder Hardhat keeps the user's keystores in: `config` of the `env-paths` package, for the name
 * `hardhat`.
 */
export function hardhatConfigFolder(): string {
	const home = os.homedir();
	switch (process.platform) {
		case 'darwin':
			return path.join(home, 'Library', 'Preferences', 'hardhat-nodejs');
		case 'win32':
			return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'hardhat-nodejs', 'Config');
		default:
			return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'hardhat-nodejs');
	}
}

/**
 * Looks a name up in the development keystore, then in the production one. A file is read, and a
 * password asked for, at most once, whatever came of it.
 */
export function createHardhatKeystoreResolver(promptExecutor: PromptExecutor): ConfigurationVariableResolver {
	const folder = hardhatConfigFolder();
	const productionFile = path.join(folder, 'keystore.json');

	// Hardhat makes this password up itself, and keeps it next to the keystore.
	const development = keystoreAt(path.join(folder, 'dev.keystore.json'), () =>
		readText(path.join(folder, 'hardhat.checksum')),
	);
	const production = keystoreAt(productionFile, async (name) => {
		if (process.env.HH_TEST === 'true') {
			throw new Error(`it is in Hardhat's keystore (${productionFile}), which is not read during a Hardhat test run`);
		}
		if (!promptExecutor.promptSecret) {
			throw new Error(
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
			throw new Error(`no password was given for Hardhat's keystore (${productionFile})`);
		}
		return answer.value;
	});

	return async (name) => (await development(name)) ?? (await production(name));
}

/** One keystore. `getPassword` is told the variable it is needed for. */
function keystoreAt(file: string, getPassword: (name: string) => Promise<string>): ConfigurationVariableResolver {
	let content: Promise<KeystoreFile | undefined> | undefined;
	let decrypt: Promise<(name: string) => string> | undefined;
	return async (name) => {
		content ??= readKeystore(file);
		const keystore = await content;
		// The names are not encrypted, so nobody is asked for the password of a keystore without this one.
		if (!keystore || !Object.hasOwn(keystore.secrets, name)) {
			return undefined;
		}
		decrypt ??= getPassword(name).then((password) => openKeystore(file, keystore, password));
		return (await decrypt)(name);
	};
}

async function readText(file: string): Promise<string> {
	try {
		return await readFile(file, 'utf8');
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		throw Object.assign(new Error(`${file} could not be read (${code})`), {code});
	}
}

/** The keystore in `file`, not yet verified; `undefined` when there is no such file. */
async function readKeystore(file: string): Promise<KeystoreFile | undefined> {
	let text: string;
	try {
		text = await readText(file);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
			return undefined;
		}
		throw err;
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
		throw new Error(
			`${file} has the version ${JSON.stringify(version.slice(0, 40))}, and rocketh reads only "${KEYSTORE_VERSION}"`,
		);
	}
	if (!isKeystore(content)) {
		throw malformed(file);
	}
	return content;
}

function malformed(file: string): Error {
	return new Error(`${file} is not a keystore Hardhat wrote, or is damaged`);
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

/** Opens a keystore with its password and verifies it, giving what decrypts one of its secrets. */
async function openKeystore(file: string, keystore: KeystoreFile, password: string): Promise<(name: string) => string> {
	const {gcmsiv} = await import('@noble/ciphers/aes');
	// Throws when the key is not the right one, or when what was encrypted has changed.
	const decrypt = (key: Uint8Array, {iv, cypherText}: Encrypted) =>
		Buffer.from(gcmsiv(key, Buffer.from(iv, 'hex')).decrypt(Buffer.from(cypherText, 'hex'))).toString('utf8');

	const masterKey = await deriveMasterKey(password, Buffer.from(keystore.crypto.masterKeyDerivation.salt, 'hex'));
	let hmacKey: Buffer;
	try {
		hmacKey = Buffer.from(decrypt(masterKey, keystore.hmacKey), 'hex');
	} catch {
		throw new Error(`the password is wrong, or ${file} is damaged`);
	}

	const changed = () => new Error(`${file} was changed or damaged after Hardhat wrote it, so nothing in it is used`);
	const expected = createHmac('sha256', hmacKey).update(contentUnderHmac(keystore)).digest();
	const written = Buffer.from(keystore.hmac, 'hex');
	if (written.length !== expected.length || !timingSafeEqual(written, expected)) {
		throw changed();
	}
	try {
		const dataKey = Buffer.from(decrypt(masterKey, keystore.dataEncryptionKey), 'hex');
		return (name) => {
			try {
				return decrypt(dataKey, keystore.secrets[name]);
			} catch {
				throw changed();
			}
		};
	} catch {
		throw changed();
	}
}

function deriveMasterKey(password: string, salt: Buffer): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		// `maxmem` because these parameters need 128 MiB, more than Node allows by default.
		const parameters = {N: 131_072, r: 8, p: 1, maxmem: 256 * 1024 * 1024};
		scrypt(password.normalize('NFKC'), salt, 32, parameters, (err, key) => (err ? reject(err) : resolve(key)));
	});
}

/** What the HMAC is computed over: the file without it, as JSON with the keys of every object sorted. */
function contentUnderHmac(keystore: KeystoreFile): string {
	return JSON.stringify({...keystore, hmac: undefined}, (_, value: unknown) =>
		isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value,
	);
}
