import {PassThrough} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';
import {vi} from 'vitest';

/**
 * A terminal in place of the process's own, for a test that types into the real `prompts` library, which
 * reads `process.stdin` and writes to `process.stdout`. Undone by `vi.restoreAllMocks()`.
 */
export function useTypedTerminal() {
	let shown = '';
	let raw = false;
	const stdin = Object.assign(new PassThrough(), {
		isTTY: true,
		setRawMode(mode: boolean) {
			raw = mode;
		},
	});
	const stdout = new PassThrough();
	stdout.on('data', (chunk) => (shown += chunk));
	vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as unknown as typeof process.stdin);
	vi.spyOn(process, 'stdout', 'get').mockReturnValue(stdout as unknown as typeof process.stdout);

	return {
		/** Everything written to the terminal. */
		shown: () => shown,
		/** Whether the terminal leaves what is typed to the program, and so shows none of it itself. */
		isRaw: () => raw,
		/** Waits for the prompt with this message, then sends each chunk on its own, a little apart. */
		async type(message: string, chunks: (string | Buffer)[]) {
			await vi.waitFor(
				() => {
					if (!shown.includes(message)) throw new Error(`"${message}" was not asked`);
				},
				{timeout: 20_000, interval: 5},
			);
			for (const chunk of chunks) {
				stdin.write(chunk);
				await delay(10);
			}
		},
	};
}
