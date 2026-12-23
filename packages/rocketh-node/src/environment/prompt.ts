import {StringDecoder} from 'node:string_decoder';
import {setImmediate as nextInput, setTimeout as delay} from 'node:timers/promises';
import prompts from 'prompts';
import type {PromptExecutor, SecretPromptRequest, TextPromptAnswer, TextPromptRequest} from '@rocketh/core/types';

/**
 * The Node runtime's way of asking a human something, and the only one in this repo
 * that reaches a real person: `@rocketh/web` deliberately ships no text ability,
 * because a browser cannot sensibly ask a user to paste a transaction hash (ADR 0007).
 *
 * Supplying this on a run is what gives `env.canPromptForText()` a true answer — the
 * capability the interactive unknown-signer resolver needs.
 *
 * THE TEXT ABILITY, like the SECRET one a keystore's password is asked with, IS ONLY
 * SUPPLIED WHEN STDIN IS A TTY, and that gate lives HERE, in the runtime, rather than
 * inside `canPromptForText()`, which stays pure method presence (ADR 0007). A runtime
 * knows whether IT can reach a human; the capability check only asks whether the
 * ability was supplied. Where stdin is not a terminal the ability is simply absent, so
 * the policy falls through the same degrade path a capability-less runtime takes and a
 * CI run throws instead of prompting.
 *
 * The gate is not defensive tidiness: `prompts@2.4.2` against a non-TTY stdin NEVER
 * SETTLES. Measured in `docs/spikes/ask-policy-interactive-resolver/prompts-non-tty-behaviour.md`,
 * `stdin` from `/dev/null` leaves the promise for ever pending (node then exits when
 * the event loop drains, with no error and no output), and an open pipe with no data
 * hangs indefinitely. It never rejects, so a `try`/`catch` around the call cannot save
 * such a run: only not asking can.
 *
 * THE CONFIRM PROMPT SHARES THAT HAZARD AND ANSWERS IT DIFFERENTLY: it is still
 * supplied without a terminal (its absence is not a capability signal — nothing
 * branches on `prompt` being present, and every runtime has one), so it REFUSES
 * instead, throwing a message that names the question it could not ask and the flag
 * that skips it. Degrading silently is not available here: the two call sites
 * (`--reset` and the gas-price confirmation, behind `askBeforeReset` / `askBeforeRun`) treat
 * "not confirmed" as `exit()`, so a guessed answer either destroys deployments nobody
 * agreed to destroy or aborts a run for a question nobody was asked.
 */
export function createNodePromptExecutor(options?: {
	/**
	 * Can this process reach a human on its stdin? Injectable ONLY so a test can drive
	 * both sides of the gate; production always reads the real stdin.
	 */
	isStdinInteractive?: () => boolean;
}): PromptExecutor {
	const isStdinInteractive = options?.isStdinInteractive ?? (() => process.stdin.isTTY === true);

	const executor: PromptExecutor = {
		async prompt(request: {type: 'confirm'; name: string; message: string}) {
			if (!isStdinInteractive()) {
				throw new Error(
					`Cannot ask for confirmation: stdin is not a terminal, so there is nobody to answer.\n` +
						`The question was:\n${request.message}\n\n` +
						`Re-run with a terminal attached, or run non-interactively with \`--skip-prompts\`, ` +
						`which skips every confirmation (and forces \`--on-unknown-signer throw\`).`,
				);
			}
			const answer = await prompts<string>(request);
			// `prompts` keys its answer object BY `request.name`, so read it by name — exactly as
			// `promptText` below does. Reading a fixed `.proceed` key worked only because both
			// call sites happen to pass `name: 'proceed'`; a confirm named anything else read
			// `undefined` and was treated as "do not proceed", i.e. it silently called `exit()`.
			//
			// The `=== true` is the other half of that: an ABSENT key (the Ctrl-C abort, where
			// `prompts` resolves with nothing rather than rejecting) must read as "do not
			// proceed", and the declared return type says `boolean`, not `boolean | undefined`.
			return {
				proceed: answer[request.name] === true,
			};
		},
		exit() {
			process.exit();
		},
	};

	if (isStdinInteractive()) {
		// `request` is handed to `prompts` WHOLE, which is what carries the optional `initial`
		// through: `prompts` accepts it natively on a text prompt. Beware what it means there,
		// because "pre-filled" oversells it. `initial` renders GREYED as a placeholder and
		// becomes the answer only when the human submits an untouched line (`TextPrompt.submit`
		// does `this.value = this.value || this.initial`); typing replaces it wholesale, and the
		// right-arrow / tab key pulls it into the editable buffer (`TextPrompt.next`). So enter
		// means "try that same hash again", which is exactly what the interactive re-ask wants.
		// CTRL-C IS UNAFFECTED: an aborted text prompt REJECTS, so `prompts` returns with the
		// key absent and the abort still reads as a cancellation rather than as the offered
		// value. This is also why `initial` is documented as a HINT on `TextPromptRequest`: a
		// runtime with no equivalent may ignore it and stay correct.
		executor.promptText = async (request: TextPromptRequest) => {
			const answer = await prompts<string>(request);
			// `prompts` keys its answer object BY `request.name`, so read it by name. Reading a
			// fixed key here would make every prompt not named that silently answer `undefined`.
			return textAnswer(answer[request.name]);
		};
		// `invisible` rather than `password`, which shows one `*` per character, and so the length.
		executor.promptSecret = async ({name, message}: SecretPromptRequest) => {
			const input = watchSecretInput(process.stdin);
			try {
				const answer = textAnswer(
					// `validate` runs on Enter, while the prompt still takes input.
					(await prompts<string>({type: 'invisible', name, message, validate: input.untilQuiet}))[name],
				);
				if ('value' in answer && input.isRefused()) {
					throw new RefusedSecretError();
				}
				return answer;
			} finally {
				input.stop();
			}
		};
	}

	return executor;
}

