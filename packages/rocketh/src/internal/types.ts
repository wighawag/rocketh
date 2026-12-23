export type InternalEnvironment = {
	recoverTransactionsIfAny(): Promise<void>;
	/**
	 * The named accounts that are a local account of the environment, for the run to print. Empty on a
	 * dev chain, where the address of a test account is worth nothing to anyone.
	 */
	localAccountsToPrint: readonly {readonly name: string; readonly address: `0x${string}`}[];
	recordMigration(id: string): void;
	loadDeployments(options?: {reset?: boolean}): Promise<void>;
};
