#! /usr/bin/env node
import {loadCliEnv} from './env.js';
import {run} from './index.js';
import {Command, Option} from 'commander';
import pkg from '../package.json' with {type: 'json'};
import {exportMetadata} from './metadata.js';
import {describeRpcFailure, readAndResolveConfig} from '@rocketh/node';
import {parseNames} from './deployments-to-verify.js';
try {
	loadCliEnv();
} catch (err) {
	// an env file ldenv refuses: its message names the file
	console.error(`rocketh-verify: ${(err as Error).message}`);
	process.exit(1);
}

const namesOptionDescription = 'comma-separated names of the deployments to verify (all by default)';

function namesOption(names: string | undefined): string[] | undefined {
	try {
		return parseNames(names);
	} catch (err) {
		console.error((err as Error).message);
		process.exit(1);
	}
}

const commandName = `rocketh-verify`;

const program = new Command();
program
	.name(commandName)
	.description('submit contract for verification')
	.version(pkg.version)

	.option('-d, --deployments <value>', 'folder where deployments are saved')
	.requiredOption('-e, --environment <value>', 'environment context to use');

program
	.command('etherscan')
	.description('submit contract for verification to etherscan')
	.option('--endpoint <value>', 'endpoint to connect to')
	.option('--license <value>', 'source code license')
	.option('--force-license', 'force the use of the license provided')
	.option('--min-interval <value>', 'min interval between request in ms (default 350)')
	.option('--fix-mispell', 'if set, will use correct spelling of form field')
	.option('--names <list>', namesOptionDescription)
	.option('--no-proxy-marking', 'do not ask etherscan to mark a verified <name>_Proxy as a proxy of its implementation')
	.action(
		async (options: {
			endpoint?: string;
			proxyMarking: boolean;
			names?: string;
			forceLicense: boolean;
			license: string;
			minInterval?: string;
			fixMispell?: boolean;
		}) => {
			const {environment, ...programOptions} = program.opts();
			const resolvedConfig = await readAndResolveConfig({...programOptions});
			await run(resolvedConfig, environment, {
				verifier: {
					type: 'etherscan',
					apiKey: process.env['ETHERSCAN_API_KEY'],
					endpoint: options.endpoint,
					forceLicense: options.forceLicense,
					license: options.license,
					fixMispell: options.fixMispell,
					proxyMarking: options.proxyMarking,
				},
				deploymentNames: namesOption(options.names),
				minInterval: options.minInterval ? parseInt(options.minInterval) : undefined,
			});
		},
	);

program
	.command('sourcify')
	.description('submit contract for verification to sourcify')
	.option('--endpoint <value>', 'endpoint to connect to')
	.option('--min-interval <value>', 'min interval between request in ms')
	.option('--names <list>', namesOptionDescription)
	.action(async (options: {endpoint?: string; minInterval?: string; names?: string}) => {
		const {environment, ...programOptions} = program.opts();
		const resolvedConfig = await readAndResolveConfig({...programOptions});
		await run(resolvedConfig, environment, {
			verifier: {
				type: 'sourcify',
				endpoint: options.endpoint,
			},
			deploymentNames: namesOption(options.names),
			minInterval: options.minInterval ? parseInt(options.minInterval) : undefined,
		});
	});

program
	.command('blockscout')
	.description('submit contract for verification to blockscout')
	.option('--endpoint <value>', 'endpoint to connect to')
	.option('--min-interval <value>', 'min interval between request in ms')
	.option('--names <list>', namesOptionDescription)
	// .option('--api <value>', 'api version (default to v2)')
	.action(async (options: {endpoint?: string; minInterval?: string; names?: string}) => {
		const {environment, ...programOptions} = program.opts();
		const resolvedConfig = await readAndResolveConfig({...programOptions});
		await run(resolvedConfig, environment, {
			verifier: {
				type: 'blockscout',
				endpoint: options.endpoint,
			},
			deploymentNames: namesOption(options.names),
			minInterval: options.minInterval ? parseInt(options.minInterval) : undefined,
		});
	});

program
	.command('metadata')
	.description('export metadata')
	.option('--out <value>', 'folder to write metadata into')
	.action(async (options: {out?: string}) => {
		const {environment, ...programOptions} = program.opts();
		const resolvedConfig = await readAndResolveConfig({...programOptions});
		await exportMetadata(resolvedConfig, environment, {out: options.out || '_metadata'});
	});

try {
	await program.parseAsync(process.argv);
} catch (err) {
	// something thrown that is not an error has no stack trace to show; an error keeps its own
	const failure = describeRpcFailure(err);
	if (failure === undefined) {
		throw err;
	}
	console.error(`${commandName}: ${failure}`);
	process.exit(1);
}
