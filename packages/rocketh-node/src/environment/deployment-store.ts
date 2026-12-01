import path from 'node:path';
import fs from 'node:fs';
import type {DeploymentStore} from 'rocketh/types';

export function createFSDeploymentStore(): DeploymentStore {
	function getFolder(deploymentsFolder: string, environmentName: string) {
		return path.join(deploymentsFolder, environmentName);
	}
	function getFile(deploymentsFolder: string, environmentName: string, name: string) {
		return path.join(deploymentsFolder, environmentName, name);
	}

	async function ensureChainInfoRecorded(
		deploymentsFolder: string,
		environmentName: string,
		chainId: string,
		genesisHash?: string,
	) {
		if (!(await hasFile(deploymentsFolder, environmentName, '.chain'))) {
			await writeFile(deploymentsFolder, environmentName, '.chain', JSON.stringify({chainId, genesisHash}));
		}
	}

	async function writeFileWithChainInfo(
		chaininfo: {chainId: string; genesisHash?: string},
		deploymentsFolder: string,
		environmentName: string,
		name: string,
		content: string,
	): Promise<void> {
		await ensureChainInfoRecorded(deploymentsFolder, environmentName, chaininfo.chainId, chaininfo.genesisHash);
		fs.mkdirSync(getFolder(deploymentsFolder, environmentName), {recursive: true});
		fs.writeFileSync(getFile(deploymentsFolder, environmentName, name), content);
	}

	async function writeFile(
		deploymentsFolder: string,
		environmentName: string,
		name: string,
		content: string,
	): Promise<void> {
		fs.mkdirSync(getFolder(deploymentsFolder, environmentName), {recursive: true});
		fs.writeFileSync(getFile(deploymentsFolder, environmentName, name), content);
	}

	async function readFile(deploymentsFolder: string, environmentName: string, name: string): Promise<string> {
		return fs.readFileSync(getFile(deploymentsFolder, environmentName, name), 'utf-8');
	}
	async function deleteFile(deploymentsFolder: string, environmentName: string, name: string): Promise<void> {
		fs.unlinkSync(getFile(deploymentsFolder, environmentName, name));
	}

	async function listFiles(
		deploymentsFolder: string,
		environmentName: string,
		filter?: (name: string) => boolean,
	): Promise<string[]> {
		const files = fs.readdirSync(getFolder(deploymentsFolder, environmentName));
		return filter ? files.filter(filter) : files;
	}
	async function hasFile(deploymentsFolder: string, environmentName: string, name: string): Promise<boolean> {
		return fs.existsSync(getFile(deploymentsFolder, environmentName, name));
	}
	async function deleteAll(deploymentsFolder: string, environmentName: string): Promise<void> {
		fs.rmSync(getFolder(deploymentsFolder, environmentName), {recursive: true, force: true});
	}

	// Two whole-folder renames, no copy: the folder (minus its old archive) goes to a sibling, then
	// back as the archive inside a fresh folder. Whole-folder renames rather than entry by entry, so a
	// failure part way leaves one clearly named folder (`<env>.archiving`) instead of records split
	// between the archive and the root, which the next reset would then half-delete.
	async function archive(deploymentsFolder: string, environmentName: string, archiveName: string): Promise<void> {
		const folder = getFolder(deploymentsFolder, environmentName);
		if (!fs.existsSync(folder)) {
			return;
		}
		const staging = `${folder}.archiving`;
		if (fs.existsSync(staging)) {
			throw new Error(
				`Cannot move the records of environment '${environmentName}' aside: ${staging} already exists, left by an ` +
					`interrupted move. It holds earlier records; move them back into ${folder} or delete it, then run again.`,
			);
		}
		fs.rmSync(path.join(folder, archiveName), {recursive: true, force: true});
		fs.renameSync(folder, staging);
		fs.mkdirSync(folder);
		fs.renameSync(staging, path.join(folder, archiveName));
	}

	return {
		writeFileWithChainInfo,
		listFiles,
		hasFile,
		deleteAll,
		archive,
		readFile,
		writeFile,
		deleteFile,
	};
}
