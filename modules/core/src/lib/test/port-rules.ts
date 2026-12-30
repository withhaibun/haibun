/**
 * The rule of a port's operations (CR9): functions that share a port belong to one class that receives it in its constructor. A port is a
 * type a `ports.ts` declares that holds an operation, a method or a function member, or the world, the store or a type the repository names.
 * A parameter takes a port also where it states the port in a union, an intersection or a utility type. A file doesn't export three
 * functions that each take the same port.
 */
import { posix } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import type { TFound } from "./baseline.js";
import { lineOf, type TSources } from "./repository-files.js";

/** The source of the module a file imports by `specifier`, where the specifier names a source of the repository. */
export type TModuleOf = (importer: string, specifier: string) => ts.SourceFile | undefined;

/** The world and the store, which are ports wherever their types are declared. */
const ALWAYS_PORTS = ["TWorld", "IQuadStore"];
const PORTS_FILE = "ports.ts";
/** How many exported functions of a file take a port before the file is refused. */
const REFUSED_FROM = 3;
const FEATURE_FILE = /\.feature\.ts$/;

/** The finding of an exported function that takes a port other exported functions of its file take. */
export const takesPortAgain = (port: string): string => `takes ${port}, as ${REFUSED_FROM - 1} or more other exported functions of the file do`;

type TExported = { name: string; declared: ts.SignatureDeclaration };
type TTypeDeclaration = { node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration; source: ts.SourceFile };

/** The declaration of the type `name` names in `source`, followed through the file's imports and re-exports. */
function declarationOf(name: string, source: ts.SourceFile, moduleOf: TModuleOf, seen = new Set<string>()): TTypeDeclaration | undefined {
	const key = `${source.fileName}#${name}`;
	if (seen.has(key)) return undefined;
	seen.add(key);
	const from = (specifier: ts.Expression, imported: string): TTypeDeclaration | undefined => {
		const module = ts.isStringLiteral(specifier) ? moduleOf(source.fileName, specifier.text) : undefined;
		return module === undefined ? undefined : declarationOf(imported, module, moduleOf, seen);
	};
	for (const statement of source.statements) {
		if ((ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) && statement.name.text === name) return { node: statement, source };
		if (ts.isImportDeclaration(statement)) {
			const bindings = statement.importClause?.namedBindings;
			const element = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.find((each) => each.name.text === name) : undefined;
			if (element !== undefined) return from(statement.moduleSpecifier, (element.propertyName ?? element.name).text);
		}
		if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined) {
			const { exportClause, moduleSpecifier } = statement;
			if (exportClause === undefined) {
				const found = from(moduleSpecifier, name);
				if (found !== undefined) return found;
			} else if (ts.isNamedExports(exportClause)) {
				const element = exportClause.elements.find((each) => each.name.text === name);
				if (element !== undefined) return from(moduleSpecifier, (element.propertyName ?? element.name).text);
			}
		}
	}
	return undefined;
}

/** Whether a type is callable: a function type, or a type that resolves to one or to an object with a call signature. */
function isCallable(type: ts.TypeNode, source: ts.SourceFile, moduleOf: TModuleOf, seen: Set<ts.Node>): boolean {
	if (ts.isParenthesizedTypeNode(type)) return isCallable(type.type, source, moduleOf, seen);
	if (ts.isFunctionTypeNode(type)) return true;
	if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) return type.types.some((each) => isCallable(each, source, moduleOf, seen));
	if (ts.isTypeLiteralNode(type)) return type.members.some(ts.isCallSignatureDeclaration);
	if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return false;
	const found = declarationOf(type.typeName.text, source, moduleOf);
	if (found === undefined || seen.has(found.node)) return false;
	seen.add(found.node);
	return ts.isTypeAliasDeclaration(found.node) ? isCallable(found.node.type, found.source, moduleOf, seen) : found.node.members.some(ts.isCallSignatureDeclaration);
}

type TMember = { member: ts.TypeElement; source: ts.SourceFile };

/** The members of the type `name` names: those it declares, and those of each type it is composed of or extends. */
function namedMembers(name: ts.Node, source: ts.SourceFile, moduleOf: TModuleOf, seen: Set<ts.Node>): TMember[] {
	const found = ts.isIdentifier(name) ? declarationOf(name.text, source, moduleOf) : undefined;
	if (found === undefined || seen.has(found.node)) return [];
	seen.add(found.node);
	if (ts.isTypeAliasDeclaration(found.node)) return membersOf(found.node.type, found.source, moduleOf, seen);
	const inherited = (found.node.heritageClauses ?? []).flatMap((clause) =>
		clause.types.flatMap((each) => namedMembers(ts.isTypeReferenceNode(each) ? each.typeName : each.expression, found.source, moduleOf, seen)),
	);
	return [...found.node.members.map((member) => ({ member, source: found.source })), ...inherited];
}

/** The keys a `Pick` or an `Omit` states. */
const statedKeys = (keys: ts.TypeNode): string[] =>
	(ts.isUnionTypeNode(keys) ? [...keys.types] : [keys]).flatMap((key) => (ts.isLiteralTypeNode(key) && ts.isStringLiteral(key.literal) ? [key.literal.text] : []));

