/**
 * `resolveExportPaths`: the one format vocabulary every export path goes through (`rocketh-export
 * --out`, and later the deploy commands' `--export`). The EXTENSION picks the object form,
 * `namedExports` turns a `.ts` / `.js` path into the module form, and every refusal is raised here,
 * on the arguments alone, so a caller can validate a path list before it does any work.
 */
import {describe, it, expect} from 'vitest';
import {ExportError, InvalidExportPathError, resolveExportPaths} from '../src/index.js';

describe('@rocketh/node - resolveExportPaths', () => {
	it('sorts paths into the object forms by extension', () => {
		expect(resolveExportPaths(['a.ts', 'dir/b.js', 'c.json', 'd.ts'])).toEqual({
			ts: ['a.ts', 'd.ts'],
			js: ['dir/b.js'],
			json: ['c.json'],
			tsm: [],
			jsm: [],
		});
	});

	it('sorts .ts / .js paths into the module forms with namedExports', () => {
		expect(resolveExportPaths(['a.ts', 'b.js'], {namedExports: true})).toEqual({
			ts: [],
			js: [],
			json: [],
			tsm: ['a.ts'],
			jsm: ['b.js'],
		});
	});

	it('refuses an unknown extension, naming every offender and the accepted extensions', () => {
		const error = (() => {
			try {
				resolveExportPaths(['ok.ts', 'deployments.mjs', 'no-extension']);
			} catch (err) {
				return err;
			}
		})() as InvalidExportPathError;

		expect(error).toBeInstanceOf(InvalidExportPathError);
		// The CLI prints an `ExportError` as a message and exits 1.
		expect(error).toBeInstanceOf(ExportError);
		expect(error.reason).toBe('unknown-extension');
		expect(error.paths).toEqual(['deployments.mjs', 'no-extension']);
		expect(error.message).toContain('deployments.mjs');
		expect(error.message).toContain('.ts, .js, .json');
	});

	it('refuses namedExports with a .json path: JSON has no named exports', () => {
		expect(() => resolveExportPaths(['a.ts', 'b.json'], {namedExports: true})).toThrowError(
			expect.objectContaining({reason: 'named-exports-with-json', paths: ['b.json']}),
		);
	});

	it('refuses namedExports with no path to apply it to', () => {
		expect(() => resolveExportPaths([], {namedExports: true})).toThrowError(
			expect.objectContaining({reason: 'named-exports-without-paths'}),
		);
	});

	it('reports an unknown extension before the named-exports conflict', () => {
		expect(() => resolveExportPaths(['b.json', 'c.txt'], {namedExports: true})).toThrowError(
			expect.objectContaining({reason: 'unknown-extension', paths: ['c.txt']}),
		);
	});
});
