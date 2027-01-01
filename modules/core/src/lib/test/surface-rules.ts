/**
 * Five rules, read from a repository's files. A call reaches step dispatch or a step's action only through the logic engine's
 * prover, so every surface has one path (one path). The logic engine reads the store only through its read request's reader
 * (one read). A stepper's name has one constant, and a class's name one reader (stepper names). A file doesn't name an application built on the repository (downstream names), or state a safety check over a
 * class expression as an absence (positive checks).
 */
import { AccessLevelSchema, levelsWithin, withinAccess } from "../domains/access-levels.js";
import { CALL_PRIMITIVES, type TCallPrimitive } from "../domains/capability-context.js";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import type { TFound } from "./baseline.js";
import { filesUnder } from "./prose-rules.js";
import { declaredKeys, unfollowedTarget } from "../mdld/derivations/link-resolution.js";
import { OF_A_TEST } from "./level-rules.js";
import { lineOf, nodesOf, type TSources } from "./repository-files.js";
import { gitEnv } from "../adapters/listed-files.js";

/** The files that implement the call the prover performs: dispatch, the registry's handler, and the prover itself. */
const PROVER_FILES = [/lib\/actuality\/pipelines\/step-dispatch\.ts$/, /lib\/steps\/pipelines\/step-registry\.ts$/, /modules\/logic\/src\/pipelines\/prove\.ts$/];
export const REACHES_DISPATCH = "reaches step dispatch outside the logic engine's prover";
export const REACHES_ACTION = "calls a step's action outside the logic engine's prover";

/** Each call outside the prover's files of `dispatchStep`, of a registered step's handler, or of a step's action. */
export function onePathFindings(sources: TSources): TFound[] {
	return [...sources]
		.filter(([file]) => !PROVER_FILES.some((pattern) => pattern.test(file)))
		.flatMap(([file, source]) => {
			const found: TFound[] = [];
			for (const node of nodesOf(source)) {
				if (ts.isCallExpression(node)) {
					const callee = node.expression;
					if (ts.isIdentifier(callee) && callee.text === "dispatchStep") found.push({ file, finding: REACHES_DISPATCH, line: lineOf(node) });
					if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 2) {
						const named = callee.name.text;
						if (named === "handler" || (named === "action" && /step/i.test(callee.expression.getText(source)))) found.push({ file, finding: REACHES_ACTION, line: lineOf(node) });
					}
				}
			}
			return found;
		});
}

/** The logic engine's source, and its reader, the one file of it that reads the store. */
const LOGIC_SOURCE = /^modules\/logic\/src\//;
const LOGIC_READER = /^modules\/logic\/src\/pipelines\/reads\.ts$/;
/** The store's reads by the number of arguments each takes, and the modules of core's reads of records. */
const STORE_READS: Record<string, (count: number) => boolean> = {
	query: (count) => count === 1,
	get: (count) => count >= 2,
	all: (count) => count === 0,
	readRecords: () => true,
	distinctPropertyValues: () => true,
	density: () => true,
	getClusteredQuads: () => true,
};
const RECORD_READ_MODULES = /\/records\/pipelines\/(record-reads|facts)\.js$/;
export const READS_STORE = "reads the store outside the logic engine's reader";

/** Each read of the store in the logic engine's source outside its reader: a call of a store's read, or an import of core's reads of records. */
export function oneReadFindings(sources: TSources): TFound[] {
	return [...sources]
		.filter(([file]) => LOGIC_SOURCE.test(file) && !LOGIC_READER.test(file))
		.flatMap(([file, source]) => {
			const found: TFound[] = [];
			for (const node of nodesOf(source)) {
				if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && RECORD_READ_MODULES.test(node.moduleSpecifier.text))
					found.push({ file, finding: READS_STORE, line: lineOf(node) });
				if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
					const reads = STORE_READS[node.expression.name.text];
					if (reads?.(node.arguments.length) === true) found.push({ file, finding: READS_STORE, line: lineOf(node) });
				}
			}
			return found;
		});
}

