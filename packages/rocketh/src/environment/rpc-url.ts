import {JSONRPCHTTPProvider} from '@eip-1193/jsonrpc-provider';
import type {EIP1193CoreProvider} from 'eip-1193';
import {createSecretReader} from '../internal/configuration-variable.js';
import {rememberEndpoint} from '../internal/endpoints.js';
import type {ConfigurationVariable, ConfigurationVariableResolver, RpcUrl} from '../types.js';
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

/** A provider for `rpcUrl`. A configuration variable is asked for once, by the first request. */
export function connectToRpcUrl(rpcUrl: RpcUrl, connection: RpcUrlConnection): EIP1193CoreProvider {
	if (!rpcUrl) {
		// The types say it cannot be, but `overrides: {rpcUrl: process.env.X}` with X unset gets here.
		throw new UnresolvableRpcUrlError(
			connection.environmentName,
			'its `rpcUrl` is unset or empty',
			'Set the variable it is read from, or leave the key out to use the endpoint of the chain.',
		);
	}
	const shown = describeRpcUrl(rpcUrl);
	if (typeof rpcUrl === 'string' && !connection.connect) {
		const provider = overHTTP(rpcUrl);
		rememberEndpoint(provider, {shown});
		return provider;
	}

	const connect = connection.connect ?? overHTTP;
	const openOnce = async () => {
		const url = typeof rpcUrl === 'string' ? rpcUrl : await readUrl(rpcUrl, connection);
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
				return await provider.request(args as never);
			} catch (error) {
				throw withoutTheUrl(error, hide);
			}
		},
	} as EIP1193CoreProvider;
	rememberEndpoint(provider, {shown, open});
	return provider;
}

/** The URL a configuration variable holds, or a throw that names the variable and never the value. */
async function readUrl(
	variable: ConfigurationVariable,
	{environmentName, resolveConfigurationVariable}: RpcUrlConnection,
): Promise<string> {
	const read = await createSecretReader(resolveConfigurationVariable)(variable, 'its `rpcUrl`');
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

/** Replaces a url, and each part of it that a node or a transport may quote alone, such as its key or its host. */
function hiding(secretUrl: string, shown: string): (text: string) => string {
	const url = new URL(secretUrl);
	const whole = [secretUrl, url.href, url.href.replace(/\/$/, '')];
	const parts = [
		...url.pathname.split('/'),
		...[...url.searchParams].flat(),
		...url.search.slice(1).split(/[&=]/),
		url.username,
		url.password,
		// some providers put the key there
		...url.hostname.split('.'),
	].flatMap((part) => [part, decoded(part)]);
	const secrets = [
		`${url.pathname}${url.search}`,
		url.host,
		url.hostname,
		...parts.filter((part) => part.length >= SHORTEST_SECRET_PART),
	]
		.filter((part) => part.length > 3)
		// so that no piece of a longer one is left
		.sort((a, b) => b.length - a.length);
	return (text) => {
		const withoutUrl = whole.reduce((shorter, value) => shorter.replaceAll(value, () => shown), text);
		return secrets.reduce((shorter, value) => shorter.replaceAll(value, () => '<redacted>'), withoutUrl);
	};
}

function decoded(part: string): string {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}

/** Deeper than this, what was thrown is left out rather than shown unread. */
const DEEPEST_CAUSE = 6;

/**
 * A copy of what a connection threw, its fields included (`code`, the `data` of a revert), without the url
 * in any text of it: a transport error quotes it, its cause may, and some nodes quote the key they refuse.
 */
function withoutTheUrl(thrown: unknown, hide: (text: string) => string, depth = 0): unknown {
	if (typeof thrown === 'string') {
		// what a contract returned, which is not text
		return /^0x[0-9a-f]*$/i.test(thrown) ? thrown : hide(thrown);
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
	const fields = Object.fromEntries(Object.entries(thrown).map(([key, value]) => [key, clean(value)]));
	if (!(thrown instanceof Error)) {
		return fields;
	}
	if (thrown instanceof SyntaxError) {
		// It quotes a few characters around where parsing failed, which may be half of a key.
		return new SyntaxError('the answer of the node is not JSON');
	}
	const copy = new Error(hide(thrown.message), thrown.cause === undefined ? undefined : {cause: clean(thrown.cause)});
	copy.name = thrown.name;
	copy.stack = thrown.stack && hide(thrown.stack);
	const {message: _message, stack: _stack, cause: _cause, name: _name, ...others} = fields;
	return Object.assign(copy, others);
}
