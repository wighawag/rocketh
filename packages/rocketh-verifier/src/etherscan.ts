/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from 'fs';
import * as qs from 'neoqs';
import chalk from 'chalk';
import {matchAll} from './utils/match-all.js';
import {findLibrarySourcePath, findLibrarySourcePathFromLinkReferences} from './library-source.js';
import {UnknownDeployments} from '@rocketh/core/types';
import {EtherscanOptions} from './index.js';

const defaultEndpoint = `https://api.etherscan.io/v2/api`;

// Etherscan's free tier allows 3 calls per second
const defaultMinInterval = 350;
// "Max calls per sec rate limit reached (3/sec)": retried after each of these delays, then given up
const rateLimitRetryDelays = [1000, 2000, 4000];
// "Unable to locate ContractCode": Etherscan has not indexed the contract yet, which takes about a
// minute after the deployment, longer for a contract made by a factory
const notIndexedRetryDelays = [10_000, 20_000, 30_000, 30_000, 30_000];
const statusPollInterval = 10 * 1000;
const maxProxyStatusPolls = 6;

type EtherscanResponse = {status?: string; message?: string; result?: unknown};

function resultSays(json: EtherscanResponse | undefined, pattern: RegExp): boolean {
	return (
		(typeof json?.result === 'string' && pattern.test(json.result)) ||
		(typeof json?.message === 'string' && pattern.test(json.message))
	);
}

function isRateLimited(json: EtherscanResponse | undefined): boolean {
	return resultSays(json, /rate limit/i);
}

function isNotIndexedYet(json: EtherscanResponse | undefined): boolean {
	return resultSays(json, /Unable to locate ContractCode/i);
}

// "Already Verified" (checkverifystatus) or "Contract source code already verified" (verifysourcecode),
// with status '0': Etherscan verified the contract on its own, e.g. by a similar match while the
// submission waited in its queue
function isAlreadyVerified(json: EtherscanResponse | undefined): boolean {
	return resultSays(json, /already verified/i);
}
function log(...args: any[]) {
	console.log(...args);
}

function logError(...args: any[]) {
	console.log(chalk.red(...args));
}

function logInfo(...args: any[]) {
	console.log(chalk.yellow(...args));
}

function logSuccess(...args: any[]) {
	console.log(chalk.green(...args));
}

