import {loadEnv} from 'ldenv';

/**
 * Loads the `rocketh-verify` CLI's environment from the current directory: `.env`, the files its
 * `LDENV_EXTRA_FILES` names, `.env.local` and the mode's files. A value already in the
 * environment wins over every file.
 */
export function loadCliEnv(): Record<string, string> {
	return loadEnv();
}
