import {deployScript, artifacts} from '../rocketh/deploy.js';

export default deployScript(
	async ({deploy, deployViaProxy, diamond, namedAccounts}) => {
		const {deployer, admin} = namedAccounts;

		// a plain contract
		await deploy('Counter', {account: deployer, artifact: artifacts.Counter, args: [42n]});

		// the same contract, at a deterministic (create2) address
		await deploy(
			'DeterministicCounter',
			{account: deployer, artifact: artifacts.Counter, args: [7n]},
			{deterministic: true},
		);

		// a contract behind a proxy, owned by another account
		await deployViaProxy(
			'Greeter',
			{account: deployer, artifact: artifacts.Greeter},
			{owner: admin, execute: {init: {methodName: 'init', args: ['hello']}}},
		);

		// a diamond, whose ABI is the merge of its facets
		await diamond('Diamond', {account: deployer}, {facets: [{artifact: artifacts.CounterFacet}], owner: admin});
	},
	{tags: ['demo']},
);
