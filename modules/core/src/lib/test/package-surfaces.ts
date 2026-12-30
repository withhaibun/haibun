/**
 * The surface of a package a repository closes: the files that import the package, the values they import of it, and the members
 * and options they don't name. A package that does I/O beside the path a repository guards, such as a library with its own HTTP
 * client, is used only through the values its surface lists, so code that reaches the package's own I/O isn't written.
 *
 * A type import is read as allowed from any file, since a type isn't a value at run time. A member a surface refuses is refused on
 * any value in an importing file, since a parser reads a call's name without the type of its receiver.
 */
import * as ts from "../adapters/typescript-source.js";
import { egress } from "../adapters/egress-gate.js";
import { endpointFetch, statedFetch } from "../transport/adapters/endpoint-fetch.js";
import type { TFindings, TFound } from "./baseline.js";
import { lineOf, nodesOf, type TSources } from "./repository-files.js";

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
	if (clause === undefined || ts.isTypeOnlyClause(clause)) return [];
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
		for (const node of nodesOf(source)) {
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
		}
		return found;
	});
}

/** Each name that the files it lists alone use, with why, such as a store's operation that one module checks a call before. */
export type TOwnedNames = Readonly<Record<string, { readonly files: readonly string[]; readonly why: string }>>;
export const USES_AN_OWNED_NAME = "uses a name that other files own";

/** The functions of WebCrypto and of Node's crypto that make or read a private key. */
const PRIVATE_KEY_MAKERS = ["generateKey", "generateKeyPair", "generateKeyPairSync", "createPrivateKey", "createECDH", "createDiffieHellman"];
/** The names by which a process makes a private key, which `files` alone use, for the reason `why`. */
export const privateKeysMadeIn = (files: readonly string[], why: string): TOwnedNames => Object.fromEntries(PRIVATE_KEY_MAKERS.map((name) => [name, { files, why }]));

/** The name that `node` takes of a value: a member it reads, by a dot, a string or a destructuring, or a value it imports, under whatever name. */
function nameTaken(node: ts.Node): string | undefined {
	if (ts.isPropertyAccessExpression(node)) return nameOf(node.name);
	if (ts.isElementAccessExpression(node)) return nameOf(node.argumentExpression);
	if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
		const name = node.propertyName ?? node.name;
		return name === undefined || ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name) ? undefined : nameOf(name);
	}
	return ts.isImportSpecifier(node) && !node.isTypeOnly && !(ts.isImportClause(node.parent.parent) && ts.isTypeOnlyClause(node.parent.parent))
		? (node.propertyName ?? node.name).text
		: undefined;
}

/** Each use in `sources` of a name that `owned` gives to other files. A parser reads a name without the type of its receiver, so an owned name is one that nothing else has. */
export function ownedNameFindings(sources: TSources, owned: TOwnedNames): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		nodesOf(source).flatMap((node): TFound[] => {
			const name = nameTaken(node);
			const owner = name === undefined || !Object.hasOwn(owned, name) ? undefined : owned[name];
			return owner === undefined || owner.files.includes(file) ? [] : [{ file, finding: `${USES_AN_OWNED_NAME}: ${name}, ${owner.why}`, line: lineOf(node) }];
		}),
	);
}

/** The functions through which a connection leaves the process: the gate refuses one opened outside them. */
export const EXIT_FUNCTIONS: ReadonlySet<string> = new Set([egress.name, endpointFetch.name, statedFetch.name]);
/** Each file that imports an exit function, with the statement of what bounds what it sends. */
export type TExits = Readonly<Record<string, string>>;
export const EXIT_UNSTATED = "opens connections through an exit, and exits doesn't state what bounds what it sends";
export const EXIT_UNUSED = "opens no connection through an exit, and exits states a bound for it";

/** Each file of `sources` that imports an exit function and that `exits` doesn't state, and each file `exits` states that is a source and
 *  imports none. The gate decides which address a connection reaches, and not which records it carries, so a new exit states that bound. */
export function exitFindings(sources: TSources, exits: TExits): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		const imports = source.statements.filter(ts.isImportDeclaration).flatMap((statement) => valueImports(statement).filter(({ imported }) => EXIT_FUNCTIONS.has(imported)));
		const [first] = imports;
		if (first === undefined) return exits[file] === undefined ? [] : [{ file, finding: EXIT_UNUSED }];
		return exits[file] === undefined ? [{ file, finding: EXIT_UNSTATED, line: first.line }] : [];
	});
}

/** The names the global object is read by, in a page, a worker and Node, and the document, which holds the page's address too. */
const GLOBAL_HOSTS = new Set(["globalThis", "window", "self", "document"]);

/** The primitives by which a process reaches outside itself: the global fetch, the address and the history of the page it runs in, and the Node modules of
 *  sockets, HTTP, child processes and threads. Each is used only in an adapter that states its limits, such as a time limit and a body limit for a
 *  request, or one write of the address for each change of what a page shows. */
