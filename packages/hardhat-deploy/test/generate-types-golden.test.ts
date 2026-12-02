import {describe, it, expect, afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {generateTypes} from '../src/generate-types.js';

/**
 * The typed artifacts hardhat-deploy generates must stay BYTE FOR BYTE what they were before the
 * generator was shared with `@rocketh/forge` (it now lives in `@rocketh/node/typed-artifacts`).
 *
 * `fixtures/typed-artifacts/expected/` was written by the generator as it was before that move, from
 * the hand-made Hardhat 3 artifacts in `fixtures/typed-artifacts/hardhat-out/`: two contracts named
 * `Counter` in different files, a linked library, an interface (no bytecode, so an ABI module only)
 * and a `.t.sol` test contract (skipped). Do NOT regenerate `expected/` to make this test pass: a
 * difference here is a change to every hardhat-deploy user's generated files.
 */
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'typed-artifacts');

function listFiles(folder: string): string[] {
	const result: string[] = [];
	const walk = (dir: string) => {
		for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
			} else {
				result.push(path.relative(folder, full));
			}
		}
	};
	walk(folder);
	return result.sort();
}

describe('hardhat-deploy typed artifacts', () => {
	let tmp: string | undefined;
	afterEach(() => {
		if (tmp) {
			fs.rmSync(tmp, {recursive: true, force: true});
			tmp = undefined;
		}
	});

	for (const mode of ['typescript', 'javascript'] as const) {
		it(`generates exactly the reference output in ${mode} mode`, async () => {
			tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hardhat-deploy-typed-artifacts-'));
			await generateTypes({artifacts: [path.join(fixtures, 'hardhat-out')]}, {destinations: [{folder: tmp, mode}]});

			const expectedFolder = path.join(fixtures, 'expected', mode);
			const expectedFiles = listFiles(expectedFolder);
			expect(listFiles(tmp)).toEqual(expectedFiles);
			for (const file of expectedFiles) {
				const actual = fs.readFileSync(path.join(tmp, file));
				const expected = fs.readFileSync(path.join(expectedFolder, file));
				expect(actual.equals(expected), `${mode}/${file} differs from the reference`).toBe(true);
			}
		});
	}
});
