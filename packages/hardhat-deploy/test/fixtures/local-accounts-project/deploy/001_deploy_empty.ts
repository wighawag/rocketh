import {deploy} from '@rocketh/deploy';
import {setupDeployScripts} from 'rocketh';

const {deployScript} = setupDeployScripts({deploy});

export default deployScript(
	async ({deploy}) => {
		// Init code returning one byte of code: the smallest contract there is.
		await deploy('Empty', {account: 'deployer', artifact: {abi: [], bytecode: '0x600160005360016000f3', metadata: ''}, args: []});
	},
	{tags: ['Empty']},
);