export const IO_PRIMITIVE = {
	fetch: "fetch",
	address: "the page's address",
	net: "node:net",
	http: "node:http",
	https: "node:https",
	childProcess: "node:child_process",
	workerThreads: "node:worker_threads",
} as const;
/** The globals that are an I/O primitive. */
const IO_GLOBALS = new Map<string, string>([
	["fetch", IO_PRIMITIVE.fetch],
	["location", IO_PRIMITIVE.address],
	["history", IO_PRIMITIVE.address],
]);
/** The events by which a page is told that its address changed. */
const ADDRESS_EVENTS = new Set(["popstate", "hashchange"]);
const IO_MODULES = new Set<string>([IO_PRIMITIVE.net, IO_PRIMITIVE.http, IO_PRIMITIVE.https, IO_PRIMITIVE.childProcess, IO_PRIMITIVE.workerThreads]);

/** The finding of a use of an I/O primitive, which an adapter holds. */
export const USES_IO_PRIMITIVE = "uses";

/** Returns the I/O primitive a module specifier names, with or without the `node:` scheme, or undefined for another module. */
const ioModuleOf = (specifier: string): string | undefined => {
	const named = specifier.startsWith("node:") ? specifier : `node:${specifier}`;
	return IO_MODULES.has(named) ? named : undefined;
};

/** Whether an identifier reads the global of its name: it isn't a member's name, a key, a declared name or an import's name. */
const isGlobalReference = (node: ts.Identifier): boolean => {
	const { parent } = node;
	if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
	if ((ts.isPropertyAssignment(parent) || ts.isPropertySignatureDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node)
		return false;
	if ((ts.isVariableDeclaration(parent) || ts.isParameterDeclaration(parent) || ts.isFunctionDeclaration(parent) || ts.isBindingElement(parent)) && parent.name === node)
		return false;
	if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isExportSpecifier(parent) || ts.isTypeQueryNode(parent) || ts.isQualifiedName(parent)) return false;
	return !isDeclaredAround(node);
};

/** Whether a binding declares `name`, by itself or within its pattern. */
const declares = (binding: ts.BindingName, name: string): boolean =>
	ts.isIdentifier(binding) ? binding.text === name : binding.elements.some((element) => ts.isBindingElement(element) && element.name !== undefined && declares(element.name, name));

/** Whether a function's parameter, a variable or an import around `node` declares its name, so it reads that one and not the global. */
function isDeclaredAround(node: ts.Identifier): boolean {
	let around: ts.Node = node;
	while (!ts.isSourceFile(around)) {
		around = around.parent;
		if (ts.isFunctionLike(around) && around.parameters.some((parameter) => ts.isParameterDeclaration(parameter) && declares(parameter.name, node.text))) return true;
		if ((ts.isForOfStatement(around) || ts.isForInStatement(around) || ts.isForStatement(around)) && around.initializer !== undefined && declaresIn(around.initializer, node.text))
			return true;
		if (
			(ts.isBlock(around) || ts.isSourceFile(around)) &&
			around.statements.some((statement) => ts.isVariableStatement(statement) && declaresIn(statement.declarationList, node.text))
		)
			return true;
	}
	return false;
}

/** Whether `list` declares a variable of `name`. */
const declaresIn = (list: ts.Node, name: string): boolean => ts.isVariableDeclarationList(list) && list.declarations.some((declaration) => declares(declaration.name, name));

/** Returns each use of an I/O primitive in each source: a read of a global that is one, such as `fetch` or `location`, as a call or a value, through a global
 *  host or not, each event that reports a change of the page's address, and each import of an I/O module, static or dynamic, as `uses <primitive>`, so
 *  a baseline records the adapters that hold each. */
export function ioPrimitiveFindings(sources: TSources): TFound[] {
	return [...sources.entries()].flatMap(([file, source]) => {
		const found: TFound[] = [];
		const use = (primitive: string, node: ts.Node) => found.push({ file, finding: `${USES_IO_PRIMITIVE} ${primitive}`, line: lineOf(node) });
		for (const node of nodesOf(source)) {
			const bare = ts.isIdentifier(node) ? IO_GLOBALS.get(node.text) : undefined;
			if (bare !== undefined && isGlobalReference(node as ts.Identifier)) use(bare, node);
			const member = ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && GLOBAL_HOSTS.has(node.expression.text) ? IO_GLOBALS.get(node.name.text) : undefined;
			if (member !== undefined) use(member, node);
			if (ts.isStringLiteral(node) && ADDRESS_EVENTS.has(node.text)) use(IO_PRIMITIVE.address, node);
			if (ts.isCallExpression(node)) {
				const target = node.expression;
				const [specifier] = node.arguments;
				const loaded = target.kind === ts.SyntaxKind.ImportKeyword && specifier !== undefined && ts.isStringLiteral(specifier) ? ioModuleOf(specifier.text) : undefined;
				if (loaded !== undefined) use(loaded, node);
			}
			if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
				const imported = ioModuleOf(node.moduleSpecifier.text);
				const typeOnly = ts.isImportDeclaration(node) ? node.importClause !== undefined && ts.isTypeOnlyClause(node.importClause) : node.isTypeOnly;
				if (imported !== undefined && !typeOnly) use(imported, node);
			}
		}
		return found;
	});
}