const CLASS_NAME_READER = /lib\/domains\/constructor-name\.ts$/;
export const READS_CLASS_NAME = "reads constructor.name outside constructorName";
export const RESTATES_STEPPER = "states a stepper's name outside its one exported constant";

/** Each read of an instance's class name outside `constructorName`, and each string that is one of the `steppers`' names apart from the first
 *  exported constant that holds it. */
export function stepperNameFindings(sources: TSources, steppers: ReadonlySet<string>): TFound[] {
	const held = new Set<string>();
	const holds = (node: ts.StringLiteral): boolean => {
		const { parent } = node;
		if (held.has(node.text) || !ts.isVariableDeclaration(parent) || !ts.isVariableStatement(parent.parent.parent)) return false;
		if (parent.parent.parent.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) !== true) return false;
		return held.add(node.text).has(node.text);
	};
	return [...sources].flatMap(([file, source]) => {
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			if (ts.isPropertyAccessExpression(node) && node.name.text === "name" && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "constructor") {
				if (!CLASS_NAME_READER.test(file)) found.push({ file, finding: READS_CLASS_NAME, line: lineOf(node) });
			}
			if (ts.isStringLiteral(node) && steppers.has(node.text) && !holds(node)) found.push({ file, finding: `${RESTATES_STEPPER}: ${node.text}`, line: lineOf(node) });
		}
		return found;
	});
}

/** A word or phrase as a whole word, in any case. */
const wholeWord = (text: string): RegExp => new RegExp(`(?<![\\w-])${RegExp.escape(text)}(?![\\w-])`, "gi");
type TWordFinding = { pattern: RegExp; finding: string };

/** Each match of a word's pattern in the files under the roots but those `exclude` leaves out, each text as `read` returns it. */
function wordFindings(
	repository: string,
	roots: readonly string[],
	exclude: readonly RegExp[],
	words: readonly TWordFinding[],
	read: (file: string, text: string) => string,
): TFound[] {
	return filesUnder(repository, roots)
		.filter((file) => !exclude.some((pattern) => pattern.test(file)))
		.flatMap((file) =>
			read(file, readFileSync(join(repository, file), "utf8"))
				.split("\n")
				.flatMap((line, at) => words.flatMap(({ pattern, finding }) => [...line.matchAll(pattern)].map(() => ({ file, finding, line: at + 1 })))),
		);
}

