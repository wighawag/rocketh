import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import type {EIP1193CoreProvider} from 'eip-1193';
import {createSecretReader} from '../internal/configuration-variable.js';
import {rememberEndpoint} from '../internal/endpoints.js';
import type {ConfigurationVariableResolver, RpcUrl} from '../types.js';
import {isVariableName} from './config-variable.js';
import {CONFIGURATION_VARIABLE_SOURCE, redactEndpoint} from './unresolvableAccounts.js';

/**
 * CONNECTING to an `rpcUrl` (ADR 0032). One given as a configuration variable is read when the first
 * request is sent, and its value never leaves this module: the config, the resolved run and the chain's
 * info keep the variable, messages name it, and what the connection throws has the value taken out.
 */

/** An `rpcUrl` as it may be shown: a url without what could be a secret, a variable by its name. */
export function describeRpcUrl(rpcUrl: RpcUrl): string {
	if (typeof rpcUrl === 'string') {
		return redactEndpoint(rpcUrl);
	}
	return isVariableName(rpcUrl.name)
		? `configVariable('${rpcUrl.name}')`
		: 'a configuration variable whose name is not shown';
}

/**
 * Raised when the `rpcUrl` of a run is unset or empty, or a configuration variable that gives no endpoint:
 * not found, not readable, or not an http(s) URL. There is no fallback, least of all to the chain's public endpoint. The
 * message holds no value, and entry points print it without a stack trace (`describeRpcFailure`).
 */
export class UnresolvableRpcUrlError extends Error {
	constructor(environmentName: string, problem: string, fix: string) {
		super(`Cannot connect to the node of "${environmentName}": ${problem}. ${fix} No other endpoint was tried.`);
		this.name = 'UnresolvableRpcUrlError';
	}
}

export type RpcUrlConnection = {
	/** For the message of a failure. */
	readonly environmentName: string;
	readonly resolveConfigurationVariable: ConfigurationVariableResolver | undefined;
	/** Opens the endpoint. Defaults to JSON-RPC over HTTP. */
	readonly connect?: (url: string) => EIP1193CoreProvider | Promise<EIP1193CoreProvider>;
};

const overHTTP = (url: string) => new JSONRPCHTTPProvider(url) as EIP1193CoreProvider;

function unsetRpcUrl(environmentName: string): UnresolvableRpcUrlError {
	return new UnresolvableRpcUrlError(
		environmentName,
		'its `rpcUrl` is unset or empty',
		'Set the variable it is read from, or leave the key out.',
	);
}

/**
 * Refuses settings of an environment (its `overrides`, or `whenForked`) that have an `rpcUrl` with no value,
 * which is what `rpcUrl: process.env.X` is when X is unset.
 */
export function refuseUnsetRpcUrl(settings: {readonly rpcUrl?: RpcUrl} | undefined, environmentName: string): void {
	if (settings && 'rpcUrl' in settings && !settings.rpcUrl) {
		throw unsetRpcUrl(environmentName);
	}
}

/** A provider for `rpcUrl`. A configuration variable is asked for once, by the first request. */
export function connectToRpcUrl(rpcUrl: RpcUrl | undefined, connection: RpcUrlConnection): EIP1193CoreProvider {
	if (!rpcUrl) {
		throw unsetRpcUrl(connection.environmentName);
	}
	const shown = describeRpcUrl(rpcUrl);
	if (typeof rpcUrl === 'string' && !connection.connect) {
		const provider = overHTTP(rpcUrl);
		rememberEndpoint(provider, {shown});
		return provider;
	}

	const connect = connection.connect ?? overHTTP;
	const openOnce = async () => {
		const url = await readUrl(rpcUrl, connection);
		const hide = hiding(url, shown);
		try {
			return {provider: await connect(url), hide};
		} catch (error) {
			throw withoutTheUrl(error, hide);
		}
	};
	// A failure is remembered too: asking again would ask the user for the password again.
	let opened: ReturnType<typeof openOnce> | undefined;
	const open = () => (opened ??= openOnce());
	const provider = {
		async request(args: {method: string; params?: unknown}): Promise<unknown> {
			const {provider, hide} = await open();
			try {
				const result = await provider.request(args as never);
				// The one answer rocketh quotes, when it is not a chain id. One that is may be in the url too.
				return args.method === 'eth_chainId' && !isHex(result) ? withoutTheUrl(result, hide) : result;
			} catch (error) {
				throw withoutTheUrl(error, hide);
			}
		},
	} as EIP1193CoreProvider;
	rememberEndpoint(provider, {shown, open});
	return provider;
}

