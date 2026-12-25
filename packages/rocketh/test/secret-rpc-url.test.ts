/**
 * An `rpcUrl` given as a configuration variable (ADR 0032): it is read when the run connects, once, and
 * its value reaches the node and nothing else. The node is a real HTTP server, whose URL has a key in it.
 */

import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {inspect} from 'node:util';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {JSONToString} from '@rocketh/core/json';
import type {ExecutionParams, UserConfig} from '@rocketh/core/types';
import {getChainConfigFromUserConfig} from '../src/environment/chains.js';
import {describeRpcUrl, UnresolvableRpcUrlError} from '../src/environment/rpc-url.js';
import {configVariable, describeRpcFailure, loadEnvironmentFromStore, resolveConfig} from '../src/index.js';
import {memoryStore} from './support/anvil.js';

const KEY = 'a1B2c3D4e5F6g7H8';
const TOKEN = 'tokenOfTheUser42';
/** A chain viem does not know, and no test declares an `info` for. */
const UNKNOWN_CHAIN = 987654321;

let node: http.Server;
let secretUrl: string;
let requested: {url: string; method: string}[];
/** What the node answers for a method, instead of its usual answer. */
let answers: Record<string, {result: unknown} | {error: unknown} | {status: number}>;
let printed: string[];

beforeEach(async () => {
	requested = [];
	answers = {
		eth_chainId: {result: `0x${UNKNOWN_CHAIN.toString(16)}`},
		eth_accounts: {result: []},
		eth_getBlockByNumber: {result: {number: '0x0', hash: `0x${'42'.padStart(64, '0')}`}},
		anvil_nodeInfo: {result: {forkConfig: {forkUrl: 'https://forked.example'}}},
	};
	node = http.createServer((request, response) => {
		let body = '';
		request.on('data', (chunk) => (body += chunk));
		request.on('end', () => {
			const {id, method} = JSON.parse(body);
			requested.push({url: request.url!, method});
			const answer = answers[method] ?? {error: {code: -32601, message: 'method not found'}};
			response.statusCode = 'status' in answer ? answer.status : 200;
			response.end(JSON.stringify({id, jsonrpc: '2.0', ...answer}));
		});
	});
	await new Promise<void>((resolve) => node.listen(0, '127.0.0.1', resolve));
	secretUrl = `http://127.0.0.1:${(node.address() as AddressInfo).port}/v3/${KEY}?token=${TOKEN}`;
	printed = [];
	for (const method of ['log', 'warn', 'error', 'info'] as const) {
		vi.spyOn(console, method).mockImplementation((...args) => void printed.push(inspect(args, {depth: 10})));
	}
});

afterEach(async () => {
	vi.restoreAllMocks();
	node.closeAllConnections();
	await new Promise((resolve) => node.close(resolve));
});

/** `text` holds nothing of the URL: neither the whole, nor its host, nor its key. */
function expectNoSecretIn(text: string) {
	for (const part of [secretUrl, new URL(secretUrl).host, KEY, TOKEN]) {
		expect(text).not.toContain(part);
	}
}

function resolver(values: Record<string, string | undefined> = {URL_VARIABLE: secretUrl}) {
	const asked: string[] = [];
	const resolveConfigurationVariable = async (name: string) => {
		asked.push(name);
		return values[name];
	};
	return {asked, resolveConfigurationVariable};
}

const live = (rpcUrl: ReturnType<typeof configVariable>): UserConfig => ({
	environments: {live: {chain: UNKNOWN_CHAIN}},
	chains: {[UNKNOWN_CHAIN]: {rpcUrl}},
});

const load = (config: UserConfig, params: ExecutionParams) =>
	loadEnvironmentFromStore(config, {environment: 'live', saveDeployments: false, ...params}, memoryStore());

async function failureOf(run: Promise<unknown>): Promise<Error> {
	const error = await run.then(
		() => undefined,
		(thrown) => thrown,
	);
	expect(error).toBeDefined();
	// everything a caller that logs it could show, causes included
	expectNoSecretIn(inspect(error, {depth: 20, showHidden: true}));
	expectNoSecretIn(printed.join('\n'));
	return error as Error;
}

const variable = configVariable('URL_VARIABLE');