export const UNRESOLVED_LINK = "links a relative path that doesn't resolve";
export const UNHELD_LINK = "links a path the repository doesn't hold, through a symbolic link or outside it, which GitHub doesn't follow; link its web address";
export const UNHELD_ON_BRANCH = "links a file on GitHub that its branch doesn't hold, as a local checkout's remote branch holds it";
/** A link to a file on GitHub: its repository, its branch, which names no slash, and the file's path. */
const GITHUB_FILE = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|tree)\/([^/]+)\/([^#?]+)/;
/** A remote's address on GitHub, over HTTPS or SSH, and the repository it names. */
const GITHUB_REMOTE = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/;
/** The slashes that end a link's path to a directory, which a branch's listing names without them. */
const TRAILING_SLASHES = /\/+$/;
/** The most bytes of a branch's listing that are read. */
const LISTING_BYTES = 64 * 1024 * 1024;
/** A Markdown link's target: `[text](target)`, with an optional fragment after `#`. */
const MARKDOWN_LINK = /\]\(([^)\s]+)\)/g;
/** A target that isn't a path in the repository: a URL with a scheme, or a fragment of the document itself. */
const NOT_A_PATH = /^([a-z][a-z0-9+.-]*:|#)/i;
/** Code a document quotes, where a link is an example rather than a link: a fenced block, or a span between backticks, which crosses
 *  a line break within its paragraph (CommonMark §6.1). */
const QUOTED_CODE = /```[\s\S]*?```|`(?:[^`\n]|\n(?!\n))*`/g;

/** A link's path with its percent-escapes decoded, or as written where an escape doesn't decode, which a file named so then holds. */
function decodedPath(path: string): string {
	try {
		return decodeURI(path);
	} catch {
		return path;
	}
}

/** Returns whether the branch a GitHub link names holds its file, read offline from the remote branch of a checkout that has the link's
 *  repository as a remote: `repository`, or a checkout beside it. Returns undefined for a link to another address, or where no such
 *  checkout has fetched the branch, so the link isn't read. */
function githubFileHeld(repository: string): (target: string) => boolean | undefined {
	const parent = dirname(realpathSync(repository));
	const checkouts = [repository, ...readdirSync(parent).map((name) => join(parent, name))].filter((dir) => existsSync(join(dir, ".git")));
	const remotes = new Map<string, { cwd: string; remote: string }>();
	for (const cwd of checkouts) {
		const listed = execFileSync("git", ["remote", "-v"], { cwd, encoding: "utf8", env: gitEnv() }).split("\n");
		for (const [remote = "", url = ""] of listed.map((line) => line.split(/\s+/))) {
			const name = GITHUB_REMOTE.exec(url)?.[1]?.toLowerCase();
			if (name !== undefined && !remotes.has(name)) remotes.set(name, { cwd, remote });
		}
	}
	const trees = new Map<string, ReadonlySet<string> | undefined>();
	/** Each path a remote branch holds, a directory among them, listed once however many links name the branch, or undefined where the checkout hasn't fetched the branch. */
	const treeOf = (cwd: string, ref: string): ReadonlySet<string> | undefined => {
		const key = `${cwd}\0${ref}`;
		if (!trees.has(key)) {
			const listed = spawnSync("git", ["ls-tree", "-r", "-t", "-z", "--name-only", ref], { cwd, env: gitEnv(), encoding: "utf8", maxBuffer: LISTING_BYTES });
			trees.set(key, listed.status === 0 ? new Set(listed.stdout.split("\0")) : undefined);
		}
		return trees.get(key);
	};
	return (target) => {
		const [, name = "", branch = "", path = ""] = GITHUB_FILE.exec(target) ?? [];
		const held = remotes.get(name.toLowerCase());
		return held === undefined ? undefined : treeOf(held.cwd, `refs/remotes/${held.remote}/${branch}`)?.has(decodedPath(path).replace(TRAILING_SLASHES, ""));
	};
}

/** Each link of a Markdown document under the roots that a markdown renderer doesn't follow (`unfollowedTarget`), each link to a file on
 *  GitHub whose branch doesn't hold it (`githubFileHeld`), and each relative link
 *  whose path, read from the document's directory, is missing from the repository or reaches past it, through a symbolic link or a
 *  parent of its root, by its line. A link to a fragment of another document
 *  is checked for the document alone. */
export function unresolvedLinkFindings(repository: string, roots: readonly string[], exclude: readonly RegExp[]): TFound[] {
	const held = realpathSync(repository);
	let onGithub: ReturnType<typeof githubFileHeld> | undefined;
	return filesUnder(repository, roots)
		.filter((file) => file.endsWith(".md") && !exclude.some((pattern) => pattern.test(file)))
		.flatMap((file) => {
			// Quoted code keeps its line breaks, so a finding's line is the document's.
			const text = readFileSync(join(repository, file), "utf8").replace(QUOTED_CODE, (code) => code.replace(/[^\n]/g, " "));
			const declared = declaredKeys(text);
			return text.split("\n").flatMap((line, at) =>
				[...line.matchAll(MARKDOWN_LINK)].flatMap(([, target = ""]) => {
					const unfollowed = unfollowedTarget(target, declared);
					if (unfollowed !== undefined) return [{ file, finding: unfollowed, line: at + 1 }];
					if (GITHUB_FILE.test(target)) return (onGithub ??= githubFileHeld(repository))(target) === false ? [{ file, finding: UNHELD_ON_BRANCH, line: at + 1 }] : [];
					const path = target.split("#")[0] ?? "";
					if (path === "" || NOT_A_PATH.test(target)) return [];
					const linked = relative(repository, join(repository, dirname(file), decodedPath(path)));
					if (!existsSync(join(repository, linked))) return [{ file, finding: UNRESOLVED_LINK, line: at + 1 }];
					return !linked.startsWith("..") && realpathSync(join(repository, linked)) === join(held, linked) ? [] : [{ file, finding: UNHELD_LINK, line: at + 1 }];
				}),
			);
		});
}

/** Each use of a downstream application's name as a whole word in the files under the roots, apart from the file that states
 *  the names. A library doesn't name what is built on it. */
export function downstreamNameFindings(
	repository: string,
	roots: readonly string[],
	{ names, statedIn }: { names: readonly string[]; statedIn: string },
	exclude: readonly RegExp[],
): TFound[] {
	const words = names.map((name) => ({ pattern: wholeWord(name), finding: `names the downstream ${name}` }));
	return wordFindings(repository, roots, [...exclude, new RegExp(`^${RegExp.escape(statedIn)}$`)], words, (_file, text) => text);
}

/** A safety check stated as an absence over a class expression: a count of its members held to zero, or a membership negated.
 *  The open world doesn't prove absence, so such a check passes where a fact is missing. A negation a line sets a variable from
 *  states an expected refutation, whose refusal and witness the line after it reads, so it isn't a safety check. */
const ABSENCE_CHECKS: readonly TWordFinding[] = [
	{ pattern: /\b(?:exactly|at most) 0,?\s+individuals of\b/gi, finding: "states a safety check as an absence of a class expression's members" },
	{ pattern: /(?<!\bas )\bnot that individual \S+ is a\b/gi, finding: "states a safety check as a negated membership" },
];

/** A style that stops a reader selecting text, which a reader then can't copy. A drag that would select text is stopped where it
 *  starts, by preventing the default of its pointer event. */
const UNSELECTABLE: readonly TWordFinding[] = [{ pattern: /user-select\s*:\s*none|userSelect\s*=\s*["']none/gi, finding: "stops a reader selecting text" }];

/** Each style, in the files under the roots, that stops a reader selecting text. */
export function unselectableTextFindings(repository: string, roots: readonly string[], exclude: readonly RegExp[]): TFound[] {
	return wordFindings(repository, roots, exclude, UNSELECTABLE, (_file, text) => text);
}

/** Each safety check over a class expression stated as an absence, in the files under the roots. A check proves containment instead. */
export function absenceCheckFindings(repository: string, roots: readonly string[], exclude: readonly RegExp[]): TFound[] {
	return wordFindings(repository, roots, exclude, ABSENCE_CHECKS, (_file, text) => text);
}

export const MOUNTS_ROUTE_OUTSIDE_SURFACE = "mounts a route or touches the server app outside the allowed route surface";
const ROUTE_MOUNT_METHODS = new Set(["addRoute", "addRouteIfAbsent", "addAll", "addRpcMethods", "addFolder", "use"]);

/** Strips parentheses and type assertions from `expr`. */
function unwrap(expr: ts.Expression): ts.Expression {
	let current = expr;
	while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isTypeAssertion(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current))
		current = current.expression;
	return current;
}

/** The accessed property or string-literal element name of `node`, where static. */
function accessedPropertyName(node: ts.Expression): string | undefined {
	const target = unwrap(node);
	if (ts.isPropertyAccessExpression(target)) return target.name.text;
	if (ts.isElementAccessExpression(target) && ts.isStringLiteralLike(target.argumentExpression)) return target.argumentExpression.text;
	return undefined;
}

/** The module that holds a call's context. Its call primitives set or widen a call's authority. */
const CALL_CONTEXT_MODULE = /(^|\/)capability-context(\.js)?$/;
export const IMPORTS_CALL_PRIMITIVE = "imports a call primitive outside the boundaries its callPrimitives entry lists";
export const IMPORTS_CALL_CONTEXT_WHOLE = "imports the call context's namespace or default, or loads it at run time, which holds every call primitive";
export const RE_EXPORTS_CALL_CONTEXT = "re-exports the call context, which hands its call primitives to files the callPrimitives rule doesn't list";

/** Each file a rule lets do what it refuses elsewhere, with why that file does. */
export type TListedFiles = Readonly<Record<string, string>>;
export const LISTED_UNUSED = "is listed by a rule as a file that does what the rule refuses elsewhere, and it doesn't";
/** Returns each file that `listed` names, that is a source and that isn't in `using`. */
const unusedOf = (sources: TSources, listed: TListedFiles, using: ReadonlySet<string>, what: string): TFound[] =>
	Object.keys(listed).flatMap((file) => (sources.has(file) && !using.has(file) ? [{ file, finding: `${LISTED_UNUSED}: ${what}` }] : []));

/** The files that may import each call primitive, the boundaries of a call, each with what the file calls it for. */
export type TCallPrimitives = Readonly<Record<TCallPrimitive, TListedFiles>>;

/**
 * Returns each import of a call primitive in a file that its `allowed` entry doesn't list, each file an entry lists that doesn't import it, and each namespace or default import, run-time
 * load or re-export of the call context, which reaches every primitive. A call's authority comes from a verified verdict at a boundary,
 * and the work beneath runs through the call context's narrow helpers, so what a file can't import, it can't set.
 */
export function callPrimitiveFindings(sources: TSources, allowed: TCallPrimitives): TFound[] {
	const primitives = new Set<string>(CALL_PRIMITIVES);
	const isPrimitive = (name: string): name is TCallPrimitive => primitives.has(name);
	const isCallContext = (specifier: ts.Expression | undefined): boolean => specifier !== undefined && ts.isStringLiteralLike(specifier) && CALL_CONTEXT_MODULE.test(specifier.text);
	const importing = new Map<TCallPrimitive, Set<string>>(CALL_PRIMITIVES.map((primitive) => [primitive, new Set()]));
	const outside = [...sources].flatMap(([file, source]) => {
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			if (ts.isImportDeclaration(node) && isCallContext(node.moduleSpecifier) && node.importClause !== undefined && !ts.isTypeOnlyClause(node.importClause)) {
				const { name, namedBindings } = node.importClause;
				if (name !== undefined || (namedBindings !== undefined && ts.isNamespaceImport(namedBindings)))
					found.push({ file, finding: IMPORTS_CALL_CONTEXT_WHOLE, line: lineOf(node) });
				const named = namedBindings !== undefined && ts.isNamedImports(namedBindings) ? namedBindings.elements.filter((element) => !element.isTypeOnly) : [];
				for (const element of named) {
					const imported = (element.propertyName ?? element.name).text;
					if (!isPrimitive(imported)) continue;
					importing.get(imported)?.add(file);
					if (allowed[imported][file] === undefined) found.push({ file, finding: `${IMPORTS_CALL_PRIMITIVE}: ${imported}`, line: lineOf(element) });
				}
			} else if (ts.isExportDeclaration(node) && isCallContext(node.moduleSpecifier)) {
				found.push({ file, finding: RE_EXPORTS_CALL_CONTEXT, line: lineOf(node) });
			} else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && isCallContext(node.arguments[0])) {
				found.push({ file, finding: IMPORTS_CALL_CONTEXT_WHOLE, line: lineOf(node) });
			}
		}
		return found;
	});
	return [...outside, ...[...importing].flatMap(([primitive, files]) => unusedOf(sources, allowed[primitive], files, primitive))];
}

/** The functions that compare a level with a limit. */
const LEVEL_COMPARISONS: ReadonlySet<string> = new Set([withinAccess.name, levelsWithin.name]);
export const COMPARES_LEVELS = "compares a level with a limit outside the files its levelComparisons entry lists";

/** The constant of a level, as a source writes it. A read of every level states none, so `AccessQuery.all` isn't one. */
const LEVEL_CONSTANT = new RegExp(`^Access(?:Query)?\\.(?:${AccessLevelSchema.options.join("|")})$`);
const EQUALITY: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken]);
/** How `node` compares a level: by a function that compares one with a limit, or by an equality with a level's constant. Undefined where it doesn't. */
function comparisonIn(node: ts.Node): string | undefined {
	if (ts.isIdentifier(node)) return LEVEL_COMPARISONS.has(node.text) ? node.text : undefined;
	if (!ts.isBinaryExpression(node) || !EQUALITY.has(node.operatorToken.kind)) return undefined;
	return [node.left, node.right].map((side) => side.getText()).find((text) => LEVEL_CONSTANT.test(text));
}

/**
 * Returns each comparison of a level in a file that `allowed` doesn't list, and each file it lists that compares none. `readableBy` alone decides which
 * records a read returns, from everything that bounds its caller, so a file that compares levels itself could decide it again and leave out
 * the caller's audience or types. A test compares the levels it wrote, so the rule doesn't read one.
 */
export function levelComparisonFindings(sources: TSources, allowed: TListedFiles): TFound[] {
	const compared = [...sources].flatMap(([file, source]) =>
		OF_A_TEST.test(file)
			? []
			: nodesOf(source).flatMap((node) => {
					const comparison = comparisonIn(node);
					return comparison === undefined ? [] : [{ file, finding: `${COMPARES_LEVELS}: ${comparison}`, line: lineOf(node) }];
				}),
	);
	return [...compared.filter(({ file }) => allowed[file] === undefined), ...unusedOf(sources, allowed, new Set(compared.map(({ file }) => file)), "a comparison of levels")];
}

export const READS_VARIABLE = "reads an environment variable that another file's functions read for every caller";
/** The environment variables that one file reads, each by the constant that names it, with that file. */
export type TVariableReaders = Readonly<Record<string, string>>;
/**
 * Returns each read of a variable that `readers` states, in a file other than the one it states: an index or a destructuring by the constant that names the variable, or a field of its name. A test
 * states an environment of its own, so the rule doesn't read one.
 */
export function variableReadFindings(sources: TSources, readers: TVariableReaders): TFound[] {
	const readBy = (node: ts.Node): string | undefined => {
		if (ts.isElementAccessExpression(node)) return node.argumentExpression.getText().replace(/^["'`]|["'`]$/g, "");
		if (ts.isPropertyAccessExpression(node)) return node.name.text;
		if (ts.isBindingElement(node) && node.propertyName !== undefined)
			return ts.isComputedPropertyName(node.propertyName) ? node.propertyName.expression.getText() : node.propertyName.getText();
		return undefined;
	};
	return [...sources].flatMap(([file, source]) =>
		OF_A_TEST.test(file)
			? []
			: nodesOf(source).flatMap((node) => {
					const variable = readBy(node);
					const reader = variable !== undefined && Object.hasOwn(readers, variable) ? readers[variable] : undefined;
					return reader === undefined || reader === file ? [] : [{ file, finding: `${READS_VARIABLE}: ${variable}, which ${reader} reads`, line: lineOf(node) }];
				}),
	);
}

