import {describe, it, expect} from 'vitest';
import {configVariable} from '../src/index.js';

/**
 * `configVariable` names a secret of `localAccounts` in `rocketh/config.ts` for a project without
 * Hardhat. Hardhat's returns the same object (checked against the real one in hardhat-deploy's tests).
 */
describe('configVariable', () => {
	it('is plain data naming the variable', () => {
		expect(configVariable('DEPLOYER_MNEMONIC')).toEqual({
			_type: 'ConfigurationVariable',
			name: 'DEPLOYER_MNEMONIC',
			format: '{variable}',
		});
		expect(configVariable('DEPLOYER_KEY', '0x{variable}').format).toBe('0x{variable}');
	});

	it('refuses a format that leaves the variable out, without quoting it: it may be the secret', () => {
		expect(() => configVariable('DEPLOYER_KEY', 'secretword')).toThrow(
			/^The format of a configuration variable must contain \{variable\}.$/,
		);
	});
});
