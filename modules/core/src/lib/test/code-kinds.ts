/**
 * The kinds of code that haibun's docs/architecture.md states in "How code is organized", each determined by a file's
 * directory or name, or by the `#!` line that starts a program's entry point, and a repository's findings against them. A file in a kind position imports values only from its own
 * kind and the kinds its row lists, and only an adapter performs I/O. A stepper doesn't import another stepper. A stepper
 * and a controller import only the composition root of their own area or of an area that encloses it. A file outside a kind position is a finding,
 * and its imports aren't read.
 */
import { posix } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import type { TFound } from "./baseline.js";
import { importsOf, lineOf, nodesOf, RELATIVE, resolvedSource, type TPackages, type TSources } from "./repository-files.js";

export const CODE_KINDS = ["domain", "derivation", "machine", "pipeline", "port", "adapter", "composition root", "stepper", "feature", "controller", "view", "update"] as const;
export type TCodeKind = (typeof CODE_KINDS)[number];

/** The directory of an area that holds each kind. A view is a component, a controller is a Lit `ReactiveController`, and a feature
 *  builds features, as the backgrounds of a library of waypoints do. */
const KIND_DIRECTORIES: Record<string, TCodeKind> = {
	domains: "domain",
	derivations: "derivation",
	machines: "machine",
	pipelines: "pipeline",
	adapters: "adapter",
	features: "feature",
	backgrounds: "feature",
	controllers: "controller",
	components: "view",
	updates: "update",
};
const PORTS_FILE = "ports.ts";
const ROOT_FILE = "root.ts";
const STEPPER_FILE = /-stepper\.tsx?$/;
/** The line a program's entry point starts with, which makes the file a composition root. */
const ENTRY_POINT = "#!";

/**
 * The kinds each kind imports values from, as the table's "Depends on" column lists them. A type import is allowed from any
 * file, since every row allows types. The core types a domain reads aren't kind positions, so the rule doesn't read those
 * imports.
 */
const DEPENDS_ON: Record<TCodeKind, readonly TCodeKind[]> = {
	domain: [],
	derivation: ["domain", "derivation"],
	machine: ["domain"],
	pipeline: ["domain", "derivation", "machine", "port"],
	port: ["domain"],
	adapter: ["port", "domain"],
	"composition root": ["port", "adapter", "machine", "domain"],
	stepper: ["domain", "pipeline", "machine", "composition root"],
	feature: ["stepper", "domain", "derivation"],
	controller: ["domain", "derivation", "machine", "pipeline", "composition root"],
	view: ["controller", "domain", "derivation"],
	// No kind imports an update: a stepper's concerns name its file, so neither a page nor a start of a current store loads one.
	update: ["domain", "derivation"],
};
/** The kind a program's entry point imports beside a composition root's: the pipeline that performs the program's operation. */
const ENTRY_DEPENDS_ON: readonly TCodeKind[] = [...DEPENDS_ON["composition root"], "pipeline"];
/** The kind that doesn't import its own kind: a stepper calls another stepper's steps through dispatch. */
const DISPATCHED: TCodeKind = "stepper";
/** The kinds that import only the composition root of their own area or of an enclosing area. */
const AREA_BOUND: readonly TCodeKind[] = ["stepper", "controller"];

/** The packages only an adapter imports: the filesystem, the network, child processes, timers, database drivers, model endpoints and browsers. */
const IO_PACKAGES = new Set([
	"fs",
	"net",
	"child_process",
	"dgram",
	"tls",
	"http",
	"https",
	"http2",
	"dns",
	"timers",
	"worker_threads",
	"readline",
	"pg",
	"@electric-sql/pglite",
	"undici",
	"ws",
	"@hono/node-server",
	"playwright",
	"@opentelemetry/exporter-trace-otlp-http",
	"@opentelemetry/exporter-logs-otlp-http",
]);
/** The prefix of a database driver's packages that are I/O beside `IO_PACKAGES`: PGlite's extensions and an alias of one of its versions. */
const IO_PACKAGE_PREFIX = "@electric-sql/pglite-";
/** Returns whether a package performs I/O. */
const isIoPackage = (name: string): boolean => IO_PACKAGES.has(name) || name.startsWith(IO_PACKAGE_PREFIX);
/** The globals that perform I/O, which only an adapter calls: the network, a socket, a browser's database and the timers. */
const IO_GLOBALS = new Set(["fetch", "WebSocket", "EventSource", "XMLHttpRequest", "indexedDB", "setTimeout", "setInterval", "setImmediate"]);
/** The objects whose property is a global. */
const GLOBAL_OBJECTS = new Set(["globalThis", "window", "self"]);
const NODE_SCHEME = "node:";