/** The field of a call's record that states how the call was made, and the module that alone states it. */
const CALLER_KIND_FIELD = "callerKind";
const CALL_CONTEXT_FILE = /(^|\/)capability-context\.ts$/;
export const STATES_CALLER_KIND = "states a call's callerKind outside the call context, which alone derives it";

/**
 * Returns each property or assignment that states a call's `callerKind` outside the call context's module. The module derives the kind of
 * every call, and only `verifiedCallerAt`, which the callPrimitives rule lists for the request-verification boundaries, states `direct`, so
 * a call another file builds keeps or narrows the kind of the call it derives from.
 */
export function callerKindFindings(sources: TSources): TFound[] {
	const named = (name: ts.Node): boolean => (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) && name.text === CALLER_KIND_FIELD;
	const states = (node: ts.Node): boolean =>
		((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && named(node.name)) ||
		(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && named(node.left.name)) ||
		(ts.isElementAccessExpression(node) && named(node.argumentExpression));
	return [...sources].flatMap(([file, source]) => {
		if (CALL_CONTEXT_FILE.test(file)) return [];
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			if (states(node)) found.push({ file, finding: STATES_CALLER_KIND, line: lineOf(node) });
		}
		return found;
	});
}

/** The module that builds each kind of refusal, and the tests, which state the refusal they expect. */
const STATES_REFUSALS = /(^|\/)refusal-terms\.ts$|\.test\.ts$/;
export const BUILDS_BOUND_REFUSAL = "builds the refusal of a count past its bound by hand";