function sleep(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeRequestIfRequested(
	write: boolean,
	networkName: string,
	name: string,
	request: string,
	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	postData: any,
) {
	if (write) {
		try {
			fs.mkdirSync('etherscan_requests');
		} catch (e) {}
		const folder = `etherscan_requests/${networkName}`;
		try {
			fs.mkdirSync(folder);
		} catch (e) {}
		fs.writeFileSync(`${folder}/${name}.formdata`, request);
		fs.writeFileSync(`${folder}/${name}.json`, JSON.stringify(postData));
		fs.writeFileSync(`${folder}/${name}_multi-source.json`, postData.sourceCode);
	}
}

export function extractOneLicenseFromSourceFile(source: string): string | undefined {
	const licenses = extractLicenseFromSources(source);
	if (licenses.length === 0) {
		return undefined;
	}
	return licenses[0]; // TODO error out on multiple SPDX ?
}

export function extractLicenseFromSources(metadata: string): string[] {
	const regex = /\/\/\s*\t*SPDX-License-Identifier:\s*\t*(.*?)[\s\\]/g;
	const matches = matchAll(metadata, regex).toArray();
	const licensesFound: {[license: string]: boolean} = {};
	const licenses = [];
	if (matches) {
		for (const match of matches) {
			if (!licensesFound[match]) {
				licensesFound[match] = true;
				licenses.push(match);
			}
		}
	}
	return licenses;
}

export function getLicenseType(license: string): undefined | number {
	const licenseType = (() => {
		if (license === 'None') {
			return 1;
		}
		if (license === 'UNLICENSED') {
			return 2;
		}
		if (license === 'MIT') {
			return 3;
		}
		if (license === 'GPL-2.0') {
			return 4;
		}
		if (license === 'GPL-3.0') {
			return 5;
		}
		if (license === 'LGPL-2.1') {
			return 6;
		}
		if (license === 'LGPL-3.0') {
			return 7;
		}
		if (license === 'BSD-2-Clause') {
			return 8;
		}
		if (license === 'BSD-3-Clause') {
			return 9;
		}
		if (license === 'MPL-2.0') {
			return 10;
		}
		if (license === 'OSL-3.0') {
			return 11;
		}
		if (license === 'Apache-2.0') {
			return 12;
		}
		if (license === 'AGPL-3.0') {
			return 13;
		}
		if (license === 'BUSL-1.1') {
			return 14;
		}
	})();
	return licenseType;
}

export async function submitSourcesToEtherscan(
	env: {
		deployments: UnknownDeployments;
		networkName: string;
		chainId: string;
		deploymentNames?: string[];
		minInterval?: number;
		logErrorOnFailure?: boolean;
	},
	config?: EtherscanOptions,
): Promise<void> {
	config = config || {type: 'etherscan'};
	const licenseOption = config.license;
	const forceLicense = config.forceLicense;
	const etherscanApiKey = config.apiKey;
	const all = env.deployments;
	const networkName = env.networkName;
	let endpoint = config.endpoint;
	if (!endpoint) {
		endpoint = defaultEndpoint;
	}
	const minInterval = env.minInterval ?? defaultMinInterval;

	let lastRequestAt: number | undefined;
	async function pacedFetch(url: string, init?: RequestInit): Promise<Response> {
		if (lastRequestAt !== undefined) {
			const wait = lastRequestAt + minInterval - Date.now();
			if (wait > 0) {
				await sleep(wait);
			}
		}
		lastRequestAt = Date.now();
		return fetch(url, init);
	}

	// `json` is undefined when the response is not JSON
	async function request(
		url: string,
		init?: RequestInit,
		options?: {retryWhenNotIndexed?: boolean; name?: string},
	): Promise<{text: string; json: any}> {
		let rateLimitRetries = 0;
		let notIndexedRetries = 0;
		while (true) {
			const response = await pacedFetch(url, init);
			const text = await response.text();
			let json: any;
			try {
				json = JSON.parse(text);
			} catch {
				return {text, json: undefined};
			}
			if (isRateLimited(json) && rateLimitRetries < rateLimitRetryDelays.length) {
				const delay = rateLimitRetryDelays[rateLimitRetries++];
				logInfo(`etherscan rate limit reached ("${json.result}"), retrying in ${delay / 1000}s ...`);
				await sleep(delay);
				continue;
			}
			if (options?.retryWhenNotIndexed && isNotIndexedYet(json) && notIndexedRetries < notIndexedRetryDelays.length) {
				const delay = notIndexedRetryDelays[notIndexedRetries++];
				logInfo(
					`etherscan has not indexed ${options.name ?? 'the contract'} yet ("${json.result}"), retrying in ${delay / 1000}s (${notIndexedRetries}/${notIndexedRetryDelays.length}) ...`,
				);
				await sleep(delay);
				continue;
			}
			return {text, json};
		}
	}

	// resolves to 'verified' when the contract is verified, by this call or before
	async function submit(name: string): Promise<'verified' | void> {
		const deployment = all[name];
		const {address, metadata: metadataString} = deployment;
		const {text: abiText, json} = await request(
			`${endpoint}?chainid=${env.chainId}&module=contract&action=getabi&address=${address}&apikey=${etherscanApiKey}`,
		);
		if (!json) {
			return logError(`failed to get abi`, abiText);
		}
		let contractABI;
		if (json.status !== '0') {
			try {
				contractABI = JSON.parse(json.result);
			} catch (e) {
				logError(`faled to get abi`, JSON.stringify(json), e);
				return;
			}
		}
		if (contractABI && contractABI !== '') {
			log(`already verified: ${name} (${address}), skipping.`);
			return 'verified';
		}

		if (!metadataString) {
			logError(`Contract ${name} was deployed without saving metadata. Cannot submit to etherscan, skipping.`);
			return;
		}
		const metadata = JSON.parse(metadataString);
		const compilationTarget = metadata.settings?.compilationTarget;

		let contractFilepath;
		let contractName;
		if (compilationTarget) {
			contractFilepath = Object.keys(compilationTarget)[0];
			contractName = compilationTarget[contractFilepath];
		}

		if (!contractFilepath || !contractName) {
			return logError(
				`Failed to extract contract fully qualified name from metadata.settings.compilationTarget for ${name}. Skipping.`,
			);
		}

		const contractNamePath = `${contractFilepath}:${contractName}`;

		// forge's default metadata lists each source by hash and URL only: nothing to submit
		const sourcesWithoutContent = Object.keys(metadata.sources ?? {}).filter(
			(sourcePath) => typeof metadata.sources[sourcePath]?.content !== 'string',
		);
		if (sourcesWithoutContent.length > 0) {
			return logError(
				`the metadata recorded for ${name} (${contractNamePath}) has no source content (${sourcesWithoutContent.join(', ')}), so there is nothing to submit. forge leaves it out by default: set \`use_literal_content = true\` in foundry.toml, run \`forge build\`, and redeploy, since a deployment keeps the metadata it was made with. Skipping.`,
			);
		}

		const contractSourceFile = metadata.sources[contractFilepath].content;
		const sourceLicenseType = extractOneLicenseFromSourceFile(contractSourceFile);

		let license = licenseOption;
		if (!sourceLicenseType) {
			if (!license) {
				return logError(
					`no license speccified in the source code for ${name} (${contractNamePath}), Please use option --license <SPDX>`,
				);
			}
		} else {
			if (license && license !== sourceLicenseType) {
				if (!forceLicense) {
					return logError(
						`mismatch for --license option (${licenseOption}) and the one specified in the source code for ${name}.\nLicenses found in source : ${sourceLicenseType}\nYou can use option --force-license to force option --license`,
					);
				}
			} else {
				license = sourceLicenseType;
				if (!getLicenseType(license)) {
					return logError(
						`license :"${license}" found in source code for ${name} (${contractNamePath}) but this license is not supported by etherscan, list of supported license can be found here : https://etherscan.io/contract-license-types . This tool expect the SPDX id, except for "None" and "UNLICENSED"`,
					);
				}
			}
		}

		const licenseType = getLicenseType(license);

		if (!licenseType) {
			return logError(
				`license :"${license}" not supported by etherscan, list of supported license can be found here : https://etherscan.io/contract-license-types . This tool expect the SPDX id, except for "None" and "UNLICENSED"`,
			);
		}

		let solcInput: {
			language: string;
			settings: any;
			sources: Record<string, {content: string}>;
		};

		const settings = {...metadata.settings};
		delete settings.compilationTarget;
		solcInput = {
			language: metadata.language,
			settings,
			sources: {},
		};
		for (const sourcePath of Object.keys(metadata.sources)) {
			const source = metadata.sources[sourcePath];
			// only content as this fails otherwise
			solcInput.sources[sourcePath] = {
				content: source.content,
			};
		}

		// Adding Libraries ....
		// Per the Solidity standard-json input spec (and what @nomicfoundation/hardhat-verify
		// emits), `settings.libraries` must be keyed by the source file where each library
		// is DEFINED, not by the consuming contract's source path. Etherscan rejects the
		// latter shape, which breaks verification of any contract linking to a library.
		// See: https://github.com/wighawag/rocketh/issues/49
		//
		// Resolution order for that defining source path:
		//   1. The compiler `linkReferences` / `deployedLinkReferences` persisted on the
		//      deployment. These are already keyed by the defining source path, so this is
		//      the authoritative, heuristic-free lookup.
		//   2. Fallback: scan `metadata.sources` (AST, then a `library <Name>` content
		//      match) for deployments that carry no usable linkReferences.
		if (deployment.libraries) {
			const settings = solcInput.settings;
			settings.libraries = settings.libraries || {};
			for (const libraryName of Object.keys(deployment.libraries)) {
				const librarySourcePath =
					findLibrarySourcePathFromLinkReferences(
						libraryName,
						deployment.linkReferences,
						deployment.deployedLinkReferences,
					) ?? findLibrarySourcePath(libraryName, metadata.sources);
				if (!librarySourcePath) {
					return logError(
						`Failed to resolve the defining source path for linked library "${libraryName}" while verifying ${name} (${contractNamePath}). ` +
							`The library must be present in the deployment's compilation metadata (metadata.sources) so it can be keyed correctly in the standard-json input sent to Etherscan. Skipping.`,
					);
				}
				if (!settings.libraries[librarySourcePath]) {
					settings.libraries[librarySourcePath] = {};
				}
				settings.libraries[librarySourcePath][libraryName] = deployment.libraries[libraryName];
			}
		}
		const solcInputString = JSON.stringify(solcInput);

		logInfo(`verifying ${name} (${address}) ...`);

		let constructorArguments: string | undefined;
		if (deployment.argsData) {
			constructorArguments = deployment.argsData.slice(2);
		} else {
			// TODO ?
			// logInfo(`no argsData found, falling back on args (hardhat-deploy v1)`);
			// if ((deployment as any).args) {
			// 	const constructorABI: {inputs: any[]} = deployment.abi.find(
			// 	  (v) => v.type === 'constructor'
			// 	);
			// 	if (constructorABI) {
			// 	  constructorArguements = encode
			// 		.encode(constructor.inputs, deployment.args)
			// 		.slice(2);
			// 	}
			//   } else {
			// 	logInfo(`no args found, assuming empty constructor...`);
			//   }
			logInfo(`no args found, assuming empty constructor...`);
		}

		const postData: {
			[fieldName: string]: string | number | void | undefined; // TODO type
		} = {
			apikey: etherscanApiKey,
			module: 'contract',
			action: 'verifysourcecode',
			contractaddress: address,
			sourceCode: solcInputString,
			codeformat: 'solidity-standard-json-input',
			contractname: contractNamePath,
			compilerversion: `v${metadata.compiler.version}`, // see http://etherscan.io/solcversions for list of support versions
			constructorArguements: constructorArguments, // note the spelling mistake by etherscan
			licenseType,
		};

		if (config?.fixMispell) {
			postData.constructorArguments = postData.constructorArguements;
			delete postData.constructorArguements;
		}

		const formDataAsString = qs.stringify(postData);
		const data = new URLSearchParams();
		for (const entry of Object.entries(postData)) {
			if (entry[1]) {
				if (typeof entry[1] === 'number') {
					data.append(entry[0], entry[1].toString());
				} else {
					data.append(entry[0], entry[1]);
				}
			}
		}
		const {text, json: submissionJson} = await request(
			`${endpoint}?chainid=${env.chainId}`,
			{
				method: 'POST',
				headers: {'content-type': 'application/x-www-form-urlencoded'},
				body: data,
			},
			{retryWhenNotIndexed: true, name: `${name} (${address})`},
		);

		let guid: string | undefined;
		try {
			if (!submissionJson) {
				throw new Error(`not JSON`);
			}
			if (submissionJson?.status === '1') {
				guid = submissionJson.result;
			} else if (isAlreadyVerified(submissionJson)) {
				log(`already verified: ${name} (${address}) ("${submissionJson.result}").`);
				return 'verified';
			} else {
				logError(
					`contract ${name} failed to submit : "${submissionJson.message}" : "${submissionJson.result}"`,
					JSON.stringify(submissionJson),
				);
				writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
				return;
			}
		} catch (err) {
			logError(`failed to parse response`, text, err);
			writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
			return;
		}

		if (!guid) {
			logError(`contract submission for ${name} failed to return a guid`);
			writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
			return;
		}

		async function checkStatus(): Promise<'success' | 'already verified' | 'failure' | undefined> {
			const {json: statusJson} = await request(
				`${endpoint}?chainid=${env.chainId}&apikey=${etherscanApiKey}&guid=${guid}&module=contract&action=checkverifystatus`,
			);
			const json = statusJson ?? {};

			// blockscout seems to return status == 1 in case of failure
			// so we check string first
			if (json.result === 'Pending in queue') {
				return undefined;
			}
			if (isAlreadyVerified(json)) {
				return 'already verified';
			}
			if (json.result !== 'Fail - Unable to verify') {
				if (json.status === '1') {
					// console.log(statusData);
					return 'success';
				}
			}
			logError(`Failed to verify contract ${name}: ${json.message}, ${json.result}`);

			logError(
				JSON.stringify(
					{
						apikey: 'XXXXXX',
						module: 'contract',
						action: 'verifysourcecode',
						contractaddress: address,
						sourceCode: '...',
						codeformat: 'solidity-standard-json-input',
						contractname: contractNamePath,
						compilerversion: `v${metadata.compiler.version}`, // see http://etherscan.io/solcversions for list of support versions
						constructorArguements: constructorArguments, // note the spelling mistake by etherscan
						licenseType,
					},
					null,
					'  ',
				),
			);
			// logError(JSON.stringify(postData, null, "  "));
			// logInfo(postData.sourceCode);
			return 'failure';
		}

		logInfo('waiting for result...');
		let result;
		while (!result) {
			await sleep(statusPollInterval);
			result = await checkStatus();
		}

		if (result === 'success') {
			logSuccess(` => contract ${name} is now verified`);
		}
		if (result === 'already verified') {
			log(`already verified: ${name} (${address}), by Etherscan while the submission was queued.`);
		}

		if (result === 'failure') {
			writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
			logInfo('Etherscan failed to verify the source provided');
		} else {
			writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
			return 'verified';
		}
	}

	// asks Etherscan to show `proxyName` as a proxy of `implementation` ("Read/Write as Proxy")
	async function markAsProxy(proxyName: string, aliasName: string, proxyAddress: string, implementation: string) {
		const {json: sourceCode} = await request(
			`${endpoint}?chainid=${env.chainId}&module=contract&action=getsourcecode&address=${proxyAddress}&apikey=${etherscanApiKey}`,
		);
		const current = Array.isArray(sourceCode?.result) ? sourceCode.result[0] : undefined;
		if (typeof current?.Proxy !== 'string' || typeof current.Implementation !== 'string') {
			// e.g. an Etherscan-compatible explorer reached through --endpoint that does not report proxies
			logInfo(
				`not marking ${proxyName} (${proxyAddress}) as a proxy: the explorer's getsourcecode answer does not say whether it is one (use --no-proxy-marking to skip this step)`,
			);
			return;
		}
		if (current.Proxy === '1') {
			if (current.Implementation.toLowerCase() === implementation.toLowerCase()) {
				log(`already marked as a proxy of ${implementation}: ${proxyName} (${proxyAddress}), skipping.`);
			} else {
				// Etherscan reads the implementation from the proxy's slot: the record is the stale one
				log(
					`already marked as a proxy of ${current.Implementation}: ${proxyName} (${proxyAddress}), while the record ${aliasName} says ${implementation} (likely upgraded outside rocketh), skipping.`,
				);
			}
			return;
		}

		logInfo(`marking ${proxyName} (${proxyAddress}) as a proxy of ${implementation} ...`);
		const data = new URLSearchParams();
		if (etherscanApiKey) {
			data.append('apikey', etherscanApiKey);
		}
		data.append('module', 'contract');
		data.append('action', 'verifyproxycontract');
		data.append('address', proxyAddress);
		data.append('expectedimplementation', implementation);
		const {text, json} = await request(
			`${endpoint}?chainid=${env.chainId}`,
			{method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: data},
			{retryWhenNotIndexed: true, name: `${proxyName} (${proxyAddress})`},
		);
		if (json?.status !== '1' || typeof json.result !== 'string') {
			logError(`failed to mark ${proxyName} as a proxy:`, json ? `"${json.message}" : "${json.result}"` : text);
			return;
		}
		const guid = json.result;

		for (let poll = 0; poll < maxProxyStatusPolls; poll++) {
			await sleep(statusPollInterval);
			const {json: status} = await request(
				`${endpoint}?chainid=${env.chainId}&apikey=${etherscanApiKey}&guid=${guid}&module=contract&action=checkproxyverification`,
			);
			if (resultSays(status, /pending/i)) {
				continue;
			}
			if (status?.status === '1') {
				logSuccess(` => ${proxyName} is now marked as a proxy of ${implementation}`);
			} else {
				logError(`Etherscan did not mark ${proxyName} as a proxy: ${status?.message}, ${status?.result}`);
			}
			return;
		}
		logError(
			`Etherscan had not marked ${proxyName} as a proxy after ${(maxProxyStatusPolls * statusPollInterval) / 1000}s, check it on the explorer`,
		);
	}

	const names = env.deploymentNames ? env.deploymentNames : Object.keys(all);
	const verified = new Set<string>();
	for (const name of names) {
		if ((await submit(name)) === 'verified') {
			verified.add(name);
		}
	}

	if (config.proxyMarking === false) {
		return;
	}

	// `@rocketh/proxy` records `<name>_Proxy` and, at the same address, `<name>` with the
	// implementation it points to
	for (const proxyName of names) {
		if (!proxyName.endsWith('_Proxy') || !verified.has(proxyName)) {
			continue;
		}
		const proxy = all[proxyName];
		const aliasName = proxyName.slice(0, -'_Proxy'.length);
		const alias = all[aliasName];
		if (!alias || alias.address.toLowerCase() !== proxy.address.toLowerCase()) {
			continue;
		}
		if (!alias.implementation) {
			logInfo(
				`not marking ${proxyName} as a proxy: the record ${aliasName} does not say which implementation it points to (it was written by an older @rocketh/proxy; the next deployViaProxy run for it adds it)`,
			);
			continue;
		}
		await markAsProxy(proxyName, aliasName, proxy.address, alias.implementation);
	}
}