export const UNPOSITIONED = "isn't in a kind position";
const ARTICLE_AN = /^[aeiou]/;
const imports = (kind: TCodeKind, specifier: string) => `imports ${ARTICLE_AN.test(kind) ? "an" : "a"} ${kind}: ${specifier}`;
const performsIo = (through: string) => `performs I/O through ${through}`;
const importsAnotherRoot = (specifier: string) => `imports another area's composition root: ${specifier}`;

/** What a check reads of a repository: its parsed source files, and its workspace packages, each by its name and its source directory. */
export type TCodeScope = { sources: TSources; packages: TPackages };

/** The kind of a file by its path from the repository root, where its directory or name is a kind position, or by its source, where it is a program's entry point. */
export function kindOf(path: string, source?: ts.SourceFile): TCodeKind | undefined {
	const name = posix.basename(path);
	if (name === PORTS_FILE) return "port";
	if (name === ROOT_FILE || source?.text.startsWith(ENTRY_POINT)) return "composition root";
	if (STEPPER_FILE.test(name)) return "stepper";
	const directory = posix
		.dirname(path)
		.split("/")
		.reverse()
		.find((part) => part in KIND_DIRECTORIES);
	return directory === undefined ? undefined : KIND_DIRECTORIES[directory];
}

/** The package an external specifier names: its scope and name, or its name. */
function packageOf(specifier: string): string {
	const parts = specifier.replace(NODE_SCHEME, "").split("/");
	return (specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)).join("/");
}

/** The names a source file binds: variables, parameters, functions, classes and imports, each of which shadows a global of that name. */
function boundNames(source: ts.SourceFile): Set<string> {
	const bound = new Set<string>();
	for (const node of nodesOf(source)) {
		const declared =
			ts.isVariableDeclaration(node) || ts.isParameterDeclaration(node) || ts.isBindingElement(node) || ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)
				? node.name
				: ts.isImportSpecifier(node) || ts.isImportClause(node) || ts.isNamespaceImport(node)
					? node.name
					: undefined;
		if (declared !== undefined && ts.isIdentifier(declared)) bound.add(declared.text);
	}
	return bound;
}

/** The members whose name is a property's name rather than a reading of a global. */
const NAMED_MEMBER: readonly ((node: ts.Node) => boolean)[] = [
	ts.isPropertyAssignment,
	ts.isMethodDeclaration,
	ts.isPropertyDeclaration,
	ts.isPropertySignatureDeclaration,
	ts.isMethodSignatureDeclaration,
	ts.isGetAccessorDeclaration,
	ts.isSetAccessorDeclaration,
	ts.isEnumMember,
];

function inTypePosition(node: ts.Node): boolean {
	return ts.findAncestor(node.parent, ts.isTypeNode) !== undefined;
}

/** Whether an identifier reads the global of its name, rather than a property, a declaration's name or a type. */
function readsGlobal(node: ts.Identifier): boolean {
	const { parent } = node;
	if (ts.isPropertyAccessExpression(parent) && parent.name === node) return ts.isIdentifier(parent.expression) && GLOBAL_OBJECTS.has(parent.expression.text);
	if (NAMED_MEMBER.some((isMember) => isMember(parent)) && "name" in parent && parent.name === node) return false;
	return !inTypePosition(node);
}

/** Each reading of a global I/O name in a source file, where the file doesn't bind that name itself. */
function globalIoOf(source: ts.SourceFile): ts.Identifier[] {
	const bound = boundNames(source);
	const found: ts.Identifier[] = [];
	for (const node of nodesOf(source)) {
		if (ts.isIdentifier(node) && IO_GLOBALS.has(node.text) && !bound.has(node.text) && readsGlobal(node)) found.push(node);
	}
	return found;
}

/** The finding an import of a positioned file is, where a file of `kind` at `file` doesn't depend on it. */
function importFinding(kind: TCodeKind, dependsOn: readonly TCodeKind[], file: string, target: string, targetKind: TCodeKind, specifier: string): string | undefined {
	if (targetKind === kind && kind !== DISPATCHED) return undefined;
	if (!dependsOn.includes(targetKind)) return imports(targetKind, specifier);
	// An area is its composition root's directory and every directory within it, so a stepper or a controller can import the
	// root of its own area and of each enclosing area.
	return AREA_BOUND.includes(kind) && targetKind === "composition root" && !file.startsWith(`${posix.dirname(target)}/`) ? importsAnotherRoot(specifier) : undefined;
}