describe('an rpcUrl that is a configuration variable', () => {
	it.each<[string, UserConfig, ExecutionParams]>([
		['chains.<id>, for a chain viem does not know', live(variable), {}],
		[
			'environments.<name>.overrides, over the endpoint of the chain',
			{
				environments: {live: {chain: UNKNOWN_CHAIN, overrides: {rpcUrl: variable}}},
				chains: {[UNKNOWN_CHAIN]: {rpcUrl: 'http://127.0.0.1:1/public'}},
			},
			{},
		],
		[
			'an environment on a dev chain, whose node is asked for its chain id first',
			{environments: {live: {chain: 31337, overrides: {rpcUrl: variable}}}},
			{},
		],
		[
			'environments.<name>.whenForked, whose node is asked for its chain id first',
			{environments: {live: {chain: UNKNOWN_CHAIN, whenForked: {rpcUrl: variable}}}},
			{environment: {fork: 'live'}},
		],
	])('connects from %s, asking for it once', async (_, config, params) => {
		const {asked, resolveConfigurationVariable} = resolver();

		const env = await load(config, {...params, resolveConfigurationVariable});

		expect(asked).toEqual(['URL_VARIABLE']);
		expect(requested.length).toBeGreaterThan(0);
		expect(requested.every(({url}) => url === `/v3/${KEY}?token=${TOKEN}`)).toBe(true);
		expect(env.network.chain.rpcUrls.default.http).not.toContain(secretUrl);
		// the environment a script is given, provider included, and the config it came from
		expectNoSecretIn(inspect(env, {depth: 20, showHidden: true}));
		expectNoSecretIn(JSONToString({network: env.network, config}));
		expectNoSecretIn(printed.join('\n'));
	});

	it('takes a format, and blanks around the value', async () => {
		const {origin} = new URL(secretUrl);
		const rpcUrl = configVariable('KEY_VARIABLE', `${origin}/v3/{variable}`);

		await load(live(rpcUrl), resolver({KEY_VARIABLE: `${KEY}\n`}));

		expect(requested[0].url).toBe(`/v3/${KEY}`);
	});

	it('is not read by a run on another network, nor by a run given a provider', async () => {
		const config: UserConfig = {
			environments: {
				live: {chain: UNKNOWN_CHAIN, overrides: {rpcUrl: secretUrl}},
				other: {chain: 1, overrides: {rpcUrl: variable}},
			},
			chains: {[UNKNOWN_CHAIN]: {rpcUrl: secretUrl}},
		};
		const {asked, resolveConfigurationVariable} = resolver();
		await load(config, {resolveConfigurationVariable});
		const provider = {request: async ({method}: {method: string}) => (method === 'eth_accounts' ? [] : '0x1')};
		await load(config, {environment: 'other', resolveConfigurationVariable, provider: provider as never});

		expect(asked).toEqual([]);
	});

	it("is not read by a fork run when it is the live network's", async () => {
		const {asked, resolveConfigurationVariable} = resolver();
		const config: UserConfig = {
			environments: {live: {chain: UNKNOWN_CHAIN, overrides: {rpcUrl: variable}, whenForked: {rpcUrl: secretUrl}}},
			chains: {[UNKNOWN_CHAIN]: {rpcUrl: variable}},
		};

		await load(config, {environment: {fork: 'live'}, resolveConfigurationVariable});

		expect(asked).toEqual([]);
	});

	it('leaves the placeholder info of its chain without an endpoint', () => {
		const chainConfig = getChainConfigFromUserConfig(resolveConfig(live(variable)), UNKNOWN_CHAIN);

		expect(chainConfig.info.rpcUrls).toEqual({default: {http: []}});
		expect(chainConfig).toMatchObject({rpcUrl: variable});
	});
});

