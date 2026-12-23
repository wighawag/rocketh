import {Command, CommanderError} from 'commander';
import type {PromptExecutor, SecretPromptRequest} from '@rocketh/core/types';
import {
	createDevelopmentPassword,
	createKeystore,
	KeystoreError,
	keystoreLocation,
	openKeystore,
	readDevelopmentPassword,
	readKeystore,
	replaceKeystore,
	type KeystoreFile,
	type KeystoreLocation,
	type OpenKeystore,
} from './environment/hardhat-keystore.js';
import {createNodePromptExecutor, RefusedSecretError} from './environment/prompt.js';

/** Where the command writes. A parameter, so a test can capture both. */
export type KeystoreCLIOutput = {
	print(message: string): void;
	error(message: string): void;
};

const processOutput: KeystoreCLIOutput = {
	print: (message) => console.log(message),
	error: (message) => console.error(message),
};

type AskSecret = (message: string) => Promise<string>;

const TYPED_AT_THE_PROMPT =
	'A secret is typed when it is asked for, never given on the command line, where the shell keeps it in its history.';

/**
 * `rocketh keystore <argv>`: Hardhat's `keystore` tasks, for a project without Hardhat (ADR 0028).
 * Returns the exit code.
 *
 * A program of its own rather than a subcommand of `rocketh`, whose `-e` is required.
 */
export async function runKeystoreCLI(
	argv: readonly string[],
	promptExecutor: Pick<PromptExecutor, 'promptSecret'> = createNodePromptExecutor(),
	output: KeystoreCLIOutput = processOutput,
): Promise<number> {
	try {
		await buildKeystoreProgram(promptExecutor, output).parseAsync(argv, {from: 'user'});
		return 0;
	} catch (err) {
		if (err instanceof CommanderError) {
			// Commander wrote the help itself.
			if (!err.code.startsWith('commander.help')) {
				output.error(usageProblem(err));
			}
			return err.exitCode;
		}
		if (err instanceof KeystoreError) {
			output.error(err.message);
			return 1;
		}
		if (err instanceof RefusedSecretError) {
			output.error(`Refused: ${err.message} Nothing was changed.`);
			return 1;
		}
		throw err;
	}
}

/** Commander quotes what it refuses, which may be a secret. */
function usageProblem({code, message}: CommanderError): string {
	switch (code) {
		case 'commander.unknownCommand':
			return 'Unknown command (not shown, in case it is a secret). The commands are set, list, delete and path.';
		case 'commander.unknownOption':
		case 'commander.excessArguments':
			return `Unknown option, or one argument too many (not shown, in case it is a secret). ${TYPED_AT_THE_PROMPT}`;
		default:
			return message;
	}
}