/** The findings of each file against the kinds: a file outside a kind position, an import of a kind it doesn't depend on, and I/O outside an adapter. */
export function codeKindFindings(repository: string, { sources, packages }: TCodeScope): TFound[] {
	return [...sources].flatMap(([file, source]): TFound[] => {
		const kind = kindOf(file, source);
		if (kind === undefined) return [{ file, finding: UNPOSITIONED }];
		const dependsOn = source.text.startsWith(ENTRY_POINT) ? ENTRY_DEPENDS_ON : DEPENDS_ON[kind];
		const valueImports = importsOf(source).filter(({ typeOnly }) => !typeOnly);
		const kindImports = valueImports.flatMap(({ specifier, line }) => {
			const target = resolvedSource(repository, file, specifier, packages);
			const targetKind = target === undefined ? undefined : kindOf(target, sources.get(target));
			const finding = target === undefined || targetKind === undefined ? undefined : importFinding(kind, dependsOn, file, target, targetKind, specifier);
			return finding === undefined ? [] : [{ file, finding, line }];
		});
		if (kind === "adapter") return kindImports;
		const ioImports = valueImports
			.filter(({ specifier }) => !RELATIVE.test(specifier) && isIoPackage(packageOf(specifier)))
			.map(({ specifier, line }) => ({ file, finding: performsIo(specifier), line }));
		const ioGlobals = globalIoOf(source).map((name) => ({ file, finding: performsIo(name.text), line: lineOf(name) }));
		return [...kindImports, ...ioImports, ...ioGlobals];
	});
}

/** The finding of an import of a module that is private to its adapter. */
const importsPrivate = (specifier: string) => `imports a module private to its adapter: ${specifier}`;

/** Each module that is private to an adapter, by its path from the repository's root, with the modules that may import it: its
 *  adapter and the modules of its own operation. A store's writer is such a module, so every write reaches the store through
 *  the adapter's one write operation, and so is a writer of records that a check trusts, in this repository or one it builds on. */
export type TPrivateModules = Readonly<Record<string, readonly string[]>>;

/** The value imports of each module that `privateTo` names, from a module it doesn't list. */
export function privateImportFindings(repository: string, { sources, packages }: TCodeScope, privateTo: TPrivateModules): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		importsOf(source).flatMap(({ specifier, typeOnly, line }): TFound[] => {
			const target = typeOnly ? undefined : resolvedSource(repository, file, specifier, packages);
			const importers = target === undefined ? undefined : privateTo[target];
			return importers === undefined || importers.includes(file) ? [] : [{ file, finding: importsPrivate(specifier), line }];
		}),
	);
}

/** The finding of a type an adapter asserts on a value, which its schema doesn't parse. */
export const ASSERTS_A_TYPE = "asserts a type with `as` where a schema parses the value";

/** The type assertions of each adapter: an adapter is where data from outside enters, so it parses that data with its domain's
 *  schema, and a type it asserts with `as` is one the program doesn't check. `as const` states a literal's type, which the rule leaves alone. */
export function adapterAssertionFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]): TFound[] => {
		if (kindOf(file, source) !== "adapter") return [];
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			// `x as unknown as T` is one assertion: the outer one is counted.
			const asserted = (ts.isAsExpression(node) || ts.isTypeAssertion(node)) && !ts.isAsExpression(node.parent);
			if (asserted && !(ts.isTypeReferenceNode(node.type) && node.type.typeName.getText(source) === "const")) found.push({ file, finding: ASSERTS_A_TYPE, line: lineOf(node) });
		}
		return found;
	});
}

/** The finding of a test that waits on a timer, where it would wait on exposed state, apart from a test of a timer itself. */
export const WAITS_ON_A_TIMER = "waits on a timer in place of a state";

/** Whether a `setTimeout` call yields a turn of the event loop: it states no delay or the delay 0. */
const yieldsATurn = (call: ts.CallExpression): boolean => {
	const delay = call.arguments[1];
	return delay === undefined || (ts.isNumericLiteral(delay) && Number(delay.text) === 0);
};
/** Whether a call of a function that waits states the span 0. */
const spansNothing = (call: ts.CallExpression): boolean => {
	const [span] = call.arguments;
	return span !== undefined && ts.isNumericLiteral(span) && Number(span.text) === 0;
};
/** The name a call's callee ends in, as `setTimeout` for `globalThis.setTimeout(...)` and `waitForTimeout` for `page.waitForTimeout(...)`. */
const calleeName = (call: ts.CallExpression): string | undefined =>
	ts.isIdentifier(call.expression) ? call.expression.text : ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : undefined;