describe('one that gives no endpoint stops the run', () => {
	const notFound = 'its `rpcUrl` is the configuration variable "URL_VARIABLE", which was not found. Set it where';
	it.each<[string, ExecutionParams, string]>([
		['no resolver, as in a browser', {}, 'and this run has no way to read one (no `resolveConfigurationVariable`'],
		['not found', resolver({}), notFound],
		['empty', resolver({URL_VARIABLE: ''}), '(the configuration variable "URL_VARIABLE") is empty'],
		['not a URL', resolver({URL_VARIABLE: `${KEY}${TOKEN}`}), 'is not an http(s) URL (it is not shown)'],
		['another protocol', resolver({URL_VARIABLE: `wss://node.example/${KEY}`}), 'is not an http(s) URL'],
		["hardhat-deploy's word", resolver({URL_VARIABLE: 'SECRET'}), "with configVariable('SECRET_URL_VARIABLE')"],
		[
			'a refused password',
			{resolveConfigurationVariable: async () => Promise.reject(new Error('the password is wrong'))},
			'which could not be read: the password is wrong.',
		],
	])('%s', async (_, params, problem) => {
		const fetched = vi.spyOn(globalThis, 'fetch');
		// mainnet, for which there is a public endpoint to fall back to
		const config: UserConfig = {
			environments: {live: {chain: 1, overrides: {rpcUrl: variable}}},
			chains: {1: {rpcUrl: 'https://public.example'}},
		};

		const error = await failureOf(load(config, params));

		expect(error).toBeInstanceOf(UnresolvableRpcUrlError);
		expect(error.message).toContain('Cannot connect to the node of "live": its `rpcUrl` ');
		expect(error.message).toContain(problem);
		expect(error.message).toContain('No other endpoint was tried.');
		expect(describeRpcFailure(error)).toBe(error.message);
		expect(fetched).not.toHaveBeenCalled();
	});

	it.each<[string, UserConfig, ExecutionParams]>([
		['a fork run', {environments: {live: {whenForked: {rpcUrl: variable}}}}, {environment: {fork: 'live'}}],
		['a dev run', {environments: {live: {chain: 31337, overrides: {rpcUrl: variable}}}}, {}],
	])('%s says so too, not that its node is not running', async (_, config, params) => {
		const error = await failureOf(load(config, {...params, ...resolver({})}));

		expect(error).toBeInstanceOf(UnresolvableRpcUrlError);
	});

	it.each([undefined, ''])(
		'an endpoint of the environment that is %j, from an unset variable, stops it too',
		async (rpcUrl) => {
			const config: UserConfig = {
				environments: {live: {chain: 1, overrides: {rpcUrl}}},
				chains: {1: {rpcUrl: 'https://public.example'}},
			};

			const error = await failureOf(load(config, {}));

			expect(error).toBeInstanceOf(UnresolvableRpcUrlError);
			expect(error.message).toContain('its `rpcUrl` is unset or empty');
		},
	);

	it.each<[string, UserConfig, ExecutionParams]>([
		['a fork run', {environments: {live: {whenForked: {rpcUrl: undefined}}}}, {environment: {fork: 'live'}}],
		['a dev run', {environments: {live: {chain: 31337, overrides: {rpcUrl: undefined}}}}, {}],
	])('%s with an unset endpoint asks no other node', async (_, config, params) => {
		const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('not to be asked'));

		const error = await failureOf(load(config, params));

		expect(error).toBeInstanceOf(UnresolvableRpcUrlError);
		expect(error.message).toContain('its `rpcUrl` is unset or empty');
		expect(fetched).not.toHaveBeenCalled();
	});

	it('does not show a name that may be the secret', async () => {
		const error = await failureOf(load(live(configVariable(secretUrl)), resolver()));

		expect(error.message).toContain('a configuration variable whose name is not shown');
		expect(describeRpcUrl(configVariable(secretUrl))).toBe('a configuration variable whose name is not shown');
	});
});

