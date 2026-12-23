import {sha256, toHex} from 'viem';
import {ENGLISH_WORDS} from './bip39-english.js';

/**
 * Why a BIP-39 phrase of a valid length cannot be the English one it looks like, or `undefined`. Any
 * phrase of the right length derives SOME accounts, so without this a typo gives other addresses and no
 * error. The message says at which position a word is wrong and never the word, which is a typo away from
 * the secret.
 *
 * A phrase is English when MORE THAN HALF of its words are in the English list. Any other is not
 * checked: the French list shares a hundred words with the English one, so a French phrase often holds
 * one, and is very unlikely to reach half.
 *
 * Reached only from `local-signer.ts`, which is loaded lazily: the word list is a few KB.
 */
export function unusableEnglishPhrase(words: readonly string[], label: string): string | undefined {
	// In any case, so that a phrase in capitals is refused rather than taken for another language.
	const known = words.filter((word) => ENGLISH_WORDS.includes(word.toLowerCase()));
	if (known.length * 2 <= words.length) {
		return undefined;
	}
	const indexes = words.map((word) => ENGLISH_WORDS.indexOf(word));
	const unknown = indexes.flatMap((index, position) => (index < 0 ? [position + 1] : []));
	if (unknown.length > 0) {
		const capitals = known.some((word) => !ENGLISH_WORDS.includes(word)) ? ', whose words must be lower case' : '';
		return unknown.length === 1
			? `the word at position ${unknown[0]} of ${label} is not in the English BIP-39 list${capitals}`
			: `the words at positions ${unknown.join(', ')} of ${label} are not in the English BIP-39 list${capitals}`;
	}
	return hasValidChecksum(indexes)
		? undefined
		: `${label} fails the BIP-39 checksum: a word is wrong, or the words are in another order`;
}

/**
 * BIP-39: each word is 11 bits, and the last bit of every 33 belongs to the checksum, which is the
 * first bits of the SHA-256 of the others. `viem/accounts` exports no such check.
 */
function hasValidChecksum(indexes: readonly number[]): boolean {
	const checksumLength = indexes.length / 3;
	const bits = indexes.reduce((all, index) => (all << 11n) | BigInt(index), 0n);
	const entropy = toHex(bits >> BigInt(checksumLength), {size: (indexes.length * 11 - checksumLength) / 8});
	const checksum = bits & ((1n << BigInt(checksumLength)) - 1n);
	return BigInt(sha256(entropy, 'bytes')[0] >> (8 - checksumLength)) === checksum;
}
