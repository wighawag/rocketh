/**
 * The type of a config export's `format` parameter: the published export data (ADR 0025), chosen by
 * the entry's `all`. Type-level assertions, enforced by `pnpm typecheck` (tests are type checked);
 * the runtime side is `@rocketh/node`'s `deploy-run-export-formatter.integration.test.ts`.
 *
 * - `all` absent or `true`: the keyed {@link ExportedDeploymentsByChain};
 * - `all: false`: the run's {@link ExportedDeployments};
 * - a formatter typed for the other shape is refused, and so is one returning no string;
 * - an entry with no `format` still takes a non-literal `all: boolean`.
 */
import {describe, it, expectTypeOf} from 'vitest';
import type {
	ExportedDeployments,
	ExportedDeploymentsByChain,
	ExportFormatter,
	ExportUserConfig,
	UserConfig,
} from '../src/types.js';

describe('UserConfig.export[].format', () => {
	it('receives the keyed all-environment object by default, and the single entry with all: false', () => {
		const config = {
			export: [
				{
					path: 'web/contracts.ts',
					format: (data) => {
						expectTypeOf(data).toEqualTypeOf<ExportedDeploymentsByChain>();
						return Object.keys(data).join(',');
					},
				},
				{
					path: 'web/all.ts',
					all: true,
					format: async (data) => {
						expectTypeOf(data).toEqualTypeOf<ExportedDeploymentsByChain>();
						return JSON.stringify(data);
					},
				},
				{
					path: 'web/current.ts',
					all: false,
					format: (data) => {
						expectTypeOf(data).toEqualTypeOf<ExportedDeployments>();
						return data.contracts.Token.address;
					},
				},
			],
		} as const satisfies UserConfig;
		void config;
	});

	it('refuses a formatter typed for the other shape, or returning no string', () => {
		// @ts-expect-error the default (all environments) hands the keyed object, not one entry
		const wrongForAll: ExportUserConfig = {path: 'a.ts', format: (data: ExportedDeployments) => data.name};
		// @ts-expect-error `all: false` hands one entry, not the keyed object
		const wrongForOne: ExportUserConfig = {
			path: 'a.ts',
			all: false,
			format: (data: ExportedDeploymentsByChain) => Object.keys(data).join(','),
		};
		// @ts-expect-error the formatter returns the file's contents: a string, or a promise of one
		const noString: ExportUserConfig = {path: 'a.ts', format: () => 42};
		void [wrongForAll, wrongForOne, noString];
	});

	it('keeps a non-literal all: boolean valid without format', () => {
		const all: boolean = Math.random() > 0.5;
		const entry: ExportUserConfig = {path: 'a.ts', all};
		void entry;
		expectTypeOf<ExportFormatter<ExportedDeployments>>().returns.toEqualTypeOf<string | Promise<string>>();
	});
});