/** The URL to connect to, or a throw that names the variable it is read from and never the value. */
async function readUrl(
	rpcUrl: RpcUrl,
	{environmentName, resolveConfigurationVariable}: RpcUrlConnection,
): Promise<string> {
	const read = await createSecretReader(resolveConfigurationVariable)(rpcUrl, 'its `rpcUrl`');
	if ('reason' in read) {
		const fix = {
			'configuration-variable-not-found': `Set it ${CONFIGURATION_VARIABLE_SOURCE}.`,
			'configuration-variable-unreadable': resolveConfigurationVariable
				? 'If a password was wrong or missing, run again and give the right one.'
				: 'Give the run that parameter (a browser has nowhere to look a variable up by itself), or a `provider`.',
			'empty-local-account-secret': 'Give it a value where it is set.',
			'invalid-local-accounts': 'Correct it in the rocketh config (rocketh/config.ts).',
		}[read.reason];
		throw new UnresolvableRpcUrlError(environmentName, read.problem, fix);
	}
	if (read.marker) {
		throw new UnresolvableRpcUrlError(environmentName, `${read.label} ${read.marker}`, 'Nothing was sent.');
	}
	const url = read.secret.trim();
	// Checked here, since what fails on a bad one (`fetch`) quotes it.
	if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
		throw new UnresolvableRpcUrlError(
			environmentName,
			`${read.label} is not an http(s) URL (it is not shown)`,
			'Correct it where it is set.',
		);
	}
	return url;
}

/** Shorter than this, a part of a url is a word such as `v3` that says nothing, and is found everywhere. */
const SHORTEST_SECRET_PART = 8;

function isHex(value: unknown): boolean {
	return typeof value === 'string' && /^0x[0-9a-f]*$/i.test(value);
}

function decoded(part: string): string {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}

/** The ways a node or a transport may write a part of a url: as it is, decoded, or with other escapes. */
function spellingsOf(part: string): string[] {
	const plain = decoded(part);
	const escaped = [part, encodeURIComponent(plain)];
	const withEscapes = (change: (escape: string) => string) =>
		escaped.map((text) => text.replace(/%[0-9a-f]{2}/gi, change));
	return [
		part,
		plain,
		...withEscapes((escape) => escape.toUpperCase()),
		...withEscapes((escape) => escape.toLowerCase()),
	];
}

/**
 * Replaces a url, and each part of it that may be quoted alone, such as its key or its host. The value as it
 * was given counts as much as what `URL` makes of it, which writes a host in lower case, for one.
 */
function hiding(secretUrl: string, shown: string): (text: string) => string {
	const url = new URL(secretUrl);
	const [, givenHost = '', givenPath = ''] = /^[^/]*\/\/(?:[^/?#]*@)?([^/?#]*)(.*)$/s.exec(secretUrl) ?? [];
	const whole = new Set([secretUrl, url.href, url.href.replace(/\/$/, '')]);
	const pieces = [
		...secretUrl.split(/[/?#&=@:]/),
		...url.pathname.split('/'),
		// with a `+` read as a blank, then as itself
		...[...url.searchParams].flat(),
		...url.search
			.slice(1)
			.split('&')
			.map((parameter) => parameter.slice(parameter.indexOf('=') + 1)),
		url.username,
		url.password,
		// some providers put the key in the host
		...`${givenHost}.${url.hostname}`.split(/[.:]/),
	].flatMap(spellingsOf);
	const parts = new Set(
		[...pieces, givenPath, `${url.pathname}${url.search}`, givenHost, url.host, url.hostname].filter(
			(part) => part.length >= SHORTEST_SECRET_PART,
		),
	);
	// Longest first, so that no piece of a longer one is left, and in one pass, so that nothing is replaced
	//  in what was put in.
	const secrets = new RegExp(
		[...whole, ...parts]
			.sort((a, b) => b.length - a.length)
			.map((text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'))
			.join('|'),
		'g',
	);
	return (text) =>
		// Hex is what a contract returned, or a hash, and callers decode it. A part of the url can be hex too.
		isHex(text) && !parts.has(text)
			? text
			: text.replace(secrets, (found) => (whole.has(found) ? shown : '<redacted>'));
}

/** Deeper than this, what was thrown is left out rather than shown unread. */
const DEEPEST_CAUSE = 6;

/**
 * A copy of what a connection threw (or answered), its fields included (`code`, the `data` of a revert), without the url
 * in any text of it: a transport error quotes it, its cause may, and some nodes quote the key they refuse.
 */
function withoutTheUrl(thrown: unknown, hide: (text: string) => string, depth = 0): unknown {
	if (typeof thrown === 'string') {
		return hide(thrown);
	}
	if (typeof thrown !== 'object' || thrown === null) {
		return thrown;
	}
	if (depth > DEEPEST_CAUSE) {
		return undefined;
	}
	const clean = (value: unknown) => withoutTheUrl(value, hide, depth + 1);
	if (Array.isArray(thrown)) {
		return thrown.map(clean);
	}
	const fields = Object.fromEntries(Object.entries(thrown).map(([key, value]) => [hide(key), clean(value)]));
	if (!(thrown instanceof Error)) {
		return fields;
	}
	if (thrown instanceof SyntaxError) {
		// It quotes a few characters around where parsing failed, which may be half of a key.
		return new SyntaxError('the answer of the node is not JSON');
	}
	const copy = new Error(hide(thrown.message), thrown.cause === undefined ? undefined : {cause: clean(thrown.cause)});
	copy.name = hide(thrown.name);
	copy.stack = thrown.stack && hide(thrown.stack);
	const {message: _message, stack: _stack, cause: _cause, name: _name, ...others} = fields;
	return Object.assign(copy, others);
}
