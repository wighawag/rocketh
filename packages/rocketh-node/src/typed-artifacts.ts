/**
 * The typed-artifacts generator, shared by every toolchain.
 *
 * It writes, for each compiled contract, an `as const` module of its artifact and one of its ABI,
 * plus the two index modules a deploy script imports (`artifacts/index` and `abis/index`). It knows
 * nothing about where the contracts came from: each toolchain has an INPUT ADAPTER that reads its
 * own build output and hands the contracts over in a stable order (hardhat-deploy reads Hardhat's
 * `artifacts/`, `@rocketh/forge` reads forge's `out/`). Keeping the writer here, in one place, is
 * what keeps the generated shape identical for both: a fix to it lands in both at once.
 *
 * Names: a contract is exported under its short name (`Counter`) when that name is unique, and
 * under its full name with `/`, `.` and `-` turned into `_` (`src_Counter_sol_Counter`) when two
 * contracts share it, so generation never silently picks one of them.
 *
 * Files are only rewritten when their content changed, so a watcher or an editor is not churned by
 * a regeneration that changes nothing.
 */
import fs from 'node:fs';
import path from 'node:path';

// TODO option
const GENERATE_EMPTY_ARTIFACTS: boolean = false;
const REF_ARTIFACT_ABI = GENERATE_EMPTY_ARTIFACTS ? true : false;

export type TypedArtifactsMode = 'typescript' | 'javascript';

export type TypedArtifactsDestination = {
	/** The folder the `artifacts/` and `abis/` modules are written into. */
	folder: string;
	/** `typescript` writes `.ts` modules; `javascript` writes `.js` modules with `.d.ts` declarations. */
	mode: TypedArtifactsMode;
};

/** The artifact object written verbatim into the generated module. */
export type TypedArtifactData = {
	abi: readonly unknown[];
	bytecode?: string;
	[field: string]: unknown;
};

/** One contract as an input adapter hands it over. */
export type CompiledContract = {
	/**
	 * The contract's unambiguous name, `<source path>/<contract name>` (for example
	 * `contracts/Counter.sol/Counter`). It is also the path of the generated module.
	 */
	fullName: string;
	/** The contract's name, used as its export name when no other contract shares it. */
	contractName: string;
	artifact: TypedArtifactData;
};

function writeIfDifferent(filePath: string, newTextContent: string) {
	// Ensure we're working with a string
	const contentToWrite = String(newTextContent);

	try {
		let existingContent;

		try {
			existingContent = fs.readFileSync(filePath, 'utf8');
		} catch (error) {
			// File doesn't exist, write and return
			fs.writeFileSync(filePath, contentToWrite);
			return {written: true, reason: 'File did not exist'};
		}

		// Simple string comparison
		if (contentToWrite !== existingContent) {
			fs.writeFileSync(filePath, contentToWrite);
			return {written: true, reason: 'Content was different'};
		}

		return {written: false, reason: 'Content was identical'};
	} catch (error) {
		console.error('Error in writeIfDifferent:', error);
		throw error;
	}
}

function ensureDirExistsSync(folderPath: string) {
	// Check if directory already exists
	if (fs.existsSync(folderPath)) {
		return {created: false, reason: 'Directory already exists'};
	}

	// Directory doesn't exist, create it
	fs.mkdirSync(folderPath, {recursive: true});
	return {created: true, reason: 'Directory was created'};
}

type Artifacts = {[key: string]: TypedArtifactData};

function writeArtifactToFile(folder: string, canonicalName: string, data: TypedArtifactData, mode: TypedArtifactsMode) {
	const name = canonicalName.split('/').pop();
	const artifactName = `Artifact_${name}`;
	const tsFilepath = path.join(folder, 'artifacts', canonicalName) + '.ts';
	const folderPath = path.dirname(tsFilepath);
	ensureDirExistsSync(folderPath);
	if (mode === 'typescript') {
		const newContent = `export const ${artifactName}: ${JSON.stringify(data, null, 2)} = ${JSON.stringify(data, null, 2)} as const;`;
		writeIfDifferent(tsFilepath, newContent);
	} else if (mode === 'javascript') {
		const newContent = `export const ${artifactName} = /** @type {const} **/ (${JSON.stringify(data, null, 2)});`;
		const dtsContent = `export declare const ${artifactName}: ${JSON.stringify(data, null, 2)};`;
		const jsFilepath = path.join(folder, 'artifacts', canonicalName) + '.js';
		writeIfDifferent(jsFilepath, newContent);
		writeIfDifferent(jsFilepath.replace(/\.js$/, '.d.ts'), dtsContent);
	}
}

