/**
 * The surface of a package a repository closes: the files that import the package, the values they import of it, and the members
 * and options they don't name. A package that does I/O beside the path a repository guards, such as a library with its own HTTP
 * client, is used only through the values its surface lists, so code that reaches the package's own I/O isn't written.
 *
 * A type import is read as allowed from any file, since a type isn't a value at run time. A member a surface refuses is refused on
 * any value in an importing file, since a parser reads a call's name without the type of its receiver.
 */
import ts from "typescript";
import type { TFound } from "./baseline.js";
import { lineOf, type TSources } from "./repository-files.js";

/** A package's closed surface. `importers` are the files that import a value of it. `values` are the named values they import,
 *  apart from a type. `members` are the methods or properties an importing file doesn't name, and `options` the object keys it
 *  doesn't write, each with why. */
export type TPackageSurface = {
	readonly importers: RegExp;
	readonly values: readonly string[];
	readonly members: Readonly<Record<string, string>>;
	readonly options: Readonly<Record<string, string>>;
};
/** Each closed package by its name, or by its scope where the name ends with `/`, which every package of the scope matches. */
export type TPackageSurfaces = Readonly<Record<string, TPackageSurface>>;

export const IMPORTS_OUTSIDE_IMPORTERS = "imports a closed package outside the files its surface names";
export const IMPORTS_OUTSIDE_VALUES = "imports a value outside the closed package's surface";
export const IMPORTS_THE_NAMESPACE = "imports a closed package's namespace, which holds every value of it";
export const NAMES_A_REFUSED_MEMBER = "names a member the closed package's surface refuses";
export const WRITES_A_REFUSED_OPTION = "writes an option the closed package's surface refuses";
export const LOADS_AT_RUN_TIME = "loads a closed package at run time, which its surface doesn't hold to its values";
export const RE_EXPORTS = "re-exports a closed package, which hands its values to files its surface doesn't name";

/** The surface a specifier's package is held to, or undefined where the package isn't closed. */
function surfaceOf(surfaces: TPackageSurfaces, specifier: string): { name: string; surface: TPackageSurface } | undefined {
	const name = Object.keys(surfaces).find((key) => (key.endsWith("/") ? specifier.startsWith(key) : specifier === key || specifier.startsWith(`${key}/`)));
	const surface = name === undefined ? undefined : surfaces[name];
	return name === undefined || surface === undefined ? undefined : { name, surface };
}

/** The value imports of a closed package an import declaration states, with its line: each named value, or the namespace. */
function valueImports(node: ts.ImportDeclaration): { imported: string; line: number }[] {
	const clause = node.importClause;
	if (clause === undefined || clause.isTypeOnly) return [];
	const line = lineOf(node);
	const bindings = clause.namedBindings;
	const named = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.filter((element) => !element.isTypeOnly) : [];
	return [
		...(clause.name === undefined ? [] : [{ imported: NAMESPACE, line }]),
		...(bindings !== undefined && ts.isNamespaceImport(bindings) ? [{ imported: NAMESPACE, line }] : []),
		...named.map((element) => ({ imported: (element.propertyName ?? element.name).text, line })),
	];
}
/** The name of an import of a whole package, a default or a namespace import, which a named import can't write. */
const NAMESPACE = "*";

/** The name a property access, an element access or an object key writes, where it writes one as text. */
function nameOf(node: ts.PropertyName | ts.Expression): string | undefined {
	return ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isPrivateIdentifier(node) ? node.text : undefined;
}

/** The specifier a dynamic `import()` or a `require` call loads, where it states one as text. */
function runTimeSpecifier(node: ts.Node): string | undefined {
	if (!ts.isCallExpression(node)) return undefined;
	const loads = node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === REQUIRE);
	const [argument] = node.arguments;
	return loads && argument !== undefined && ts.isStringLiteralLike(argument) ? argument.text : undefined;
}
const REQUIRE = "require";

/** Each import, member and option of `sources` that a closed package's surface refuses. */
export function packageSurfaceFindings(sources: TSources, surfaces: TPackageSurfaces): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		const found: TFound[] = [];
		const importing = new Set<TPackageSurface>();
		for (const statement of source.statements) {
			if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
			const closed = surfaceOf(surfaces, statement.moduleSpecifier.text);
			if (closed === undefined) continue;
			const imports = valueImports(statement);
			if (imports.length === 0) continue;
			const { name, surface } = closed;
			if (!surface.importers.test(file)) {
				found.push({ file, finding: `${IMPORTS_OUTSIDE_IMPORTERS}: ${name}`, line: lineOf(statement) });
				continue;
			}
			importing.add(surface);
			for (const { imported, line } of imports) {
				if (imported === NAMESPACE) found.push({ file, finding: `${IMPORTS_THE_NAMESPACE}: ${name}`, line });
				else if (!surface.values.includes(imported)) found.push({ file, finding: `${IMPORTS_OUTSIDE_VALUES}: ${imported} of ${name}`, line });
			}
		}
		// A file that imports a value of a closed package is held to the members and options its surface refuses. Every file an
		// importer path names is held to them too, so a value the package returns, such as a context a callback receives, isn't
		// read through a refused member by a file that imports only its type.
		for (const surface of Object.values(surfaces)) if (surface.importers.test(file)) importing.add(surface);
		const members = new Map([...importing].flatMap((surface) => Object.entries(surface.members)));
		const options = new Map([...importing].flatMap((surface) => Object.entries(surface.options)));
		const visit = (node: ts.Node): void => {
			const loaded = runTimeSpecifier(node);
			if (loaded !== undefined && surfaceOf(surfaces, loaded) !== undefined) found.push({ file, finding: `${LOADS_AT_RUN_TIME}: ${loaded}`, line: lineOf(node) });
			if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
				const exported = node.moduleSpecifier.text;
				if (surfaceOf(surfaces, exported) !== undefined) found.push({ file, finding: `${RE_EXPORTS}: ${exported}`, line: lineOf(node) });
			}
			const member = ts.isPropertyAccessExpression(node) ? nameOf(node.name) : ts.isElementAccessExpression(node) ? nameOf(node.argumentExpression) : undefined;
			const memberWhy = member === undefined ? undefined : members.get(member);
			if (memberWhy !== undefined) found.push({ file, finding: `${NAMES_A_REFUSED_MEMBER}: ${member}, ${memberWhy}`, line: lineOf(node) });
			const key = ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) ? nameOf(node.name) : undefined;
			const optionWhy = key === undefined ? undefined : options.get(key);
			if (optionWhy !== undefined) found.push({ file, finding: `${WRITES_A_REFUSED_OPTION}: ${key}, ${optionWhy}`, line: lineOf(node) });
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	});
}

const GLOBAL_FETCH_HOSTS = new Set(["globalThis", "window", "self"]);

/** Returns findings for bare `fetch(` calls in `src/` outside the configured `adapters`. */
export function bareFetchFindings(sources: TSources, adapters: readonly string[]): TFound[] {
	const allowed = new Set(adapters);
	return [...sources.entries()].flatMap(([file, source]) => {
		if (!file.startsWith("src/") || allowed.has(file)) return [];
		const found: TFound[] = [];
		const visit = (node: ts.Node): void => {
			if (ts.isCallExpression(node)) {
				const target = node.expression;
				const bare =
					(ts.isIdentifier(target) && target.text === "fetch") ||
					(ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression) && GLOBAL_FETCH_HOSTS.has(target.expression.text) && target.name.text === "fetch");
				if (bare) found.push({ file, finding: `calls bare fetch outside the configured adapters`, line: lineOf(node) });
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	});
}
