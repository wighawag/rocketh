/**
 * Whether a secret from the config is EMPTY: nothing at all, or the `undefined` / `null` a template
 * string makes of an unset environment variable (`privateKey:${process.env.DEPLOYER_PRIVATE_KEY}` with
 * the variable unset is `privateKey:undefined`). Such a value is not a secret, so it can be shown.
 */
export function isEmptySecret(value: string): boolean {
	const trimmed = value.trim();
	return trimmed === '' || trimmed === 'undefined' || trimmed === 'null';
}