function writeArtifactIndexToFile(folder: string, data: Artifacts, mode: TypedArtifactsMode) {
	const tsFilepath = path.join(folder, 'artifacts', 'index') + '.ts';
	const folderPath = path.dirname(tsFilepath);
	ensureDirExistsSync(folderPath);
	if (mode === 'typescript') {
		let newContent = '';
		for (const canonicalName of Object.keys(data)) {
			const transformedName = canonicalName.replace(/[\/.\-]/g, '_');
			const name = canonicalName.split('/').pop();
			const artifactName = `Artifact_${name}`;
			const importNaming =
				canonicalName != name ? `${artifactName} as ${transformedName}` : `${artifactName} as ${name}`;
			newContent += `export {${importNaming}} from './${canonicalName}.js';\n`;
		}

		writeIfDifferent(tsFilepath, newContent);
	} else if (mode === 'javascript') {
		let newContent = '';
		for (const canonicalName of Object.keys(data)) {
			const transformedName = canonicalName.replace(/[\/.\-]/g, '_');
			const name = canonicalName.split('/').pop();
			const artifactName = `Artifact_${name}`;
			const importNaming =
				canonicalName != name ? `${artifactName} as ${transformedName}` : `${artifactName} as ${name}`;
			newContent += `export {${importNaming}} from './${canonicalName}.js';\n`;
		}
		const jsFilepath = path.join(folder, 'artifacts', 'index') + '.js';
		writeIfDifferent(jsFilepath, newContent);
		writeIfDifferent(jsFilepath.replace(/\.js$/, '.d.ts'), newContent);
	}
}

function writeABIDefinitionToFile(
	folder: string,
	canonicalName: string,
	data: TypedArtifactData,
	mode: TypedArtifactsMode,
) {
	const nameAsPath = canonicalName.split('/');
	const name = nameAsPath[nameAsPath.length - 1];
	const abiName = `Abi_${name}`;
	const artifactName = `Artifact_${name}`;
	const relativePath = `../`.repeat(nameAsPath.length);
	const tsFilepath = path.join(folder, 'abis', canonicalName) + '.ts';
	const folderPath = path.dirname(tsFilepath);
	ensureDirExistsSync(folderPath);

	if (REF_ARTIFACT_ABI) {
		if (mode === 'typescript') {
			const newContent = `import {${artifactName}} from '${relativePath}artifacts/${canonicalName}.js';
export type ${abiName} = (typeof ${artifactName})['abi'];\n
export const ${abiName}: ${abiName} = ${artifactName}['abi'];\n`;
			writeIfDifferent(tsFilepath, newContent);
		} else if (mode === 'javascript') {
			const jsFilepath = path.join(folder, 'abis', canonicalName) + '.js';
			const newContent = `export {};\n`;
			const dtsContent = `import {${artifactName}} from '${relativePath}artifacts/${canonicalName}.js';
export type ${abiName} = (typeof ${artifactName})['abi'];\n
export const ${abiName} = ${artifactName}['abi'];\n`;

			writeIfDifferent(jsFilepath, newContent);
			writeIfDifferent(jsFilepath.replace(/\.js$/, '.d.ts'), dtsContent);
		}
	} else {
		if (mode === 'typescript') {
			const newContent = `export type ${abiName} = ${JSON.stringify(data.abi, null, 2)};
export const ${abiName}: ${abiName} = ${JSON.stringify(data.abi, null, 2)};\n`;
			writeIfDifferent(tsFilepath, newContent);
		} else if (mode === 'javascript') {
			const jsFilepath = path.join(folder, 'abis', canonicalName) + '.js';
			const newContent = `export const ${abiName} = /** @type {const} **/ (${JSON.stringify(data.abi, null, 2)});`;
			const dtsContent = `export type ${abiName} = ${JSON.stringify(data.abi, null, 2)};
export declare const ${abiName}: ${abiName};\n`;
			writeIfDifferent(jsFilepath, newContent);
			writeIfDifferent(jsFilepath.replace(/\.js$/, '.d.ts'), dtsContent);
		}
	}
}