/**
 * Returns each object that states a count as what an exceeded bound's cause states or holds. `boundRefusal` alone builds the refusal of a
 * count, so each one states its bound, both counts and its remedy in one form. A bound that isn't a count, such as an expiry, states its
 * own values.
 */
export const boundRefusalFindings = (sources: TSources): TFound[] =>
	[...sources].flatMap(([file, source]) => {
		if (STATES_REFUSALS.test(file)) return [];
		const found: TFound[] = [];
		const stating = (node: ts.ObjectLiteralElementLike, value: RegExp, ...names: readonly string[]): boolean =>
			ts.isPropertyAssignment(node) && names.includes(node.name.getText()) && value.test(node.initializer.getText());
		for (const node of nodesOf(source)) {
			if (
				ts.isObjectLiteralExpression(node) &&
				node.properties.some((property) => stating(property, /\bexceeds\b/, "cause")) &&
				node.properties.some((property) => stating(property, /^String\(/, "stated", "held"))
			)
				found.push({ file, finding: BUILDS_BOUND_REFUSAL, line: lineOf(node) });
		}
		return found;
	});

/** Each route mount, `.app` access, or `new Hono(...)` construction outside `allowedFiles`. */
export function routeSurfaceFindings(sources: TSources, allowedFiles: readonly string[]): TFound[] {
	const allowed = new Set(allowedFiles);
	return [...sources]
		.filter(([file]) => !allowed.has(file))
		.flatMap(([file, source]) => {
			const found: TFound[] = [];
			for (const node of nodesOf(source)) {
				if (ts.isCallExpression(node)) {
					const method = accessedPropertyName(node.expression);
					if (method !== undefined && ROUTE_MOUNT_METHODS.has(method)) found.push({ file, finding: MOUNTS_ROUTE_OUTSIDE_SURFACE, line: lineOf(node) });
				} else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && accessedPropertyName(node) === "app") {
					found.push({ file, finding: MOUNTS_ROUTE_OUTSIDE_SURFACE, line: lineOf(node) });
				} else if (ts.isNewExpression(node)) {
					const constructed = unwrap(node.expression);
					if ((ts.isIdentifier(constructed) && constructed.text === "Hono") || accessedPropertyName(constructed) === "Hono")
						found.push({ file, finding: MOUNTS_ROUTE_OUTSIDE_SURFACE, line: lineOf(node) });
				}
			}
			return found;
		});
}