/** Returns, for each I/O primitive a baseline records, the adapters that hold it, through which a new use routes. */
export function ioAdaptersIn(recorded: TFindings): string {
	const holders = Object.entries(recorded).flatMap(([file, counts]) =>
		Object.keys(counts).flatMap((finding) => (finding.startsWith(`${USES_IO_PRIMITIVE} `) ? [{ primitive: finding.slice(USES_IO_PRIMITIVE.length + 1), file }] : [])),
	);
	return [...Map.groupBy(holders, ({ primitive }) => primitive)]
		.map(
			([primitive, held]) =>
				`${primitive} in ${held
					.map(({ file }) => file)
					.sort()
					.join(", ")}`,
		)
		.join("; ");
}

/** The modules of Node's child processes. */
const CHILD_PROCESS_MODULES = new Set(["child_process", "node:child_process"]);
/** The functions of `child_process` that run a command line through a shell. */
const SHELL_RUNNERS = new Set(["exec", "execSync"]);

/** The finding of a command a shell reads, where a path or a name with a space or a metacharacter changes the command. */
export const RUNS_THROUGH_A_SHELL = "runs a command through a shell";

/** The names a statement imports from `child_process`, each as the module exports it and as the file names it. */
function childProcessImports(node: ts.Node): { imported: string; local: string; line: number }[] {
	if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) || !CHILD_PROCESS_MODULES.has(node.moduleSpecifier.text)) return [];
	const bindings = node.importClause?.namedBindings;
	if (bindings === undefined || !ts.isNamedImports(bindings)) return [];
	return bindings.elements.map((element) => ({ imported: (element.propertyName ?? element.name).text, local: element.name.text, line: lineOf(element) }));
}

/** Returns each import of a function of `child_process` that runs a command line through a shell, and each `shell: true` a call
 *  states, in each source: a command runs as an executable and an argument array. */
export function shellCommandFindings(sources: TSources): TFound[] {
	return [...sources.entries()].flatMap(([file, source]) => {
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			for (const { imported, line } of childProcessImports(node))
				if (SHELL_RUNNERS.has(imported)) found.push({ file, finding: `${RUNS_THROUGH_A_SHELL}: imports ${imported}`, line });
			if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "shell" && node.initializer.kind === ts.SyntaxKind.TrueKeyword)
				found.push({ file, finding: `${RUNS_THROUGH_A_SHELL}: states shell: true`, line: lineOf(node) });
		}
		return found;
	});
}

/** The functions of `child_process` that start a program. */
const PROGRAM_STARTERS = new Set([...SHELL_RUNNERS, "execFile", "execFileSync", "fork", "spawn", "spawnSync"]);

/** The finding of a program that starts with this process's whole environment, which holds what a launcher handed this process alone, such as the
 *  descriptor of its events. */
export const STARTS_WITHOUT_ENV = "starts a program without stating its env";

/** Returns each call of a function of `child_process`, by the name the file imports it under or gives what `promisify` makes of it, whose options don't
 *  state `env`, in each source. */
export function unstatedEnvFindings(sources: TSources): TFound[] {
	const statesEnv = (options: ts.Expression): boolean =>
		ts.isObjectLiteralExpression(options) && options.properties.map(ts.getNameOfDeclaration).some((name) => name !== undefined && ts.isIdentifier(name) && name.text === "env");
	return [...sources.entries()].flatMap(([file, source]) => {
		const found: TFound[] = [];
		const starters = new Set<string>();
		const isStarter = (node: ts.Expression): boolean => ts.isIdentifier(node) && starters.has(node.text);
		for (const node of nodesOf(source)) {
			for (const { imported, local } of childProcessImports(node)) if (PROGRAM_STARTERS.has(imported)) starters.add(local);
			if (
				ts.isVariableDeclaration(node) &&
				ts.isIdentifier(node.name) &&
				node.initializer !== undefined &&
				ts.isCallExpression(node.initializer) &&
				node.initializer.arguments.some(isStarter)
			)
				starters.add(node.name.text);
			if (ts.isCallExpression(node) && isStarter(node.expression) && !node.arguments.some(statesEnv))
				found.push({ file, finding: `${STARTS_WITHOUT_ENV}: ${node.expression.getText(source)}`, line: lineOf(node) });
		}
		return found;
	});
}
