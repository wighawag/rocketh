import {deployScript, artifacts} from '../rocketh/deploy.js';

export default deployScript(
	async ({deploy, deployViaProxy, diamond, execute, namedAccounts}) => {
		const {deployer, admin, multisig} = namedAccounts;

		// a plain contract
		await deploy('Counter', {account: deployer, artifact: artifacts.Counter, args: [42n]});

		// the same contract, at a deterministic (create2) address
		const deterministicCounter = await deploy(
			'DeterministicCounter',
			{account: deployer, artifact: artifacts.Counter, args: [7n]},
			{deterministic: true},
		);

		// a step made by an account rocketh cannot sign for
		await execute(deterministicCounter, {account: multisig, functionName: 'inc'});

		// a contract behind a proxy, owned by another account
		await deployViaProxy(
			'Greeter',
			{account: deployer, artifact: artifacts.Greeter},
			{owner: admin, execute: {init: {methodName: 'init', args: ['hello']}}},
		);

		// a library, deployed on its own and linked into a contract
		const mathLib = await deploy('MathLib', {account: deployer, artifact: artifacts.MathLib});
		await deploy('Tripler', {account: deployer, artifact: artifacts.Tripler}, {libraries: {MathLib: mathLib.address}});

		// a contract compiled by another solc version than the rest
		await deploy('Pinned', {account: deployer, artifact: artifacts.Pinned});

		// a diamond, whose ABI is the merge of its facets (one with an event named like a function of
		//  the other, which its generated interface leaves out)
		await diamond(
			'Diamond',
			{account: deployer},
			{facets: [{artifact: artifacts.CounterFacet}, {artifact: artifacts.PingFacet}], owner: admin},
		);
	},
	{tags: ['demo']},
);