const SET_TIMEOUT = "setTimeout";
/** Whether a call is of `setTimeout`, bare or on the global object. */
const callsSetTimeout = (call: ts.CallExpression): boolean =>
	ts.isIdentifier(call.expression)
		? call.expression.text === SET_TIMEOUT
		: ts.isPropertyAccessExpression(call.expression) &&
			call.expression.name.text === SET_TIMEOUT &&
			ts.isIdentifier(call.expression.expression) &&
			GLOBAL_OBJECTS.has(call.expression.expression.text);

/** The names a source binds to a function that waits on its argument's span: it calls `setTimeout` with a delay that isn't 0 (review T3). */
function waitingWrappers(source: ts.SourceFile): Set<string> {
	const names = new Set<string>();
	const waits = (node: ts.Node): boolean => (ts.isCallExpression(node) && callsSetTimeout(node) && !yieldsATurn(node)) || ts.forEachChild(node, waits) === true;
	for (const node of nodesOf(source)) {
		const bound = ts.isFunctionDeclaration(node)
			? node.name
			: ts.isVariableDeclaration(node) && node.initializer !== undefined && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
				? node.name
				: undefined;
		const body = ts.isFunctionDeclaration(node) ? node.body : ts.isVariableDeclaration(node) ? node.initializer : undefined;
		if (bound !== undefined && ts.isIdentifier(bound) && body !== undefined && waits(body)) names.add(bound.text);
	}
	return names;
}

/** Returns each fixed wait in a test source: a `setTimeout` or `globalThis.setTimeout` with a delay other than 0, a call of a function the source
 *  defines that waits with its argument and a `waitForTimeout`. A `pause for` step a test states as text isn't counted: the text may be a line a parser reads, and not a feature that runs. A wait on a span is what a test of a timer, or a
 *  check that something doesn't happen, keeps with its reason, and every other test replaces with a wait on state (review T3, T4). */
export function testTimerWaitFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]): TFound[] => {
		const [found, wrappers] = [new Set<ts.Node>(), waitingWrappers(source)];
		for (const node of nodesOf(source)) {
			if (ts.isCallExpression(node)) {
				const name = calleeName(node);
				const waits = callsSetTimeout(node) ? !yieldsATurn(node) : name === "waitForTimeout" || (name !== undefined && wrappers.has(name) && !spansNothing(node));
				if (waits) found.add(node);
			}
		}
		return [...found].map((node): TFound => ({ file, finding: WAITS_ON_A_TIMER, line: lineOf(node) }));
	});
}

/** The finding of a test that performs I/O outside the integration tier. */
export const OUTSIDE_ITS_TIER = "uses a network, a browser, a child process, a browser store or a directory tree, and isn't named *.integration.test.ts";
const INTEGRATION_TEST = /\.integration\.test\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
/** The modules a test performs I/O through. A test that reads one file of the source reads no tree, so the filesystem is read by what a test takes from it. */
const TIER_MODULES = /^(?:(?:node:)?(?:child_process|net|http|https|http2|tls|dgram)|playwright|fake-indexeddb(?:\/auto)?)$/;
const FILESYSTEM = /^(?:node:)?fs(?:\/promises)?$/;
/** The names of the filesystem that make or list a directory. */
const TREE_CALLS = /^(?:mkdtemp|mkdir|readdir|opendir|glob)(?:Sync)?$/;

/** Returns each import of a test through which it performs I/O, where its name doesn't place it in the integration tier, which runs in a capped group of its own. */
export function testTierFindings(tests: TSources): TFound[] {
	return [...tests].flatMap(([file, source]) =>
		!TEST_FILE.test(file) || INTEGRATION_TEST.test(file)
			? []
			: source.statements.flatMap((statement): TFound[] => {
					if (
						!ts.isImportDeclaration(statement) ||
						!ts.isStringLiteral(statement.moduleSpecifier) ||
						(statement.importClause !== undefined && ts.isTypeOnlyClause(statement.importClause))
					)
						return [];
					const { text } = statement.moduleSpecifier;
					const bindings = statement.importClause?.namedBindings;
					const names = bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.filter(({ isTypeOnly }) => !isTypeOnly) : [];
					const performs = TIER_MODULES.test(text) || (FILESYSTEM.test(text) && names.some(({ name, propertyName }) => TREE_CALLS.test((propertyName ?? name).text)));
					return performs ? [{ file, finding: `${OUTSIDE_ITS_TIER}: ${text}`, line: lineOf(statement) }] : [];
				}),
	);
}
