/**
 * The requests rocketh makes to EXPLAIN what the user's own did, such as the replay of a transaction that
 * reverted. A chain that prints what its contracts log (`@rocketh/node`'s in-process one) prints nothing for
 * them: the transaction has printed the same lines already.
 *
 * Known by the object given to `request`, which the providers rocketh wraps another in pass on as it is.
 */
const diagnosticRequests = new WeakSet<object>();

export function diagnosticRequest<T extends object>(request: T): T {
	diagnosticRequests.add(request);
	return request;
}

export function isDiagnosticRequest(request: object): boolean {
	return diagnosticRequests.has(request);
}
