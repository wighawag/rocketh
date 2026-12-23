#! /usr/bin/env node
import {hookup, setupLogger} from 'named-logs-console';
import {loadCliEnv} from './env.js';
import pkg from '../package.json' with {type: 'json'};
import {loadAndExecuteDeploymentsFromFiles} from './executor/index.js';
import {packagesWithLogsEnabled} from './index.js';
import {buildCLIProgram, type RockethCLIOptions} from './cli-options.js';
import {executionParamsFromCLI, runFromCLI} from './cli-run.js';
import {runKeystoreCLI} from './keystore-cli.js';

hookup();
try {
	loadCliEnv();
} catch (err) {
	// an env file ldenv refuses: its message names the file
	console.error(`rocketh: ${(err as Error).message}`);
	process.exit(1);
}

// Only as the FIRST word, where a deploy run takes none: `rocketh -e keystore` is still a deploy run.
if (process.argv[2] === 'keystore') {
	// Not `process.exit`, which can lose what is still being written to a pipe.
	process.exitCode = await runKeystoreCLI(process.argv.slice(3));
} else {
	deploy();
}

function deploy(): void {
	const program = buildCLIProgram(pkg.version);
	program.parse(process.argv);

	const options = program.opts<RockethCLIOptions>();

	let logLevelAsNumber = 3;
	if (options.logLevel) {
		logLevelAsNumber = parseInt(options.logLevel);
		if (isNaN(logLevelAsNumber)) {
			switch (options.logLevel) {
				case 'error':
					logLevelAsNumber = 1;
					break;
				case 'warn':
					logLevelAsNumber = 2;
					break;
				case 'info':
					logLevelAsNumber = 3;
					break;
				case 'debug':
					logLevelAsNumber = 4;
					break;
				case 'trace':
					logLevelAsNumber = 5;
					break;
			}
		}
	}

	setupLogger(packagesWithLogsEnabled, {
		enabled: true,
		level: logLevelAsNumber,
	});

	// The whole boundary, in one typed call (see `toExecutionParams`). It REFUSES an option value core
	//  cannot accept by throwing, and reporting that refusal is the bin script's job: a bad flag is a
	//  message on stderr and a non-zero exit, not a stack trace (see `executionParamsFromCLI`).
	const executionParams = executionParamsFromCLI(options);

	// A named account that cannot be resolved is a configuration mistake too, and is reported the
	//  same way (see `runFromCLI`); any other failure keeps its stack trace.
	if (executionParams) {
		runFromCLI(() => loadAndExecuteDeploymentsFromFiles(executionParams));
	}
}
