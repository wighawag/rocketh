/**
 * `@rocketh/forge`: everything Foundry-specific in rocketh.
 *
 * - typed artifacts from forge's `out/` (`generateForgeArtifacts`, the `rocketh-forge artifacts`
 *   command), the same modules hardhat-deploy generates from Hardhat's artifacts;
 * - the Solidity access layer that lets `forge test` and `forge script` read what rocketh deployed,
 *   by name and typed (`generateSolidity`, the `rocketh-forge solidity` command).
 */
export {readFoundryConfig, readTomlTable, type FoundryConfig} from './foundry-config.js';
export {
	generateForgeArtifacts,
	readForgeArtifacts,
	parseForgeArtifact,
	isDeployableSource,
	missingSourceContent,
	toCompiledContracts,
	DEFAULT_TYPED_ARTIFACTS_FOLDER,
	DEFAULT_TYPED_ARTIFACTS_MODE,
	type ForgeContract,
	type GenerateForgeArtifactsOptions,
} from './forge-artifacts.js';
export * from './solidity/index.js';