function writeABIDefinitionIndexToFile(folder: string, data: Artifacts, mode: TypedArtifactsMode) {
	const tsFilepath = path.join(folder, 'abis', 'index') + '.ts';
	const folderPath = path.dirname(tsFilepath);
	ensureDirExistsSync(folderPath);
	if (mode === 'typescript') {
		let newContent = '';
		for (const canonicalName of Object.keys(data)) {
			const transformedName = canonicalName.replace(/[\/.\-]/g, '_');
			const name = canonicalName.split('/').pop();
			const abiName = `Abi_${name}`;
			const importNaming = canonicalName != name ? `${abiName} as ${transformedName}` : `${abiName} as ${name}`;
			newContent += `export {${importNaming}} from "./${canonicalName}.js"\n`;
		}
		writeIfDifferent(tsFilepath, newContent);
	} else if (mode === 'javascript') {
		const jsFilepath = path.join(folder, 'abis', 'index') + '.js';
		let newContent = '';
		for (const canonicalName of Object.keys(data)) {
			const transformedName = canonicalName.replace(/[\/.\-]/g, '_');
			const name = canonicalName.split('/').pop();
			const abiName = `Abi_${name}`;
			const importNaming = canonicalName != name ? `${abiName} as ${transformedName}` : `${abiName} as ${name}`;
			newContent += `export {${importNaming}} from "./${canonicalName}.js"\n`;
		}
		writeIfDifferent(jsFilepath, newContent);
		writeIfDifferent(jsFilepath.replace(/\.js$/, '.d.ts'), newContent);
	}
}

/**
 * The names the contracts are generated under, in generation order: the short name of every
 * contract whose name is unique, the full name of every other one. A contract without bytecode (an
 * interface, an abstract contract) gets an ABI module but no artifact module.
 */
export function resolveTypedArtifactNames(contracts: Iterable<CompiledContract>): {
	allArtifacts: Artifacts;
	artifactsWithBytecode: Artifacts;
} {
	const allArtifacts: Artifacts = {};
	const artifactsWithBytecode: Artifacts = {};
	const shortNameDict: {[shortName: string]: boolean} = {};

	for (const {fullName, contractName, artifact: artifactObject} of contracts) {
		const hasBytecode = artifactObject.bytecode && artifactObject.bytecode !== '0x';

		allArtifacts[fullName] = artifactObject;

		if (hasBytecode) {
			artifactsWithBytecode[fullName] = artifactObject;
		}
		if (shortNameDict[contractName]) {
			delete allArtifacts[contractName];
			delete artifactsWithBytecode[contractName];
		} else {
			allArtifacts[contractName] = artifactObject;
			if (hasBytecode) {
				artifactsWithBytecode[contractName] = artifactObject;
			}
			shortNameDict[contractName] = true;
		}
	}

	for (const key of Object.keys(allArtifacts)) {
		if (key.indexOf('/') >= 0) {
			const split = key.split('/');
			if (split.length > 1) {
				const shortName = split[split.length - 1];
				if (allArtifacts[shortName]) {
					delete allArtifacts[key];
					delete artifactsWithBytecode[key];
				}
			}
		}
	}

	return {allArtifacts, artifactsWithBytecode};
}

/**
 * Write the typed artifacts of `contracts` into every destination. The ORDER of `contracts` is the
 * order of the index modules, so an input adapter hands them over in a stable order.
 */
export function writeTypedArtifacts(
	contracts: Iterable<CompiledContract>,
	destinations: readonly TypedArtifactsDestination[],
): void {
	const {allArtifacts, artifactsWithBytecode} = resolveTypedArtifactNames(contracts);

	for (const destination of destinations) {
		const generatedFolder = destination.folder;
		const mode = destination.mode;
		for (const key of Object.keys(allArtifacts)) {
			writeABIDefinitionToFile(generatedFolder, key, allArtifacts[key], mode);
			const artifactWithBytecode = artifactsWithBytecode[key];
			if (artifactWithBytecode || GENERATE_EMPTY_ARTIFACTS) {
				writeArtifactToFile(generatedFolder, key, allArtifacts[key], mode);
			}
		}

		writeArtifactIndexToFile(generatedFolder, GENERATE_EMPTY_ARTIFACTS ? allArtifacts : artifactsWithBytecode, mode);
		writeABIDefinitionIndexToFile(generatedFolder, allArtifacts, mode);
	}
}
