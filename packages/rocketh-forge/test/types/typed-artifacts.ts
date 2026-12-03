/**
 * TYPE test, enforced by `pnpm typecheck` (this file is not run, it is only type-checked).
 *
 * It pins that the module `rocketh-forge artifacts` generates is actually typed: an artifact's ABI
 * reaches `deploy`, so a constructor argument of the wrong type, a missing one, or a contract that
 * does not exist fails `tsc` rather than the deployment. The module imported here is the committed
 * output the forge-artifacts test regenerates and compares byte for byte.
 */
import type {Environment} from 'rocketh/types';
import {deploy} from '@rocketh/deploy';
import * as artifacts from '../fixtures/basic/generated/artifacts/index.js';

export async function deployWithTypedArtifacts(env: Environment) {
	const deployer = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266';
	const _deploy = deploy(env);

	// `Greeter(string initial)`
	await _deploy('Greeter', {account: deployer, artifact: artifacts.Greeter, args: ['hello']});

	// @ts-expect-error the constructor takes a string, not a number
	await _deploy('Greeter', {account: deployer, artifact: artifacts.Greeter, args: [42n]});

	// @ts-expect-error the constructor takes an argument
	await _deploy('Greeter', {account: deployer, artifact: artifacts.Greeter, args: []});

	// `Counter(uint256 start, address initialOwner)`, from src/Counter.sol (another file also has a
	//  `Counter`, so both are exported under their full names)
	await _deploy(
		'Counter',
		{account: deployer, artifact: artifacts.src_Counter_sol_Counter, args: [1n, deployer]},
		{libraries: {Increment: '0x5fbdb2315678afecb367f032d93f642f64180aa3'}},
	);

	await _deploy('Counter', {
		account: deployer,
		artifact: artifacts.src_Counter_sol_Counter,
		// @ts-expect-error the second argument is an address
		args: [1n, 2n],
	});

	// @ts-expect-error the short name is ambiguous, so it is not exported
	artifacts.Counter;

	// the ABI's literal types: a function name the contract does not have is an error
	type GreeterFunctions = Extract<(typeof artifacts.Greeter.abi)[number], {type: 'function'}>['name'];
	const greeting: GreeterFunctions = 'greeting';
	// @ts-expect-error Greeter has no `setGreeting`
	const missing: GreeterFunctions = 'setGreeting';
	return [greeting, missing];
}
