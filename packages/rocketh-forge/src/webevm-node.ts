/**
 * The hook that gives webevm-node the Solidity lines of a call that failed: `webevm-node --hook
 * @rocketh/forge/webevm-node`, in the folder of `foundry.toml`. It reads what `forge build` made, again
 * after each build.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {SolidityBuild} from '@rocketh/core/solidity-trace';
import {readFoundryConfig} from './foundry-config.js';
import {readSolidityBuild} from './solidity-build.js';

/** What webevm-node asks of a hook, of which this is the part that is used. */
export type SolidityBuildHook = {solidityBuild(): SolidityBuild | undefined};

export default function forgeBuild(): SolidityBuildHook {
	let last: {madeAt: number; build: SolidityBuild | undefined} | undefined;
	return {
		solidityBuild() {
			const config = readFoundryConfig();
			// forge writes it at the end of each build
			const cache = path.resolve(config.root, config.cache, 'solidity-files-cache.json');
			const madeAt = fs.statSync(cache, {throwIfNoEntry: false})?.mtimeMs;
			if (madeAt === undefined) {
				return readSolidityBuild();
			}
			if (last?.madeAt !== madeAt) {
				last = {madeAt, build: readSolidityBuild()};
			}
			return last.build;
		},
	};
}
