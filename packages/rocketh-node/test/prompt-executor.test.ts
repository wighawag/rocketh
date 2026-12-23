import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';

/**
 * `@rocketh/node`'s `PromptExecutor` is the one runtime in this repo where a human is
 * actually reachable, so it is where the optional text ability is implemented (the
 * browser deliberately has none — ADR 0007).
 *
 * The `prompts` library keys its answer object BY the request's `name`. BOTH abilities
 * therefore read the answer by name: the confirm used to read a fixed `.proceed` key and
 * worked only because both of its call sites happen to pass `name: 'proceed'`, so a
 * confirm named anything else silently received `undefined` and was treated as "do not
 * proceed" (i.e. it exited the run). These tests drive both abilities with a name that is
 * NOT `proceed` precisely so that mistake cannot come back.
 *
 * The ability is also GATED ON A TTY here rather than in `canPromptForText()`, because
 * `prompts` against a non-TTY stdin never settles at all (measured in
 * `docs/spikes/ask-policy-interactive-resolver/prompts-non-tty-behaviour.md`), so no
 * amount of error handling downstream could rescue such a run. The gate is driven from
 * both sides below through the injected probe, since the test process's own stdin is
 * not a terminal.
 */

const promptsMock = vi.hoisted(() => vi.fn());
vi.mock('prompts', () => ({default: promptsMock}));

import {createNodePromptExecutor} from '../src/environment/prompt.js';
import {useTypedTerminal} from './support/typed-terminal.js';

/** The executor as a run with a real terminal gets it: the text ability is supplied. */
function interactiveExecutor() {
	return createNodePromptExecutor({isStdinInteractive: () => true});
}

