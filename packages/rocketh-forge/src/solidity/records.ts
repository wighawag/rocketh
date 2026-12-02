import fs from 'node:fs';
import path from 'node:path';

/**
 * The fields of a deployment record the Solidity generation reads. They are all published fields
 * (ADR 0015): `address`, `abi`, `bytecode`, `metadata` and `argsData` are always present; `facets`
 * marks a diamond's `<name>` record and `implementation` a proxy's.
 */
export type DeploymentRecord = {
	address: `0x${string}`;
	abi: readonly unknown[];
	bytecode?: `0x${string}`;
	argsData?: `0x${string}`;
	metadata?: string;
	linkReferences?: Record<string, unknown>;
	facets?: unknown;
	implementation?: `0x${string}`;
	[field: string]: unknown;
};

/** Where a set of deployments comes from: the fixture run, or a rocketh environment's records. */
export type DeploymentSource = {
	kind: 'fixture' | 'environment';
	/** The environment's name (`fixture` for the fixture). */
	name: string;
	/** The chain the records were made on, from the environment's `.chain` file, when known. */
	chainId?: number;
	/**
	 * The folder holding `<Name>.json` for each deployment, relative to the project root: where the
	 * generated `Deployer` reads the records from at test time.
	 */
	folder: string;
	deployments: Record<string, DeploymentRecord>;
};

function readChainId(folder: string): number | undefined {
	try {
		const chain = JSON.parse(fs.readFileSync(path.join(folder, '.chain'), 'utf8'));
		const id = Number(chain.chainId);
		return Number.isInteger(id) ? id : undefined;
	} catch {}
	try {
		const id = Number(fs.readFileSync(path.join(folder, '.chainId'), 'utf8').trim());
		return Number.isInteger(id) ? id : undefined;
	} catch {}
	return undefined;
}

/** Read one environment's records from `<root>/<deploymentsFolder>/<environment>/`. */
export function readEnvironmentRecords(root: string, deploymentsFolder: string, environment: string): DeploymentSource {
	const relativeFolder = path.posix.join(deploymentsFolder.replace(/\\/g, '/'), environment);
	const folder = path.join(root, relativeFolder);
	const deployments: Record<string, DeploymentRecord> = {};
	for (const entry of fs.readdirSync(folder, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1))) {
		// the records are `<Name>.json`; dot files are rocketh's own (`.chain`, `.migrations.json`,
		//  `.pending_transactions.json`)
		if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.json')) {
			continue;
		}
		const name = entry.name.slice(0, -'.json'.length);
		try {
			const record = JSON.parse(fs.readFileSync(path.join(folder, entry.name), 'utf8'));
			if (record && typeof record.address === 'string' && Array.isArray(record.abi)) {
				deployments[name] = record;
			}
		} catch {
			// not a record
		}
	}
	return {kind: 'environment', name: environment, chainId: readChainId(folder), folder: relativeFolder, deployments};
}

/**
 * Every environment with records under `<root>/<deploymentsFolder>/`, in name order. `only`
 * restricts it to the named ones.
 */
export function readAllEnvironmentRecords(
	root: string,
	deploymentsFolder: string,
	only?: readonly string[],
): DeploymentSource[] {
	const folder = path.join(root, deploymentsFolder);
	if (!fs.existsSync(folder)) {
		if (only && only.length > 0) {
			throw new Error(`no deployments folder at ${folder}, so environment(s) ${only.join(', ')} cannot be read`);
		}
		return [];
	}
	const names = fs
		.readdirSync(folder, {withFileTypes: true})
		.filter((e) => e.isDirectory() && !e.name.startsWith('.'))
		.map((e) => e.name)
		.sort();
	if (only && only.length > 0) {
		for (const name of only) {
			if (!names.includes(name)) {
				throw new Error(`environment "${name}" has no records in ${folder}`);
			}
		}
	}
	return names
		.filter((n) => !only || only.length === 0 || only.includes(n))
		.map((n) => readEnvironmentRecords(root, deploymentsFolder, n));
}