describe('a failure of the connection names the variable, and shows nothing of the URL', () => {
	it('when the node cannot be reached', async () => {
		answers = {};
		const url = secretUrl;
		node.closeAllConnections();
		await new Promise((resolve) => node.close(resolve));

		const error = await failureOf(load(live(variable), resolver({URL_VARIABLE: url})));

		expect(describeRpcFailure(error)).toContain("Failed To Fetch at configVariable('URL_VARIABLE')");
		node = http.createServer().listen(0, '127.0.0.1');
	});

	it('when a fork node cannot be reached', async () => {
		answers.eth_chainId = {status: 503};
		const config: UserConfig = {environments: {live: {whenForked: {rpcUrl: variable}}}};

		const error = await failureOf(load(config, {environment: {fork: 'live'}, ...resolver()}));

		expect(error.message).toContain("Could not reach the node at configVariable('URL_VARIABLE') to ask");
	});

	it('when the URL is one `fetch` refuses', async () => {
		const url = secretUrl.replace('http://', `http://user:${TOKEN}@`);

		await failureOf(load(live(variable), resolver({URL_VARIABLE: url})));
	});

	it.each([
		['the key', () => `invalid project id ${KEY}`],
		['the URL', () => `no such path: ${secretUrl}`],
		['the path', () => `Cannot POST /v3/${KEY}`],
	])('when the node quotes %s', async (_, message) => {
		answers.eth_chainId = {error: {code: -32002, message: message(), data: {url: secretUrl}}};

		const error = await failureOf(load(live(variable), resolver()));

		expect(error).toMatchObject({code: -32002});
	});

	/** What the node of `url` answers with, and what is left of it in the error the run throws. */
	async function afterHiding(url: string, error: unknown, name = 'URL_VARIABLE'): Promise<unknown> {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({id: 1, jsonrpc: '2.0', error}));
		return failureOf(load(live(configVariable(name)), resolver({[name]: url})));
	}

	it.each([
		['in the host, as it was given', `https://${KEY}.rpc.example`, KEY],
		['in the host, in lower case', `https://${KEY}.rpc.example`, KEY.toLowerCase()],
		['in a host with other letters', 'https://clé-secrète.example', 'clé-secrète'],
		['in the path', `https://rpc.example/v3/${KEY}`, KEY],
		['in the query', `https://rpc.example/?apikey=${KEY}`, KEY],
		['as the user', `https://${KEY}@rpc.example`, KEY],
		['as the password', `https://user:${KEY}@rpc.example`, KEY],
		['encoded, and quoted decoded', 'https://rpc.example/v3/abcd%2Fefgh1234', 'abcd/efgh1234'],
		['encoded, and quoted with other escapes', 'https://rpc.example/v3/abcd%2fefgh1234', 'abcd%2Fefgh1234'],
		['not encoded, and quoted encoded', 'https://rpc.example/?key=abcd+efgh/ijkl==', 'abcd%2Befgh%2Fijkl%3D%3D'],
		['with a + for a blank', 'https://rpc.example/?key=my+secret+pass', 'my%20secret%20pass'],
		['with what a regular expression reads', 'https://rpc.example/a.b*c$(d)[e', 'a.b*c$(d)[e'],
		['of hex digits', 'https://rpc.example/0x9f8e7d6c5b4a39281706', '0x9f8e7d6c5b4a39281706'],
	])('when a node quotes a key that is %s', async (_, url, quoted) => {
		expect(await afterHiding(url, {code: -32002, message: `<${quoted}>`, data: quoted})).toEqual({
			code: -32002,
			message: '<<redacted>>',
			data: '<redacted>',
		});
	});

	it('when the key is the name of a field', async () => {
		expect(await afterHiding(`https://rpc.example/${KEY}`, {code: -32002, [KEY]: 'unknown'})).toEqual({
			code: -32002,
			'<redacted>': 'unknown',
		});
	});

	it('when the node answers with a text, where a chain id is expected', async () => {
		answers.eth_chainId = {result: `invalid key ${KEY}`};
		const config: UserConfig = {environments: {live: {chain: 31337, overrides: {rpcUrl: variable}}}};

		const error = await failureOf(load(config, resolver()));

		expect(error.message).toContain(`answered "invalid key <redacted>" when asked`);
	});

	it('and leaves a chain id alone, although the URL has it too', async () => {
		const chainId = `0x${UNKNOWN_CHAIN.toString(16)}`;
		const URL_VARIABLE = `${secretUrl}&chain=${chainId}`;

		const env = await load(live(variable), resolver({URL_VARIABLE}));

		expect(await env.network.provider.request({method: 'eth_chainId'})).toBe(chainId);
	});

	it('and leaves the rest of the text alone', async () => {
		const message = 'eth_getBlockByNumber v3 node 0x08c379a0 at https://docs.example/rpc, in /node_modules/a.js:1:2';
		const url = `https://go.getblock.example/node/rpc/v3/${KEY}`;

		expect(await afterHiding(url, {code: -32002, message})).toEqual({code: -32002, message});
	});

	it('and never replaces a part of the name it shows', async () => {
		const url = 'https://rpc.example/ethereum/v3';

		expect(await afterHiding(url, {code: 1, message: `at ${url}`}, 'my_ethereum_url')).toMatchObject({
			message: "at configVariable('my_ethereum_url')",
		});
	});

	it('when the answer is not JSON, whose parser quotes a piece of it', async () => {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(`${KEY} is not a project`));

		const error = await failureOf(load(live(variable), resolver()));

		expect(inspect(error, {depth: 20})).not.toContain(KEY.slice(0, 5));
	});

	it('when an account cannot be resolved on it', async () => {
		answers.eth_accounts = {error: {code: -32601, message: `no eth_accounts at ${secretUrl}`}};
		const config = {...live(variable), accounts: {deployer: 0}};

		const error = await failureOf(load(config, resolver()));

		expect(error.message).toContain("endpoint configVariable('URL_VARIABLE')");
	});

	it('when a fork is not confirmed', async () => {
		answers.anvil_nodeInfo = {error: {code: -32601, message: secretUrl}};
		const config: UserConfig = {environments: {live: {whenForked: {rpcUrl: variable}}}};

		const error = await failureOf(load(config, {environment: {fork: 'live'}, ...resolver()}));

		expect(error).toMatchObject({name: 'UnconfirmedForkError'});
		expect(error.message).toContain("configVariable('URL_VARIABLE')");
	});

	it('keeps the data of a revert as the node gave it', async () => {
		const data = '0x08c379a0a1b2c3d4';
		answers.eth_call = {error: {code: 3, message: 'execution reverted', data}};
		// a key found in the data
		const URL_VARIABLE = `${secretUrl}&key=a1b2c3d4`;
		const env = await load(live(variable), resolver({URL_VARIABLE}));

		await expect(env.network.provider.request({method: 'eth_call', params: [{}, 'latest']})).rejects.toEqual({
			code: 3,
			message: 'execution reverted',
			data,
		});
	});
});
