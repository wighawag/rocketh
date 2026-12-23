#! /usr/bin/env node
import {Command, Option} from 'commander';
import {hookup, setupLogger} from 'named-logs-console';
import {loadCliEnv} from './env.js';
import path from 'node:path';
import pkg from '../package.json' with {type: 'json'};
import {packagesWithLogsEnabled} from '@rocketh/node';
import {describeRpcFailure} from 'rocketh';
import {generateForgeArtifacts} from './forge-artifacts.js';
import {readFoundryConfig} from './foundry-config.js';
import {
	applyPackageJsonOptions,
	collect,
	commandLineArguments,
	readArtifactsArguments,
	recordArtifactsArguments,
	regenerateCommand,
} from './project-options.js';
import {generateSolidity} from './solidity/index.js';

hookup();
try {
	loadCliEnv();
} catch (err) {
	// an env file ldenv refuses: its message names the file
	console.error(`rocketh-forge: ${(err as Error).message}`);
	process.exit(1);
}

/**
 * `level` for rocketh-forge's own logs. rocketh's (a deployment's progress, when the fixture is
 * made) show at that level when `deploymentLogs` is set, and only their warnings and errors
 * otherwise.
 */
function setupLogs(level: string | undefined, deploymentLogs: boolean) {
	const levels: Record<string, number> = {error: 1, warn: 2, info: 3, debug: 4, trace: 5};
	let asNumber = 3;
	if (level) {
		asNumber = levels[level] ?? parseInt(level);
		if (isNaN(asNumber)) {
			asNumber = 3;
		}
	}
	setupLogger(packagesWithLogsEnabled, {enabled: true, level: deploymentLogs ? asNumber : Math.min(asNumber, 2)});
	setupLogger('@rocketh/forge', {enabled: true, level: asNumber});
}

function fail(err: unknown): never {
	console.error(describeRpcFailure(err) ?? (err as Error).message);
	process.exit(1);
}

async function run(action: () => Promise<void>) {
	try {
		await action();
	} catch (err) {
		fail(err);
	}
}

const program = new Command();
program
	.name('rocketh-forge')
	.version(pkg.version)
	.description('Foundry support for rocketh: typed artifacts from forge, and deployments in Solidity')
	// a command's options may also come from the project's package.json ("rocketh-forge")
	.hook('preAction', (_, command) => applyPackageJsonOptions(command, command.opts().root ?? process.cwd()));

program
	.command('artifacts')
	.description("generate typed artifacts from forge's out/ (run it after `forge build`)")
	.option('--root <folder>', 'the project root, holding foundry.toml (default: the current folder)')
	.option('--out <folder>', "forge's output folder (default: foundry.toml's `out`, else `out`)")
	.option('--src <folder>', "the sources' folder (default: foundry.toml's `src`, else `src`)")
	.option(
		'--sources <paths>',
		'folders or files whose contracts are generated, instead of `src` (repeatable, or comma-separated)',
		collect,
	)
	.option('--output <folder>', 'where to write the typed artifacts', 'generated')
	.addOption(
		new Option('--mode <mode>', 'write `.ts` modules or `.js` modules with `.d.ts`')
			.choices(['javascript', 'typescript'])
			.default('javascript'),
	)
	.option('--log-level <level>', 'log level')
	.action((options, command: Command) =>
		run(async () => {
			setupLogs(options.logLevel, true);
			const {config, contracts, destinations} = generateForgeArtifacts({
				root: options.root,
				out: options.out,
				src: options.src,
				sources: options.sources,
				destinations: [{folder: options.output, mode: options.mode}],
			});
			// for the command a stale fixture tells the user to run
			recordArtifactsArguments(config, commandLineArguments(command));
			console.log(
				`typed artifacts for ${contracts.length} contract${contracts.length === 1 ? '' : 's'} in ${destinations
					.map((d) => path.relative(process.cwd(), d.folder) || '.')
					.join(', ')}`,
			);
		}),
	);

program
	.command('solidity')
	.description(
		'generate the Solidity Deployer and typed accessors, and the fixture `forge test` reads (made by running the deploy scripts on a fresh anvil)',
	)
	.option(
		'--root <folder>',
		'the project root, holding foundry.toml and the rocketh config (default: the current folder)',
	)
	.option('--out <folder>', "forge's output folder (default: foundry.toml's `out`, else `out`)")
	.option('--output <folder>', 'where to write the Solidity files and the fixture', 'generated/solidity')
	.option('--deployments <folder>', "the environments' records", 'deployments')
	.option(
		'-e, --environments <names>',
		'only these environments, for the accessors and for selection by chain (repeatable, or comma-separated; default: every environment, listed at test time)',
		collect,
	)
	.option(
		'--solc <version>',
		"the solc version Deployments.g.sol is compiled by; deployed contracts compiled by another get an interface (default: foundry.toml's solc, else the version most of them were compiled by)",
	)
	.option('--no-fixture', 'do not run the deploy scripts to make the fixture')
	.option('--anvil <path>', 'the anvil executable the fixture is made on', 'anvil')
	.option('--verbose', "print the deployment's progress while the fixture is made")
	.option('--log-level <level>', 'log level')
	.action((options, command: Command) =>
		run(async () => {
			setupLogs(options.logLevel, options.verbose === true);
			const {anvilFixtureChain} = await import('./solidity/fixture-chain.js');
			const result = await generateSolidity({
				root: options.root,
				out: options.out,
				output: options.output,
				deployments: options.deployments,
				environments: options.environments,
				solc: options.solc,
				fixture: options.fixture,
				fixtureChain: anvilFixtureChain({anvil: options.anvil}),
				regenerateCommand: regenerateCommand({
					artifacts: readArtifactsArguments(readFoundryConfig(options.root)),
					solidity: commandLineArguments(command),
				}),
			});
			const environments = result.sources.map((s) => s.name);
			console.log(
				`Solidity accessors for ${result.accessors.length} deployment${
					result.accessors.length === 1 ? '' : 's'
				} (${environments.length > 0 ? environments.join(', ') : 'no deployments found'}) in ${options.output}`,
			);
			if (result.fsPermissionsHint) {
				console.warn(`\n${result.fsPermissionsHint}\n`);
			}
		}),
	);

// awaited: should a command never settle, Node then exits with an error code (13) instead of 0
try {
	await program.parseAsync(process.argv);
} catch (err) {
	fail(err);
}
