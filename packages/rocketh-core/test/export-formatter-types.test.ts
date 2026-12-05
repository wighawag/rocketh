/**
 * The type of a config export's `format`: the published export data (ADR 0025), every environment
 * keyed by chain id then environment name, and a context holding the environment the export is
 * written for. Type-level assertions, enforced by `pnpm typecheck` (tests are type checked); the
 * runtime side is `@rocketh/node`'s `deploy-run-export-formatter.integration.test.ts`.
 *
 * - the first parameter is the keyed {@link ExportedDeploymentsByChain};
 * - the second is `{environment}`, the selected environment's {@link ExportedDeployments}, or `undefined`;
 * - it returns the file's contents, or `undefined` to write nothing;
 * - a formatter typed for one environment's data, or returning no string, is refused;
 * - the removed `all` and `namedExports` fields are refused.
 */
import {describe, it, expectTypeOf} from 'vitest';
import type {
	ExportedDeployments,
	ExportedDeploymentsByChain,
	ExportFormatter,
	ExportFormatterContext,
	ExportUserConfig,
	UserConfig,
} from '../src/types.js';

describe('UserConfig.export[].format', () => {
	it('receives the keyed all-environment object, and the environment the export is for', () => {
		const config = {
			export: [
				{
					path: 'web/contracts.ts',
					format: (deployments) => {
						expectTypeOf(deployments).toEqualTypeOf<ExportedDeploymentsByChain>();
						return Object.keys(deployments).join(',');
					},
				},
				{
					path: 'web/current.ts',
					format: async (_deployments, {environment}) => {
						expectTypeOf(environment).toEqualTypeOf<ExportedDeployments | undefined>();
						// one environment's file, when the export is written for one
						return environment ? environment.contracts.Token.address : undefined;
					},
				},
			],
		} as const satisfies UserConfig;
		void config;
		expectTypeOf<Parameters<ExportFormatter>[1]>().toEqualTypeOf<ExportFormatterContext>();
		// the file's contents, or `undefined` to write nothing for this call
		expectTypeOf<ExportFormatter>().returns.toEqualTypeOf<string | undefined | Promise<string | undefined>>();
	});

	it('refuses a formatter typed for one environment, or returning no string', () => {
		// @ts-expect-error the first parameter is every environment, keyed; one environment is `context.environment`
		const wrongShape: ExportUserConfig = {path: 'a.ts', format: (data: ExportedDeployments) => data.name};
		// @ts-expect-error the formatter returns the file's contents: a string, or a promise of one
		const noString: ExportUserConfig = {path: 'a.ts', format: () => 42};
		void [wrongShape, noString];
	});

	it('refuses the removed all and namedExports fields', () => {
		// @ts-expect-error every configured export covers every environment: `all` was removed
		const withAll: ExportUserConfig = {path: 'a.ts', all: false};
		// @ts-expect-error named exports are written by a `format` function: `namedExports` was removed
		const withNamedExports: ExportUserConfig = {path: 'a.ts', namedExports: true};
		void [withAll, withNamedExports];
	});
});
