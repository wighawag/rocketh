/**
 * The pages that say how a project configures its accounts, checked against the code:
 *
 * - every `rocketh/config.ts` and `hardhat.config.ts` example type-checks under `strict`, whole or as
 *   the fragment the page shows;
 * - every message quoted for an account that cannot be resolved is what a run prints, whole. The runs are
 *   real environments (`createTestEnvironment`), worded for the `rocketh` command or for Hardhat; only
 *   the node and its url are stood in for;
 * - so is the notice a rehearsal prints when the fork node holds other accounts.
 */

import {readFileSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {describe, expect, it, vi} from 'vitest';
import {createTestEnvironment} from '@rocketh/test-utils';
import {configVariable, formatUnresolvableAccountsMessage, redactEndpoint, UnresolvableAccountsError} from 'rocketh';
import {toHardhatAccountsError} from '../src/account-errors.js';
import {fencedBlocks, REPO_ROOT, type FencedBlock} from './skill-harness/harness.js';

const read = (page: string) => readFileSync(path.join(REPO_ROOT, page), 'utf8');

/** Building a TypeScript program takes longer than vitest's default on a CI runner. */
const PROGRAM_TIMEOUT_MS = 60_000;

/** The least number of config examples each page has, so that a page whose blocks stop being found fails. */
const PAGES: Readonly<Record<string, number>> = {
	'documentation/named-accounts/index.md': 4,
	'documentation/environments/index.md': 12,
	'documentation/fork-runs/index.md': 10,
	'documentation/reference/configuration/index.md': 2,
	'documentation/foundry/index.md': 2,
	'hardhat-deploy/getting-started/index.md': 1,
	'hardhat-deploy/networks/index.md': 3,
	'hardhat-deploy/migration/index.md': 3,
	'hardhat-deploy/migration/step-by-step/index.md': 4,
};

const ROCKETH_KEYS = /^(accounts|environments|chains|signerProtocols|data):/;

/** What an example uses and its page declares elsewhere, or leaves to the reader. */
const GIVEN: Readonly<Record<string, string>> = {
	UserConfig: `import type {UserConfig} from 'rocketh/types';`,
	HardhatUserConfig: `import type {HardhatUserConfig} from 'hardhat/config';`,
	configVariable: `import {configVariable} from 'rocketh';`,
	addForkConfiguration: `import {addForkConfiguration} from 'hardhat-deploy/helpers';`,
	addNetworksFromEnv: `import {addNetworksFromEnv} from 'hardhat-deploy/helpers';`,
	addNetworksFromKnownList: `import {addNetworksFromKnownList} from 'hardhat-deploy/helpers';`,
	ledger: `declare const ledger: import('rocketh/types').SignerProtocolFunction;`,
};

/** The module an example is, or `undefined` when it is not a config. */
function configModule({lang, code}: FencedBlock): string | undefined {
	if (!['ts', 'typescript'].includes(lang)) return undefined;
	const lines = code.split('\n');
	const start = lines.findIndex((line) => line.trim() !== '' && !/^\s*(\/\/|import\b)/.test(line));
	if (start < 0) return undefined;
	const body = lines.slice(start).join('\n').trim();
	const head = lines.slice(0, start).join('\n');
	let module: string;
	if (/satisfies UserConfig\b/.test(code) || /: HardhatUserConfig\b/.test(code)) {
		module = code;
	} else if (ROCKETH_KEYS.test(body)) {
		module = `${head}\nexport const config = {\n${body}\n} as const satisfies UserConfig;`;
	} else if (/^networks:/.test(body)) {
		module = `${head}\nexport const config: HardhatUserConfig = {\n${body}\n};`;
	} else {
		return undefined;
	}
	const given = Object.entries(GIVEN)
		.filter(([name]) => new RegExp(`(?<![\\w'./-])${name}\\b(?!')`).test(module))
		.filter(([name]) => !new RegExp(`import[^;]*\\b${name}\\b[^;]*from|const ${name}\\b`).test(module))
		.map(([, declaration]) => declaration);
	return [...given, module, 'export {};'].join('\n');
}

/** What `tsc` says of each module, under the options every package here is checked with. */
function typeErrors(modules: Readonly<Record<string, string>>): string[] {
	// In this folder, so that an import finds what a test of this package finds.
	const files = new Map(
		Object.entries(modules).map(([name, text], index) => [
			path.join(import.meta.dirname, `docs-example-${index}.ts`),
			{name, text},
		]),
	);
	const {config} = ts.readConfigFile(path.join(REPO_ROOT, 'tsconfig.base.json'), ts.sys.readFile);
	const {options} = ts.convertCompilerOptionsFromJson(config.compilerOptions, REPO_ROOT);
	expect(options.strict).toBe(true);
	const host = ts.createCompilerHost(options);
	const {fileExists, readFile, getSourceFile} = host;
	host.fileExists = (file) => files.has(path.normalize(file)) || fileExists(file);
	host.readFile = (file) => files.get(path.normalize(file))?.text ?? readFile(file);
	host.getSourceFile = (file, target, ...rest) => {
		const example = files.get(path.normalize(file));
		return example
			? ts.createSourceFile(file, example.text, target, true)
			: getSourceFile.call(host, file, target, ...rest);
	};
	const program = ts.createProgram(
		[...files.keys()],
		{...options, noEmit: true, declaration: false, declarationMap: false, sourceMap: false, types: ['node']},
		host,
	);
	return [...files].flatMap(([file, {name}]) =>
		ts
			.getPreEmitDiagnostics(program, program.getSourceFile(file))
			.map((diagnostic) => `${name}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`),
	);
}

describe('the config examples of the pages about accounts', () => {
	it(
		'type-check under strict',
		() => {
			const modules: Record<string, string> = {};
			for (const [page, least] of Object.entries(PAGES)) {
				const examples = fencedBlocks(read(page)).flatMap((block) => {
					const module = configModule(block);
					return module === undefined ? [] : [[`${page}:${block.line}`, module] as const];
				});
				expect(examples.length, page).toBeGreaterThanOrEqual(least);
				Object.assign(modules, Object.fromEntries(examples));
			}
			expect(typeErrors(modules)).toEqual([]);
		},
		PROGRAM_TIMEOUT_MS,
	);

	it('of the Foundry page are the whole file each time, so that replacing it loses nothing', () => {
		const [first, live, ...others] = fencedBlocks(read('documentation/foundry/index.md'))
			.map(({code}) => code)
			.filter((code) => code.includes('export const config = {'));
		expect(others).toEqual([]);
		const afterConfig = (code: string) => code.slice(code.indexOf('} as const satisfies UserConfig;'));
		expect(afterConfig(first)).toContain('export {extensions};');
		expect(afterConfig(live)).toBe(afterConfig(first));
	});

	it(
		'are really checked: a wrong one is reported',
		() => {
			const wrong = '```typescript\nchains: {1: {localAccounts: {mnemonics: configVariable("X")}}},\n```';
			const module = configModule(fencedBlocks(wrong)[0]);
			expect(typeErrors({wrong: module!}).join('\n')).toContain('mnemonics');
		},
		PROGRAM_TIMEOUT_MS,
	);
});

const DECLARED = {
	sepolia: {
		chain: 11155111,
		overrides: {localAccounts: {mnemonic: configVariable('DEPLOYER_MNEMONIC')}},
	},
};

type Run = {
	environment?: string;
	chainId?: number;
	url: string;
	accounts: Record<string, number>;
	/** The environment declares `localAccounts`, whose variable is set nowhere. */
	declared?: boolean;
};

async function refusal({environment = 'sepolia', chainId = 11155111, accounts, declared}: Run) {
	const error = await createTestEnvironment({
		accounts,
		nodeAccounts: [],
		chainId,
		environmentName: environment,
		...(declared
			? {config: {environments: DECLARED}, executionParams: {resolveConfigurationVariable: async () => undefined}}
			: {}),
	}).then(
		() => undefined,
		(err: unknown) => err,
	);
	if (!(error instanceof UnresolvableAccountsError)) throw new Error('expected the accounts to be refused');
	return error;
}

/** What `rocketh -e <environment>` prints. */
async function printedByRocketh(run: Run): Promise<string> {
	const {data} = await refusal(run);
	return formatUnresolvableAccountsMessage({...data, endpoint: redactEndpoint(run.url)});
}

/** What `hardhat deploy --network <environment>` prints, for a network with no accounts configured. */
async function printedByHardhat(run: Run): Promise<string> {
	const url = {_type: 'ResolvedConfigurationVariable', format: '{variable}', getUrl: async () => run.url};
	const {message} = await toHardhatAccountsError(await refusal(run), {
		networkName: run.environment ?? 'sepolia',
		networkConfig: {type: 'http', url, accounts: 'remote'} as never,
	});
	return `Error in community plugin hardhat-deploy: ${message}`;
}

/** A phrase of the BIP-39 test vectors, for a deployer that is not anvil's. */
const SAMPLE_MNEMONIC = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

const TWO = {deployer: 0, admin: 1};
const INFURA = 'https://sepolia.infura.io/v3/key';

const QUOTED: readonly {page: string; what: string; printed: () => Promise<string>}[] = [
	{
		page: 'documentation/named-accounts/index.md',
		what: 'a node that holds no keys, with the `rocketh` command',
		printed: () => printedByRocketh({url: INFURA, accounts: TWO}),
	},
	{
		page: 'documentation/named-accounts/index.md',
		what: 'a configuration variable that is not set',
		printed: () => printedByRocketh({url: INFURA, accounts: {deployer: 0}, declared: true}),
	},
	{
		page: 'documentation/named-accounts/index.md',
		what: 'a node that holds no keys, under Hardhat',
		printed: () => printedByHardhat({url: 'https://11155111.rpc.thirdweb.com', accounts: TWO}),
	},
	{
		page: 'hardhat-deploy/networks/index.md',
		what: 'a network of the known list with no mnemonic',
		printed: () =>
			printedByHardhat({
				environment: 'arbitrum-sepolia',
				chainId: 421614,
				url: 'https://sepolia-rollup.arbitrum.io/rpc',
				accounts: {deployer: 0},
			}),
	},
];

describe('the messages quoted for an account that cannot be resolved', () => {
	it.each(QUOTED)('$page: $what', async ({page, printed}) => {
		const quoted = fencedBlocks(read(page)).map(({code}) => code.trimEnd());
		const message = await printed();
		// The closest one, for a readable difference.
		const closest = quoted.find((code) => code.startsWith(message.slice(0, 60)) && code.length > 0);
		expect(quoted.includes(message) ? message : closest).toBe(message);
	});

	it('leaves no other one on these pages', () => {
		for (const page of new Set(QUOTED.map(({page}) => page))) {
			const messages = fencedBlocks(read(page)).filter(({code}) => /cannot resolve (the|\d+) named/.test(code));
			expect(messages.length, page).toBe(QUOTED.filter((quote) => quote.page === page).length);
		}
	});
});

describe('the notice quoted for a rehearsal', () => {
	it('is what a run prints when the node holds other accounts than the declared ones', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			await createTestEnvironment({
				accounts: {deployer: 0},
				// what anvil lists first
				nodeAccounts: ['0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'],
				chainId: 1,
				environmentName: 'mainnet',
				config: {environments: {mainnet: {chain: 1, overrides: {localAccounts: {mnemonic: SAMPLE_MNEMONIC}}}}},
			});
			const notices = warn.mock.calls
				.map(([message]) => String(message))
				.filter((text) => text.includes('localAccounts'));
			expect(notices).toHaveLength(1);
			expect(fencedBlocks(read('documentation/fork-runs/index.md')).map(({code}) => code)).toContain(notices[0]);
		} finally {
			warn.mockRestore();
		}
	});
});