function buildKeystoreProgram(
	promptExecutor: Pick<PromptExecutor, 'promptSecret'>,
	{print, error}: KeystoreCLIOutput,
): Command {
	const askSecret = secretPrompt(promptExecutor);
	const DEV = ['--dev', 'use the development keystore instead of the production one'] as const;

	const program = new Command()
		.name('rocketh keystore')
		.description(
			"store secrets in Hardhat's keystore, encrypted, for `configVariable('<name>')` in rocketh/config.ts to use (Hardhat is not needed)",
		)
		.exitOverride()
		.configureOutput({
			writeOut: (text) => print(text.trimEnd()),
			writeErr: (text) => error(text.trimEnd()),
			outputError: () => {}, // see `usageProblem`
		});

	program
		.command('set')
		.description('store a secret, which is asked for, under a name')
		.argument('<name>', 'the name to store it under')
		.option(...DEV)
		.option('--force', 'replace the secret if the name already exists')
		.action(async (name: string, {dev, force}: {dev?: true; force?: true}) => {
			checkName(name);
			const location = keystoreLocation({dev});
			const {kind, file} = location;
			const ask = askSecret();
			const keystore = await readKeystore(file);
			let opened: OpenKeystore | undefined;
			let newPassword: string | undefined;
			if (keystore) {
				opened = await openKeystore(file, keystore, await passwordOf(location, askSecret));
				if (!force && Object.hasOwn(keystore.secrets, name)) {
					throw new KeystoreError(
						`The key "${name}" already exists in the ${kind} keystore. Use the --force flag to overwrite it.`,
					);
				}
			} else if (!dev) {
				newPassword = await askNewPassword(ask, {print, error});
			}
			const secret = await ask(`Secret to store as ${name} in the ${kind} keystore`);
			if (secret.trim() === '') {
				throw new KeystoreError('The secret cannot be empty. Nothing was changed.');
			}
			opened ??= await createKeystore(file, newPassword ?? (await createDevelopmentPassword()));
			await replaceKeystore(file, keystore, opened.withSecret(name, secret));
			print(`Key "${name}" set in the ${kind} keystore`);
		});

	program
		.command('list')
		.description('list the names of the secrets, asking for no password')
		.option(...DEV)
		.action(async ({dev}: {dev?: true}) => {
			const location = keystoreLocation({dev});
			const names = Object.keys((await existingKeystore(location)).secrets);
			print(
				names.length === 0
					? `The ${location.kind} keystore does not contain any keys.`
					: [`Keys in the ${location.kind} keystore:`, ...names].join('\n'),
			);
		});

	program
		.command('delete')
		.description('delete a secret')
		.argument('<name>', 'the name it is stored under')
		.option(...DEV)
		.option('--force', 'do not fail if there is no such name')
		.action(async (name: string, {dev, force}: {dev?: true; force?: true}) => {
			const location = keystoreLocation({dev});
			const {kind, file} = location;
			const keystore = await existingKeystore(location);
			const opened = await openKeystore(file, keystore, await passwordOf(location, askSecret));
			if (!Object.hasOwn(keystore.secrets, name)) {
				if (force) {
					return;
				}
				const key = isName(name) ? `Key "${name}"` : 'A key of that name (not shown, in case it is a secret) was';
				throw new KeystoreError(`${key} not found in the ${kind} keystore`);
			}
			await replaceKeystore(file, keystore, opened.withoutSecret(name));
			print(`Key "${name}" deleted from the ${kind} keystore`);
		});

	program
		.command('path')
		.description('print where the keystore is')
		.option(...DEV)
		.action(({dev}: {dev?: true}) => print(keystoreLocation({dev}).file));

	return program;
}

/**
 * Whether this is a name Hardhat stores a secret under and rocketh looks one up by (core's
 * `isVariableName`), and not a key given in its place. `__proto__` is left out because Hardhat could not
 * verify the keystore any more: it sorts the names by assigning them to an object.
 */
function isName(name: string): boolean {
	return /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) && !/[0-9a-fA-F]{41}/.test(name) && name !== '__proto__';
}

function checkName(name: string): void {
	if (!isName(name)) {
		throw new KeystoreError(
			'This cannot be the name of a secret (not shown, in case it is the secret itself): a name is at most 64 ' +
				`letters, digits and \`_\`, and does not start with a digit. ${TYPED_AT_THE_PROMPT}`,
		);
	}
}

async function existingKeystore({kind, file}: KeystoreLocation): Promise<KeystoreFile> {
	const keystore = await readKeystore(file);
	if (!keystore) {
		const flag = kind === 'development' ? ' --dev' : '';
		throw new KeystoreError(`No ${kind} keystore found. Create one with \`rocketh keystore set <name>${flag}\`.`);
	}
	return keystore;
}

function passwordOf({kind}: KeystoreLocation, askSecret: () => AskSecret): Promise<string> {
	return kind === 'development' ? readDevelopmentPassword() : askSecret()('Password of the production keystore');
}

/** Hardhat's rule for a password, asked for as Hardhat does: twice, and again while it is not right. */
async function askNewPassword(ask: AskSecret, {print, error}: KeystoreCLIOutput): Promise<string> {
	print(
		"There is no production keystore yet, so choose its password. Every project of yours uses this keystore, Hardhat's too.",
	);
	for (;;) {
		const password = await ask('New password, of at least 8 characters');
		if (!/^.{8,}$/.test(password)) {
			error('The password must have at least 8 characters.');
		} else if ((await ask('The same password again')) !== password) {
			error('The two passwords are not the same.');
		} else {
			return password;
		}
	}
}

/** Gives the way to ask, once a command knows it needs one; refused when nobody can answer. */
function secretPrompt({promptSecret}: Pick<PromptExecutor, 'promptSecret'>): () => AskSecret {
	return () => {
		if (!promptSecret) {
			throw new KeystoreError(
				'This needs a terminal: a password or a secret is typed when it is asked for, never given as an argument or through a pipe.',
			);
		}
		return async (message) => {
			const request: SecretPromptRequest = {type: 'secret', name: 'secret', message};
			const answer = await promptSecret(request);
			if ('cancelled' in answer) {
				throw new KeystoreError('Cancelled: nothing was changed.');
			}
			return answer.value;
		};
	};
}
