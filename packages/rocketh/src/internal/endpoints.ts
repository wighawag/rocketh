/**
 * The endpoint of each provider rocketh opened ITSELF from an `rpcUrl`, so an error raised later,
 * while the environment is built, can say which endpoint it asked.
 *
 * Kept here, keyed by the provider object, rather than added to `ResolvedExecutionParams`: that
 * type is `@rocketh/core`'s, and the url is needed only to word an error. A provider handed in by
 * the caller (hardhat-deploy, a test, a browser wallet) is not in the map, and the error then
 * names no endpoint; the caller that knows it fills it in.
 *
 * Holds what may be SHOWN of it, never the url (see `describeRpcUrl`).
 */
type Endpoint = {
	readonly shown: string;
	/** Reads the url when it is a configuration variable, once; rejects when it cannot be. */
	readonly open?: () => Promise<unknown>;
};

const endpointByProvider = new WeakMap<object, Endpoint>();

export function rememberEndpoint(provider: object, endpoint: Endpoint): void {
	endpointByProvider.set(provider, endpoint);
}

/** The endpoint as it may be shown. */
export function endpointOf(provider: object): string | undefined {
	return endpointByProvider.get(provider)?.shown;
}

/** Stops a run whose endpoint is a configuration variable that cannot be read, before it asks anything. */
export async function openEndpoint(provider: object): Promise<void> {
	await endpointByProvider.get(provider)?.open?.();
}
