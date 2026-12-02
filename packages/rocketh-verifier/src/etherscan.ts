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

	async function submit(name: string) {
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
			return;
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

		async function checkStatus(): Promise<string | undefined> {
			const {json: statusJson} = await request(
				`${endpoint}?chainid=${env.chainId}&apikey=${etherscanApiKey}&guid=${guid}&module=contract&action=checkverifystatus`,
			);
			const json = statusJson ?? {};

			// blockscout seems to return status == 1 in case of failure
			// so we check string first
			if (json.result === 'Pending in queue') {
				return undefined;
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

		if (result === 'failure') {
			writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
			logInfo('Etherscan failed to verify the source provided');
		} else {
			writeRequestIfRequested(env?.logErrorOnFailure || false, networkName, name, formDataAsString, postData);
		}
	}

	for (const name of env.deploymentNames ? env.deploymentNames : Object.keys(all)) {
		await submit(name);
	}
}