describe('@rocketh/node - prompt executor', () => {
	beforeEach(() => {
		promptsMock.mockReset();
	});

	describe('the TTY gate on the text ability', () => {
		/**
		 * THE CI CASE. With stdin not a terminal the text ability is ABSENT, which is the
		 * capability signal (ADR 0007): `env.canPromptForText()` answers false and the
		 * unknown-signer policy degrades to `throw`. `prompts` is never called, which is
		 * the whole point: calling it would hang the run for ever.
		 */
		it('does NOT supply promptText when stdin is not a TTY', () => {
			const executor = createNodePromptExecutor({isStdinInteractive: () => false});

			expect(executor.promptText).toBeUndefined();
			expect(promptsMock).not.toHaveBeenCalled();
		});

		it('supplies promptText when stdin IS a TTY', () => {
			expect(interactiveExecutor().promptText).toBeTypeOf('function');
		});

		/**
		 * The confirm is still SUPPLIED either way — its presence is not a capability signal,
		 * nothing branches on it, and every runtime has one. What changes without a terminal
		 * is that calling it REFUSES (see the `prompt (confirm)` block below) rather than
		 * hanging on a `prompts` promise that never settles.
		 */
		it('still supplies the confirm prompt either way', () => {
			expect(createNodePromptExecutor({isStdinInteractive: () => false}).prompt).toBeTypeOf('function');
			expect(interactiveExecutor().prompt).toBeTypeOf('function');
		});

		/** Production reads the real stdin, and the test process's stdin is not a terminal. */
		it('defaults to the process stdin, which in a non-interactive run has no text ability', () => {
			const wasTTY = process.stdin.isTTY;
			try {
				(process.stdin as {isTTY?: boolean}).isTTY = false;
				expect(createNodePromptExecutor().promptText).toBeUndefined();
				(process.stdin as {isTTY?: boolean}).isTTY = true;
				expect(createNodePromptExecutor().promptText).toBeTypeOf('function');
			} finally {
				(process.stdin as {isTTY?: boolean}).isTTY = wasTTY;
			}
		});
	});

	describe('promptText', () => {
		it('reads the answer keyed by the request name, not by a fixed key', async () => {
			// what `prompts` really returns for `{type: 'text', name: 'txHash'}`
			promptsMock.mockResolvedValue({txHash: '0xdeadbeef'});

			const answer = await interactiveExecutor().promptText!({
				type: 'text',
				name: 'txHash',
				message: 'paste the transaction hash',
			});

			expect(answer).toEqual({value: '0xdeadbeef'});
		});

		it('passes the request through to the prompts library verbatim', async () => {
			promptsMock.mockResolvedValue({txHash: '0x1'});
			const request = {type: 'text', name: 'txHash', message: 'paste the transaction hash'} as const;

			await interactiveExecutor().promptText!(request);

			expect(promptsMock).toHaveBeenCalledWith(request);
		});

		/**
		 * THE PRE-FILL. A re-ask ("that hash is not one this node knows — try again") offers
		 * the previous answer back, and `prompts` has native support for exactly that: an
		 * `initial` on a text prompt renders greyed and becomes the answer when the human
		 * submits an untouched line, so pressing enter means "try that same hash again".
		 * Reaching the library is all this runtime has to do, and all it does.
		 */
		it('passes a pre-filled initial value through to the prompts library', async () => {
			promptsMock.mockResolvedValue({txHash: '0xdeadbeef'});

			const answer = await interactiveExecutor().promptText!({
				type: 'text',
				name: 'txHash',
				message: 'paste the transaction hash',
				initial: '0xdeadbeef',
			});

			expect(promptsMock).toHaveBeenCalledWith({
				type: 'text',
				name: 'txHash',
				message: 'paste the transaction hash',
				initial: '0xdeadbeef',
			});
			expect(answer).toEqual({value: '0xdeadbeef'});
		});

		it('reports cancellation when the user aborts (prompts answers nothing)', async () => {
			// Ctrl-C: `prompts` resolves with the key absent rather than rejecting.
			promptsMock.mockResolvedValue({});

			const answer = await interactiveExecutor().promptText!({
				type: 'text',
				name: 'txHash',
				message: 'paste the transaction hash',
			});

			expect(answer).toEqual({cancelled: true});
		});

		it('treats an empty answer as a value, leaving validation to the caller', async () => {
			promptsMock.mockResolvedValue({txHash: ''});

			const answer = await interactiveExecutor().promptText!({
				type: 'text',
				name: 'txHash',
				message: 'paste the transaction hash',
			});

			expect(answer).toEqual({value: ''});
		});
	});

	describe('promptSecret', () => {
		const request = {type: 'secret', name: 'password', message: 'The password?'} as const;

		/** The real `prompts` library, typed into. */
		let terminal: ReturnType<typeof useTypedTerminal>;
		beforeEach(async () => {
			const {default: prompts} = await vi.importActual<{default: typeof import('prompts')}>('prompts');
			promptsMock.mockImplementation(prompts);
			terminal = useTypedTerminal();
		});
		afterEach(() => {
			vi.restoreAllMocks();
		});

		async function answerTo(...chunks: (string | Buffer)[]) {
			const [answer] = await Promise.allSettled([
				interactiveExecutor().promptSecret!(request),
				terminal.type(request.message, chunks),
			]);
			return answer.status === 'fulfilled' ? answer.value : (answer.reason as Error);
		}

		it('shows nothing of what is typed, not even its length', async () => {
			expect(await answerTo('hunter2-é', '\r')).toEqual({value: 'hunter2-é'});
			expect(terminal.shown()).toContain('The password?');
			expect(terminal.shown()).not.toMatch(/hunter2|h\S*u|\*/);
		});

		const LEFT = '\x1b[D';
		const E_ACUTE = Buffer.from('é');
		it.each<[string, (string | Buffer)[], string]>([
			['a line pasted, then Enter', ['one two', '\r'], 'one two'],
			['a line pasted with its line break', ['one two\n'], 'one two'],
			['a line pasted with a CR for its line break', ['one two\r'], 'one two'],
			['a line pasted with a CRLF', ['one two\r\n'], 'one two'],
			['a line pasted with a CRLF split in two', ['one two\r', '\n'], 'one two'],
			[
				'a long line that arrives in several chunks',
				['a'.repeat(4096), 'b'.repeat(10), '\r'],
				'a'.repeat(4096) + 'b'.repeat(10),
			],
			['a character split between two chunks', [E_ACUTE.subarray(0, 1), E_ACUTE.subarray(1), '\r'], 'é'],
			['keys typed one by one, with a backspace', ['a', 'x', '\x7f', 'b', '\r'], 'ab'],
			['arrow keys, to insert', ['a', 'c', LEFT, 'b', '\r'], 'abc'],
			['arrow keys in application mode', ['a', 'c', '\x1bOD', 'b', '\r'], 'abc'],
			['a key held down, whose repeats arrive together', ['bcd', LEFT + LEFT + LEFT, 'a', '\r'], 'abcd'],
			['arrow keys that have nowhere to go', ['a', '\x1b[C', '\x1b[A', '\x1b[B', 'b', '\r'], 'ab'],
			['Ctrl-A and Ctrl-E, to go to each end', ['b', '\x01', 'a', '\x05', 'c', '\r'], 'abc'],
		])('takes %s', async (_, chunks, value) => {
			expect(await answerTo(...chunks)).toEqual({value});
		});

		/**
		 * `prompts` returned another text for each of these (`secondfirst` for the first one), or the
		 * first line alone, and nobody could see it.
		 */
		it.each<[string, (string | Buffer)[]]>([
			['two lines', ['first\nsecond']],
			['two lines, the last one ended', ['first\r\nsecond\r\n']],
			['two lines, in two chunks', ['first\r', 'second\r']],
			['two lines, cut inside the CRLF', ['first\r', '\nsecond']],
			['two lines, cut before the line break', ['first', '\nsecond\n']],
			['a line break before the text', ['\nfirst\n']],
			['an empty line after the text', ['first\n\n']],
			['a bracketed paste', ['\x1b[200~first\x1b[201~', '\r']],
			['a bracketed paste cut inside its marker', ['\x1b[20', '0~first\x1b[201~', '\r']],
			['an arrow key inside a paste', ['firs\x1b[Dt', '\r']],
			['a colour', ['\x1b[31mfirst', '\r']],
			['an escape character alone inside a paste', ['fi\x1brst', '\r']],
			['a function key', ['first', '\x1b[15~', '\r']],
			// `prompts` ignores these, so what is typed next would not be where the user expects it.
			['the right arrow after the left one', ['firt', LEFT, 's', '\x1b[C', 'second', '\r']],
			['Home', ['irst', '\x1b[H', 'f', '\r']],
			['a tab', ['first\tsecond', '\r']],
			['a character that moves the cursor', ['first\x01second', '\r']],
			['a backspace inside a paste', ['firstx\x7f', '\r']],
			['a NUL', ['first\0', '\r']],
			['a control character past ASCII', ['first\x9bsecond', '\r']],
			['an emoji before text', ['\u{1f511}first', '\r']],
			['an emoji after text', ['first\u{1f511}', '\r']],
			[
				'an emoji cut between two chunks',
				[Buffer.from('first\u{1f511}').subarray(0, 7), Buffer.from('\u{1f511}').subarray(2), '\r'],
			],
		])('refuses %s, showing none of it', async (_, chunks) => {
			const refusal = await answerTo(...chunks);
			expect(refusal).toBeInstanceOf(Error);
			expect((refusal as Error).message).toMatch(
				/more than one line, a control character, a terminal escape sequence or an emoji/,
			);
			expect((refusal as Error).message + terminal.shown()).not.toMatch(/first|second/);
			expect(terminal.isRaw()).toBe(false);
		});

		it.each<[string, string[]]>([
			['Ctrl-C', ['typed', '\x03']],
			['Ctrl-C after something it would refuse', ['a\tb', '\x03']],
			['Escape', ['typed', '\x1b']],
		])('is cancelled by %s', async (_, chunks) => {
			expect(await answerTo(...chunks)).toEqual({cancelled: true});
		});

		/** A CRLF submits twice, and closing the first prompt again would make the terminal show the second. */
		it('keeps the next prompt hidden after a CRLF', async () => {
			const {promptSecret} = interactiveExecutor();
			const answers = (async () => [
				await promptSecret!(request),
				await promptSecret!({...request, message: 'Again?'}),
			])();
			await terminal.type(request.message, ['one\r\n']);
			await terminal.type('Again?', ['two']);
			await new Promise((resolve) => setTimeout(resolve, 50));
			expect(terminal.isRaw()).toBe(true);
			await terminal.type('Again?', ['\r\n']);
			expect(await answers).toEqual([{value: 'one'}, {value: 'two'}]);
		});

		it('is supplied on a terminal only, as promptText is', () => {
			expect(createNodePromptExecutor({isStdinInteractive: () => false}).promptSecret).toBeUndefined();
			expect(interactiveExecutor().promptSecret).toBeTypeOf('function');
		});

		it('reports cancellation when the user aborts, and an empty answer as a value', async () => {
			promptsMock.mockResolvedValueOnce({});
			expect(await interactiveExecutor().promptSecret!(request)).toEqual({cancelled: true});
			promptsMock.mockResolvedValueOnce({password: ''});
			expect(await interactiveExecutor().promptSecret!(request)).toEqual({value: ''});
		});
	});

	describe('prompt (confirm)', () => {
		it('still answers a confirm exactly as before', async () => {
			promptsMock.mockResolvedValue({proceed: false});

			const answer = await interactiveExecutor().prompt({
				type: 'confirm',
				name: 'proceed',
				message: 'Do you want to proceed?',
			});

			expect(answer).toEqual({proceed: false});
		});

		/**
		 * THE DEFECT THIS PINS: a confirm named anything other than `proceed` used to read
		 * `undefined` from the answer object and be treated as a refusal, so the run exited
		 * without the human ever having declined anything. Both current call sites pass
		 * `proceed`, which is why it was invisible.
		 */
		it('reads the answer keyed by the request name, not by a fixed key', async () => {
			promptsMock.mockResolvedValue({overwrite: true});

			const answer = await interactiveExecutor().prompt({
				type: 'confirm',
				name: 'overwrite',
				message: 'Overwrite?',
			});

			expect(answer).toEqual({proceed: true});
		});

		/**
		 * THE NON-TTY CASE. `prompts` against a non-TTY stdin never settles, so asking is not
		 * an option; and both call sites read "not confirmed" as `exit()`, so silently
		 * answering for the user is not one either. It therefore fails loudly, naming the
		 * question it could not ask and the flag that skips it. `prompts` is never called —
		 * that is what makes the run terminate instead of hanging.
		 */
		it('REFUSES to confirm when stdin is not a terminal, instead of hanging', async () => {
			const executor = createNodePromptExecutor({isStdinInteractive: () => false});

			await expect(
				executor.prompt({type: 'confirm', name: 'proceed', message: 'This will delete all deployments'}),
			).rejects.toThrow(/stdin is not a terminal/);
			await expect(
				executor.prompt({type: 'confirm', name: 'proceed', message: 'This will delete all deployments'}),
			).rejects.toThrow(/--skip-prompts/);
			// the question itself is reprinted, so the operator knows WHAT was being asked
			await expect(
				executor.prompt({type: 'confirm', name: 'proceed', message: 'This will delete all deployments'}),
			).rejects.toThrow(/This will delete all deployments/);

			expect(promptsMock).not.toHaveBeenCalled();
		});

		/** Ctrl-C: `prompts` resolves with the key absent, which must read as "do not proceed". */
		it('treats an aborted confirm as a refusal rather than as undefined', async () => {
			promptsMock.mockResolvedValue({});

			const answer = await interactiveExecutor().prompt({
				type: 'confirm',
				name: 'proceed',
				message: 'Do you want to proceed?',
			});

			expect(answer).toEqual({proceed: false});
		});
	});
});