export const READS_PROCESS_ENV = "reads process.env outside the allowed entry readers";
export const MUTATES_PROCESS_ENV = "mutates process.env";
const PROCESS_MODULES = new Set(["process", "node:process"]);
const MUTATING_OBJECT_METHODS = new Set(["assign", "defineProperty", "defineProperties"]);
const MUTATING_REFLECT_METHODS = new Set(["set", "deleteProperty"]);
const GLOBAL_HOSTS = new Set(["globalThis", "global"]);

function isProcessReceiver(expr: ts.Expression): boolean {
	const target = unwrap(expr);
	if (ts.isIdentifier(target) && target.text === "process") return true;
	if ((ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) && accessedPropertyName(target) === "process") {
		const host = unwrap(target.expression);
		return ts.isIdentifier(host) && GLOBAL_HOSTS.has(host.text);
	}
	return false;
}

function asProcessEnvNode(expr: ts.Expression): ts.Expression | undefined {
	const target = unwrap(expr);
	if ((ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) && isProcessReceiver(target.expression) && accessedPropertyName(target) === "env")
		return target;
	return undefined;
}

function processEnvRootOfEntry(expr: ts.Expression): ts.Expression | undefined {
	const target = unwrap(expr);
	if (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) return asProcessEnvNode(target.expression);
	return undefined;
}