/** The type a utility type wraps, and which of its members the utility keeps, or undefined for any other type. */
function wrappedBy({ typeName, typeArguments }: ts.TypeReferenceNode): { type: ts.TypeNode; keeps: (member: string) => boolean } | undefined {
	const [type, keys] = typeArguments ?? [];
	const utility = typeName.getText();
	if (type === undefined) return undefined;
	if (utility === "Readonly" || utility === "Required" || utility === "Partial") return { type, keeps: () => true };
	if (keys === undefined || (utility !== "Pick" && utility !== "Omit")) return undefined;
	const stated = statedKeys(keys);
	return { type, keeps: (member) => stated.includes(member) === (utility === "Pick") };
}

/** The members of an object type, through its composition and the utility types that keep or drop members. */
function membersOf(type: ts.TypeNode, source: ts.SourceFile, moduleOf: TModuleOf, seen: Set<ts.Node>): TMember[] {
	if (ts.isParenthesizedTypeNode(type)) return membersOf(type.type, source, moduleOf, seen);
	if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) return type.types.flatMap((each) => membersOf(each, source, moduleOf, seen));
	if (ts.isTypeLiteralNode(type)) return type.members.map((member) => ({ member, source }));
	if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return [];
	const wrapped = wrappedBy(type);
	if (wrapped !== undefined) return membersOf(wrapped.type, source, moduleOf, seen).filter(({ member }) => wrapped.keeps(ts.getNameOfDeclaration(member)?.getText() ?? ""));
	return namedMembers(type.typeName, source, moduleOf, seen);
}

/** Whether a member of an object type is an operation: a method, a call signature, or a property that holds a function. */
const isOperation = ({ member, source }: TMember, moduleOf: TModuleOf): boolean =>
	ts.isMethodSignatureDeclaration(member) ||
	ts.isCallSignatureDeclaration(member) ||
	(ts.isPropertySignatureDeclaration(member) && member.type !== undefined && isCallable(member.type, source, moduleOf, new Set()));

/** Whether a declared type holds an operation: it is a function type, or one of its members is an operation. */
function holdsOperation({ node, source }: TTypeDeclaration, moduleOf: TModuleOf): boolean {
	if (ts.isTypeAliasDeclaration(node) && isCallable(node.type, source, moduleOf, new Set())) return true;
	return namedMembers(node.name, source, moduleOf, new Set()).some((member) => isOperation(member, moduleOf));
}

/** The ports a parameter's type names, each by its name and the file that declares it. A utility type names the port it wraps, where the
 *  members it keeps hold an operation. A type of `named` is a port with any of its members, wherever it is declared. */
function portsOf(type: ts.TypeNode, source: ts.SourceFile, moduleOf: TModuleOf, named: ReadonlySet<string>): { name: string; key: string }[] {
	if (ts.isParenthesizedTypeNode(type)) return portsOf(type.type, source, moduleOf, named);
	if (ts.isUnionTypeNode(type) || ts.isIntersectionTypeNode(type)) return type.types.flatMap((each) => portsOf(each, source, moduleOf, named));
	if (!ts.isTypeReferenceNode(type) || !ts.isIdentifier(type.typeName)) return [];
	const wrapped = wrappedBy(type);
	if (wrapped !== undefined) {
		const operates = membersOf(type, source, moduleOf, new Set()).some((member) => isOperation(member, moduleOf));
		return portsOf(wrapped.type, source, moduleOf, named).filter(({ name }) => operates || named.has(name));
	}
	const name = type.typeName.text;
	if (named.has(name)) return [{ name, key: name }];
	const found = declarationOf(name, source, moduleOf);
	if (found === undefined || posix.basename(found.source.fileName) !== PORTS_FILE || !holdsOperation(found, moduleOf)) return [];
	return [{ name: found.node.name.text, key: `${found.source.fileName}#${found.node.name.text}` }];
}

/** The functions a source file exports, each by its name: its declared functions, and its constants whose value is a function. */
function exportedFunctions(source: ts.SourceFile): TExported[] {
	return source.statements.flatMap((statement): TExported[] => {
		if (!ts.canHaveModifiers(statement) || !ts.getModifiers(statement)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)) return [];
		if (ts.isFunctionDeclaration(statement)) return statement.body === undefined ? [] : [{ name: statement.name?.text ?? "default", declared: statement }];
		if (!ts.isVariableStatement(statement)) return [];
		return statement.declarationList.declarations.flatMap(({ name, initializer }) =>
			initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) ? [{ name: name.getText(source), declared: initializer }] : [],
		);
	});
}

/** Each exported function that takes a port which three or more exported functions of its file take, by its file and line. `repositoryPorts` names
 *  the types of the repository that are ports though no `ports.ts` declares them. */
export function repeatedPortFindings(sources: TSources, moduleOf: TModuleOf, repositoryPorts: readonly string[]): TFound[] {
	const named = new Set([...ALWAYS_PORTS, ...repositoryPorts]);
	return [...sources].flatMap(([file, source]) => {
		if (FEATURE_FILE.test(file)) return [];
		const taking = new Map<string, { port: string; functions: { name: string; line: number }[] }>();
		for (const { name, declared } of exportedFunctions(source)) {
			const taken = declared.parameters.flatMap(({ type }) => (type === undefined ? [] : portsOf(type, source, moduleOf, named)));
			const ports = new Map(taken.map((port) => [port.key, port.name]));
			for (const [key, port] of ports) {
				const held = taking.get(key) ?? { port, functions: [] };
				held.functions.push({ name, line: lineOf(declared) });
				taking.set(key, held);
			}
		}
		return [...taking.values()]
			.filter(({ functions }) => functions.length >= REFUSED_FROM)
			.flatMap(({ port, functions }) => functions.map(({ name, line }) => ({ file, finding: takesPortAgain(port), line, name })));
	});
}