/** What was entered at a secret prompt is not what the prompt would answer. */
export class RefusedSecretError extends Error {
	override readonly name = 'RefusedSecretError';
	constructor() {
		super(
			'what was entered has more than one line, a control character, a terminal escape sequence or an emoji, so it was not ' +
				'used (it is not shown). Type it, or paste it as one line of plain text.',
		);
	}
}

/** One chunk of input that `prompts` takes as it is: text, or keys it follows, and at most one line break after. */
const PLAIN_INPUT = /^(?:[^\p{Cc}\u{10000}-\u{10ffff}]*|(?:[\x01\x05\x08\x7f]|\x1b[[O][A-D])+)(\r\n?|\n)?$/u;
const MOVES_CURSOR_BACK = /\x01|\x1b[[O]D/;
const RIGHT_ARROW = /\x1b[[O]C/;

/** How long the terminal must send nothing after Enter for the input to be over. */
const QUIET_MS = 100;

/**
 * Watches what a secret prompt is given, because its answer does not tell. `prompts@2.4.2` takes a line
 * break for Enter and puts what follows in the same chunk BEFORE the first line, stores an escape sequence
 * it does not know as the text `undefined`, and drops or obeys other control characters. It counts a
 * character past U+FFFF (an emoji) as one where the string holds two, and puts what follows in its middle. The user sees
 * none of it.
 *
 * A key arrives as a chunk of its own, and a paste as one or more chunks of text. So an arrow key or a
 * backspace is fine alone and refused inside text, where it was pasted.
 */
function watchSecretInput(stdin: NodeJS.ReadStream) {
	const decoder = new StringDecoder('utf8');
	let chunks = 0;
	let refused = false;
	let cursorMoved = false;
	let lineBreak: string | undefined;
	let quiet: Promise<true> | undefined;

	const onData = (data: Buffer) => {
		const chunk = decoder.write(data);
		chunks++;
		if (lineBreak !== undefined) {
			// After the line, only the second half of its CRLF.
			refused ||= lineBreak !== '\r' || chunk !== '\n';
			lineBreak = '\r\n';
			return;
		}
		const plain = PLAIN_INPUT.exec(chunk);
		cursorMoved ||= MOVES_CURSOR_BACK.test(chunk);
		// `prompts` ignores the right arrow when it shows nothing, so the cursor is not where the user has it.
		refused ||= !plain || (cursorMoved && RIGHT_ARROW.test(chunk));
		lineBreak = plain?.[1];
	};
	stdin.on('data', onData);

	async function waitUntilQuiet(): Promise<true> {
		let before: number;
		do {
			before = chunks;
			await delay(QUIET_MS);
			// Timers run before input that is already there is read, which matters on a busy machine.
			await nextInput();
		} while (chunks !== before);
		return true;
	}

	return {
		/**
		 * Lets the rest of a paste arrive, so that it is seen here and does not reach the next prompt or the
		 * shell. ONE promise for both halves of a CRLF, each of which submits: apart, the second would take
		 * the terminal out of raw mode while the next prompt is open, and it would show what is typed there.
		 */
		untilQuiet: () => (quiet ??= waitUntilQuiet()),
		isRefused: () => refused,
		stop: () => void stdin.off('data', onData),
	};
}

function textAnswer(value: unknown): TextPromptAnswer {
	if (typeof value !== 'string') {
		// The user aborted (Ctrl-C): `prompts` resolves with the key absent.
		return {cancelled: true};
	}
	// An EMPTY string is a VALUE, not a cancellation: this is a generic text primitive and
	// only the caller knows what its prompt can accept, so the caller validates (a resolver
	// asking for a transaction hash rejects `''` itself). See `TextPromptAnswer`.
	return {value};
}