function isMutatingCallOnProcessEnv(node: ts.CallExpression): ts.Expression | undefined {
	const [first] = node.arguments;
	if (first === undefined) return undefined;
	const target = unwrap(node.expression);
	if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target)) return undefined;
	const method = accessedPropertyName(target);
	const receiver = unwrap(target.expression);
	if (!ts.isIdentifier(receiver)) return undefined;
	const mutatesObject = receiver.text === "Object" && method !== undefined && MUTATING_OBJECT_METHODS.has(method);
	const mutatesReflect = receiver.text === "Reflect" && method !== undefined && MUTATING_REFLECT_METHODS.has(method);
	if (!mutatesObject && !mutatesReflect) return undefined;
	return asProcessEnvNode(first);
}

/** Each mutation of `process.env` in any file, and each read of `process.env` or `node:process` env import outside `allowedReaders`. */
export function processEnvFindings(sources: TSources, allowedReaders: readonly string[]): TFound[] {
	const allowed = new Set(allowedReaders);
	return [...sources].flatMap(([file, source]) => {
		const found: TFound[] = [];
		const mutatedEnvNodes = new Set<ts.Node>();
		const recordMutation = (envNode: ts.Expression, reportAt: ts.Node) => {
			mutatedEnvNodes.add(envNode);
			found.push({ file, finding: MUTATES_PROCESS_ENV, line: lineOf(reportAt) });
		};
		for (const node of nodesOf(source)) {
			if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
				const direct = asProcessEnvNode(node.left) ?? processEnvRootOfEntry(node.left);
				if (direct !== undefined) recordMutation(direct, node);
			} else if (ts.isDeleteExpression(node)) {
				const deleted = processEnvRootOfEntry(node.expression);
				if (deleted !== undefined) recordMutation(deleted, node);
			} else if (ts.isCallExpression(node)) {
				const mutated = isMutatingCallOnProcessEnv(node);
				if (mutated !== undefined) recordMutation(mutated, node);
			}
		}
		if (!allowed.has(file)) {
			for (const node of nodesOf(source)) {
				if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && PROCESS_MODULES.has(node.moduleSpecifier.text)) {
					const clause = node.importClause;
					if (clause !== undefined && !ts.isTypeOnlyClause(clause) && clause.namedBindings !== undefined) {
						const importsNamespace = ts.isNamespaceImport(clause.namedBindings);
						const importsEnv = ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.some((el) => !el.isTypeOnly && (el.propertyName ?? el.name).text === "env");
						if (importsNamespace || importsEnv) found.push({ file, finding: READS_PROCESS_ENV, line: lineOf(node) });
					}
				} else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && !mutatedEnvNodes.has(node) && asProcessEnvNode(node) === node) {
					found.push({ file, finding: READS_PROCESS_ENV, line: lineOf(node) });
				}
			}
		}
		return found;
	});
}
