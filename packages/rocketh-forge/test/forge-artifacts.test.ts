import {describe, it, expect, afterEach} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
	generateForgeArtifacts,
	readForgeArtifacts,
	readFoundryConfig,
	isDeployableSource,
	missingSourceContent,
} from '../src/index.js';

/**
 * `rocketh-forge artifacts` reads forge's `out/` and writes the typed artifacts module
 * hardhat-deploy writes for Hardhat (`artifacts.Counter`, `as const`), through the same writer
 * (`@rocketh/node/typed-artifacts`).
 *
 * The `out/` trees under `fixtures/` were written by forge 1.7.1 (solc 0.8.28) and trimmed by hand
 * to the fields rocketh reads, so these tests need no forge:
 *
 * - `basic`: two contracts named `Counter` in different files, a contract linking an external
 *   library (`Increment`), an interface, a contract inheriting from a library folder (`lib/`), a
 *   test contract and a script contract.
 * - `custom-layout`: a `foundry.toml` whose `src` and `out` are not forge's defaults.
 */
const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

function listFiles(folder: string): string[] {
	const result: string[] = [];
	const walk = (dir: string) => {
		for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
			} else {
				result.push(path.relative(folder, full));
			}
		}
	};
	walk(folder);
	return result.sort();
}

describe('@rocketh/forge - typed artifacts from forge', () => {
	let tmp: string | undefined;
	afterEach(() => {
		if (tmp) {
			fs.rmSync(tmp, {recursive: true, force: true});
			tmp = undefined;
		}
	});

	const tmpFolder = () => (tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rocketh-forge-artifacts-')));

	it('generates exactly the committed module, which `pnpm typecheck` checks (test/types/)', () => {
		/**
		 * `fixtures/basic/generated/` is what this test pins: the output the type test in
		 * `test/types/typed-artifacts.ts` imports. Regenerating it is a deliberate change to what forge
		 * users get.
		 */
		const output = tmpFolder();
		generateForgeArtifacts({
			root: path.join(fixtures, 'basic'),
			destinations: [{folder: output, mode: 'typescript'}],
		});
		const expectedFolder = path.join(fixtures, 'basic', 'generated');
		const expected = listFiles(expectedFolder);
		expect(listFiles(output)).toEqual(expected);
		for (const file of expected) {
			expect(fs.readFileSync(path.join(output, file), 'utf8'), file).toBe(
				fs.readFileSync(path.join(expectedFolder, file), 'utf8'),
			);
		}
	});

	it('keeps what the project deploys: src, without tests, scripts and libraries', () => {
		const output = tmpFolder();
		const {contracts} = generateForgeArtifacts({
			root: path.join(fixtures, 'basic'),
			destinations: [{folder: output}],
		});
		expect(contracts.map((c) => `${c.sourceName}:${c.contractName}`)).toEqual([
			'src/Counter.sol:Counter',
			'src/Counter.sol:Increment',
			'src/Greeter.sol:Greeter',
			'src/ICounter.sol:ICounter',
			'src/Other.sol:Counter',
		]);
	});

	it('names two contracts of the same name unambiguously, and the others by their name', async () => {
		const output = tmpFolder();
		generateForgeArtifacts({root: path.join(fixtures, 'basic'), destinations: [{folder: output}]});
		// the default mode is hardhat-deploy's: `.js` modules with `.d.ts` declarations
		const index = fs.readFileSync(path.join(output, 'artifacts', 'index.js'), 'utf8');
		expect(index).toContain('Artifact_Counter as src_Counter_sol_Counter');
		expect(index).toContain('Artifact_Counter as src_Other_sol_Counter');
		expect(index).toContain('Artifact_Greeter as Greeter');
		expect(index).toContain('Artifact_Increment as Increment');
		// an interface has no bytecode: an ABI module, no artifact
		expect(index).not.toContain('ICounter');
		expect(fs.readFileSync(path.join(output, 'abis', 'index.js'), 'utf8')).toContain('Abi_ICounter as ICounter');

		const artifacts = await import(path.join(output, 'artifacts', 'index.js'));
		expect(Object.keys(artifacts).sort()).toEqual([
			'Greeter',
			'Increment',
			'src_Counter_sol_Counter',
			'src_Other_sol_Counter',
		]);
	});

	it('keeps the solc metadata, the source path and the library link references', () => {
		const [counter] = readForgeArtifacts(readFoundryConfig(path.join(fixtures, 'basic'))).filter(
			(c) => c.sourceName === 'src/Counter.sol' && c.contractName === 'Counter',
		);
		const {artifact} = counter;
		expect(artifact.sourceName).toBe('src/Counter.sol');
		expect(artifact.contractName).toBe('Counter');
		expect(JSON.parse(artifact.metadata).settings.compilationTarget).toEqual({'src/Counter.sol': 'Counter'});
		expect(artifact.bytecode.startsWith('0x60')).toBe(true);
		expect(artifact.deployedBytecode.startsWith('0x60')).toBe(true);
		// in the shape `@rocketh/deploy` links with (`libraries: {Increment: address}`)
		expect(Object.keys(artifact.linkReferences)).toEqual(['src/Counter.sol']);
		expect(Object.keys((artifact.linkReferences as Record<string, object>)['src/Counter.sol'])).toEqual(['Increment']);
		expect(artifact.bytecode).toContain('__$');
		// the NatSpec solc put in the metadata
		expect((artifact.devdoc as {title?: string}).title).toBe('A counter');
		expect((artifact.userdoc as {methods: Record<string, unknown>}).methods['inc(uint256)']).toEqual({
			notice: 'increase the counter',
		});
	});

	it('warns, naming use_literal_content, when the metadata carries no source content, without which verification fails', () => {
		/**
		 * forge's default metadata lists each source by hash and URL only. rocketh records that
		 * metadata with every deployment, and \`rocketh-verify\` builds the explorer's input from the
		 * sources' content, so a deployment made from such a build cannot be verified from its record.
		 * \`use_literal_content = true\` in foundry.toml makes forge put the content in.
		 */
		const output = tmpFolder();
		const {warnings} = generateForgeArtifacts({
			root: path.join(fixtures, 'basic'),
			destinations: [{folder: output, mode: 'typescript'}],
		});
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain('use_literal_content = true');
		expect(warnings[0]).toMatch(
			/^the solc metadata of 4 contracts \(Counter, Greeter, ICounter, Increment\) has no source content/,
		);
		expect(warnings[0]).toContain('rocketh-verify');

		expect(missingSourceContent(JSON.stringify({sources: {'src/A.sol': {keccak256: '0x00', urls: []}}}))).toBe(true);
		expect(missingSourceContent(JSON.stringify({sources: {'src/A.sol': {keccak256: '0x00', content: 'x'}}}))).toBe(
			false,
		);
	});

	it("honours foundry.toml's src and out (its default profile)", () => {
		const output = tmpFolder();
		const {contracts, config} = generateForgeArtifacts({
			root: path.join(fixtures, 'custom-layout'),
			destinations: [{folder: output, mode: 'typescript'}],
		});
		expect(config.src).toBe('contracts');
		expect(config.out).toBe('build');
		expect(config.libs).toEqual(['dependencies']);
		expect(contracts.map((c) => c.contractName)).toEqual(['Token']);
		expect(fs.readFileSync(path.join(output, 'artifacts', 'index.ts'), 'utf8')).toBe(
			"export {Artifact_Token as Token} from './Token.js';\n",
		);
	});

	it('includes the folders or files given instead of src, for a contract deployed from a library', () => {
		const output = tmpFolder();
		const {contracts} = generateForgeArtifacts({
			root: path.join(fixtures, 'basic'),
			sources: ['src/Greeter.sol', 'lib/fakestd'],
			destinations: [{folder: output}],
		});
		expect(contracts.map((c) => `${c.sourceName}:${c.contractName}`)).toEqual([
			'lib/fakestd/src/Base.sol:Base',
			'src/Greeter.sol:Greeter',
		]);
	});

	it('rewrites only what changed', () => {
		const output = tmpFolder();
		const options = {root: path.join(fixtures, 'basic'), destinations: [{folder: output}]};
		generateForgeArtifacts(options);
		const file = path.join(output, 'artifacts', 'Greeter.js');
		const old = new Date(Date.now() - 60_000);
		fs.utimesSync(file, old, old);
		const before = fs.statSync(file).mtimeMs;
		generateForgeArtifacts(options);
		expect(fs.statSync(file).mtimeMs).toBe(before);
	});

	it('says to run forge build when there is no out/', () => {
		const root = tmpFolder();
		expect(() => generateForgeArtifacts({root})).toThrow(/run `forge build` first/);
	});

	it('decides from the source path what is deployable', () => {
		const config = {src: 'src', test: 'test', script: 'script', libs: ['lib']};
		expect(isDeployableSource('src/Counter.sol', config)).toBe(true);
		expect(isDeployableSource('src/sub/Counter.sol', config)).toBe(true);
		expect(isDeployableSource('src/Counter.t.sol', config)).toBe(false);
		expect(isDeployableSource('src/Deploy.s.sol', config)).toBe(false);
		expect(isDeployableSource('test/Counter.t.sol', config)).toBe(false);
		expect(isDeployableSource('lib/forge-std/src/Test.sol', config)).toBe(false);
		expect(isDeployableSource('srcs/Counter.sol', config)).toBe(false);
		// a project whose sources are its root still leaves tests, scripts and libraries out
		const atRoot = {...config, src: '.'};
		expect(isDeployableSource('Counter.sol', atRoot)).toBe(true);
		expect(isDeployableSource('lib/forge-std/src/Test.sol', atRoot)).toBe(false);
		expect(isDeployableSource('test/Helper.sol', atRoot)).toBe(false);
	});
});
