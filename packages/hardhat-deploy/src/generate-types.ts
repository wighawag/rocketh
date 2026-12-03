import type {ArtifactGenerationConfig} from './types.js';
import fs from 'node:fs';
import path from 'node:path';
import {FileTraversed, slash, traverse} from './utils/files.js';
import {writeTypedArtifacts, type CompiledContract} from '@rocketh/node/typed-artifacts';

// The HARDHAT input adapter of the typed-artifacts generator: it reads Hardhat's `artifacts/` (with
//  their build info) and hands each contract to the shared writer in `@rocketh/node/typed-artifacts`,
//  which `@rocketh/forge` feeds from forge's `out/` too, so both toolchains generate the same shape.

export async function generateTypes(paths: {artifacts: string[]}, config: ArtifactGenerationConfig): Promise<void> {
	const buildInfoCache = new Map<string, any>();
	// handed to the shared writer in traversal order, which is the order of the index modules
	const contracts: CompiledContract[] = [];

	for (const artifactsPath of paths.artifacts) {
		const files: FileTraversed[] = traverse(
			artifactsPath,
			[],
			artifactsPath,
			(name) => name != 'build-info' && !name.endsWith('.t.sol') && !name.endsWith('.dbg.json'),
		);

		// console.log('--------------------------');
		// console.log(files);
		// console.log('--------------------------');

		for (const file of files) {
			const filepath = file.path;
			if (file.directory || !filepath.endsWith('.json')) {
				continue;
			}
			const filename = slash(path.basename(filepath));
			const dirname = slash(path.dirname(file.relativePath));

			// const namePath = dirname.replace('.sol', '');
			const contractName = filename.replace('.json', '');
			// const shortName = artifact.artifactsEmitted[i];
			// console.log({path: filepath});
			const content = fs.readFileSync(filepath, 'utf-8');
			const parsed = JSON.parse(content);

			if (!parsed.buildInfoId) continue;

			// TODO read config for artifacts folder
			let buildInfoFilepath = path.join(artifactsPath, 'build-info', `${parsed.buildInfoId}.output.json`);

			if (!parsed.buildInfoId) {
				// support hardhat v2 artifacts files
				if (fs.existsSync(filepath.replace('.json', '.dbg.json'))) {
					// console.warn(`Artifact ${filepath} does not have a buildInfoId, but found a .dbg.json file. Using that instead.`);
					const dbgContent = fs.readFileSync(filepath.replace('.json', '.dbg.json'), 'utf-8');
					const dbgParsed = JSON.parse(dbgContent);
					const buildInfoRelativePath = dbgParsed.buildInfo;
					parsed.buildInfoId = path.basename(buildInfoRelativePath, '.json');
					// console.log({buildInfoRelativePath, buildInfoId: parsed.buildInfoId});
					buildInfoFilepath = path.join(artifactsPath, 'build-info', `${parsed.buildInfoId}.json`);
				}
			}

			// const backupBuildInfoFilepath = path.join(
			// 	'./generated',
			// 	buildInfoFilepath.slice(buildInfoFilepath.indexOf('/', 1))
			// );
			let buildInfoFilepathToUse = buildInfoFilepath;
			// if (!fs.existsSync(buildInfoFilepathToUse)) {
			// 	buildInfoFilepathToUse = backupBuildInfoFilepath;
			// }
			let parsedBuildInfo;
			if (!buildInfoCache.has(buildInfoFilepathToUse)) {
				if (!fs.existsSync(buildInfoFilepathToUse)) continue;
				const buildInfoContent = fs.readFileSync(buildInfoFilepathToUse, 'utf-8');
				parsedBuildInfo = JSON.parse(buildInfoContent);
				buildInfoCache.set(buildInfoFilepathToUse, parsedBuildInfo);
			} else {
				parsedBuildInfo = buildInfoCache.get(buildInfoFilepathToUse);
			}

			const solidityOutput = parsedBuildInfo.output.contracts[parsed.inputSourceName][contractName];
			const hardhatArtifactObject = {...parsed, ...solidityOutput};
			const {buildInfoId, _format, ...artifactObject} = hardhatArtifactObject;

			const fullName = `${dirname}/${contractName}`;
			contracts.push({fullName, contractName, artifact: artifactObject});
		}
	}

	writeTypedArtifacts(contracts, config.destinations);
}
