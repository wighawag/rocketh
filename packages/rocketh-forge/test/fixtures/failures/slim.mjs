// What `forge build` wrote, less what nothing here reads: the AST of a contract is most of its artifact.
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const AST_FIELDS = [
	'nodeType',
	'id',
	'name',
	'src',
	'kind',
	'visibility',
	'contractKind',
	'functionSelector',
	'linearizedBaseContracts',
];
const pick = (value, names) =>
	Object.fromEntries(names.filter((name) => name in value).map((name) => [name, value[name]]));
const ast = (node) => ({...pick(node, AST_FIELDS), ...(node.nodes && {nodes: node.nodes.map(ast)})});

for (const profile of readdirSync('out')) {
	const folder = join('out', profile);
	for (const name of readdirSync(folder, {recursive: true})) {
		if (name.startsWith('build-info') || !name.endsWith('.json')) {
			continue;
		}
		const file = join(folder, name);
		const artifact = JSON.parse(readFileSync(file, 'utf8'));
		const slim = {
			...pick(artifact, ['abi', 'bytecode', 'deployedBytecode', 'methodIdentifiers']),
			// absent for a source with no contract in it
			...(artifact.metadata && {metadata: pick(artifact.metadata, ['settings', 'sources'])}),
			...(artifact.ast && {ast: ast(artifact.ast)}),
		};
		writeFileSync(file, `${JSON.stringify(slim)}\n`);
	}
}
