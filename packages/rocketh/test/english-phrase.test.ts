import {describe, expect, it} from 'vitest';
import {english, generateMnemonic} from 'viem/accounts';
import {ENGLISH_WORDS} from '../src/internal/bip39-english.js';
import {unusableEnglishPhrase} from '../src/internal/english-phrase.js';

/**
 * The check a mnemonic of `localAccounts` goes through. What a user sees of it is in
 * `packages/rocketh-deploy/test/local-accounts.integration.test.ts`; here it is held against viem's list
 * and its generator, which computes the same checksum with another implementation.
 */
describe('the check of an English phrase', () => {
	it('has the list viem has', () => {
		expect(ENGLISH_WORDS).toEqual(english);
	});

	it.each([128, 160, 192, 224, 256] as const)('accepts a generated phrase of %i bits', (strength) => {
		for (let i = 0; i < 20; i++) {
			expect(unusableEnglishPhrase(generateMnemonic(english, strength).split(' '), 'it')).toBeUndefined();
		}
	});

	it.each([
		// the vectors of BIP-39: the lowest and the highest entropy
		['abandon', 'about', 12],
		['zoo', 'wrong', 12],
		['abandon', 'art', 24],
		['zoo', 'vote', 24],
	])('accepts only the right last words after "%s", "%s" among them', (word, last, length) => {
		/** The last word of 12 holds 4 bits of checksum, and that of 24 holds 8: 1 in 16, or 1 in 256, passes. */
		const accepted = english.filter(
			(candidate) => !unusableEnglishPhrase([...Array(length - 1).fill(word), candidate], 'it'),
		);
		expect(accepted).toContain(last);
		expect(accepted).toHaveLength(length === 12 ? 128 : 8);
	});
});
