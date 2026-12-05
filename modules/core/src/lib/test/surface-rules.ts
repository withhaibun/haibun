/**
 * Five rules, read from a repository's files. A call reaches step dispatch or a step's action only
 * through the logic engine's prover, so every surface has one path (one path). The logic engine reads the store only through
 * its read request's reader (one read). A file doesn't name a concept by a synonym the vocabulary table removes (one
 * vocabulary), name an application built on the repository (downstream names), or state a safety check over a class
 * expression as an absence (positive checks). A stepper declares its steps through declareSteps, which types each action's
 * arguments from its pattern (typed steps).
 */
import { CALL_PRIMITIVES, type TCallPrimitive } from "../domains/capability-context.js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import ts from "typescript";
import type { TFound } from "./baseline.js";
import { filesUnder } from "./prose-rules.js";
import { lineOf, type TSources } from "./repository-files.js";
import { itemAt } from "../domains/item-at.js";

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
			const visit = (node: ts.Node): void => {
				if (ts.isCallExpression(node)) {
					const callee = node.expression;
					if (ts.isIdentifier(callee) && callee.text === "dispatchStep") found.push({ file, finding: REACHES_DISPATCH, line: lineOf(node) });
					if (ts.isPropertyAccessExpression(callee) && node.arguments.length === 2) {
						const named = callee.name.text;
						if (named === "handler" || (named === "action" && /step/i.test(callee.expression.getText(source)))) found.push({ file, finding: REACHES_ACTION, line: lineOf(node) });
					}
				}
				ts.forEachChild(node, visit);
			};
			visit(source);
			return found;
		});
}

export const UNTYPED_STEPS = "declares its steps without declareSteps";

/** Each class property `steps` set from an object literal, or from a value checked with `satisfies`. An object literal's
 *  actions receive untyped arguments, with or without `satisfies TStepperSteps`. declareSteps is the one form that types an
 *  action's arguments from its pattern. */
export function untypedStepsFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		const found: TFound[] = [];
		const visit = (node: ts.Node): void => {
			if (ts.isPropertyDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "steps" && node.initializer !== undefined) {
				let value: ts.Expression = node.initializer;
				let satisfied = false;
				while (ts.isSatisfiesExpression(value) || ts.isAsExpression(value) || ts.isParenthesizedExpression(value)) {
					satisfied = satisfied || ts.isSatisfiesExpression(value);
					value = value.expression;
				}
				if (satisfied || ts.isObjectLiteralExpression(value)) found.push({ file, finding: UNTYPED_STEPS, line: lineOf(node) });
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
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
			const visit = (node: ts.Node): void => {
				if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && RECORD_READ_MODULES.test(node.moduleSpecifier.text))
					found.push({ file, finding: READS_STORE, line: lineOf(node) });
				if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
					const reads = STORE_READS[node.expression.name.text];
					if (reads?.(node.arguments.length) === true) found.push({ file, finding: READS_STORE, line: lineOf(node) });
				}
				ts.forEachChild(node, visit);
			};
			visit(source);
			return found;
		});
}

export const READS_UNBOUNDED = "reads pages of records without a bound";
/** A file that reads every record by its purpose: an export, and a test. */
const READS_EVERY = /(\.test\.ts|\/export-import\.ts)$/;
/** The texts of an end that doesn't bound a read. */
const UNBOUNDED = new Set(["Number.POSITIVE_INFINITY", "Infinity"]);

/** Each read of pages of records whose end doesn't state a bound, outside an export and the tests. */
export function unboundedReadFindings(sources: TSources): TFound[] {
	return [...sources]
		.filter(([file]) => !READS_EVERY.test(file))
		.flatMap(([file, source]) => {
			const found: TFound[] = [];
			const visit = (node: ts.Node): void => {
				if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "readInPages") {
					const end = node.arguments[2];
					if (end !== undefined && UNBOUNDED.has(end.getText(source))) found.push({ file, finding: READS_UNBOUNDED, line: lineOf(node) });
				}
				ts.forEachChild(node, visit);
			};
			visit(source);
			return found;
		});
}

/** The heading of the vocabulary table in a document. */
const VOCABULARY_HEADING = "## One vocabulary";
/** A synonym the table's last column removes, written in backticks. */
const SYNONYM = /`([^`]+)`/g;

/** The vocabulary table's section of a document. */
function tableSection(markdown: string): string {
	const at = markdown.indexOf(VOCABULARY_HEADING);
	if (at < 0) throw new Error(`the document doesn't hold a "${VOCABULARY_HEADING}" section with the vocabulary table`);
	return itemAt(markdown.slice(at).split("\n## "), 0);
}

/** Each term of the vocabulary table with the synonyms it removes, from the document that holds the table. */
export function vocabularyOf(markdown: string): { term: string; removed: string[] }[] {
	return tableSection(markdown)
		.split("\n")
		.filter((line) => line.startsWith("|") && !line.startsWith("| Concept") && !line.startsWith("| ---"))
		.map((line) => {
			const cells = line.split("|").map((cell) => cell.trim());
			return { term: itemAt(cells, 2), removed: [...itemAt(cells, 4).matchAll(SYNONYM)].map((match) => itemAt(match, 1)) };
		});
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A word or phrase as a whole word, in any case. */
const wholeWord = (text: string): RegExp => new RegExp(`(?<![\\w-])${escaped(text)}(?![\\w-])`, "gi");
type TWordFinding = { pattern: RegExp; finding: string };

/** Each match of a word's pattern in the files under the roots but those `exclude` leaves out, each text as `read` returns it. */
function wordFindings(
	repository: string,
	roots: readonly string[],
	exclude: readonly RegExp[],
	words: readonly TWordFinding[],
	read: (file: string, text: string) => string,
): TFound[] {
	const files = roots.flatMap((root) => filesUnder(repository, join(repository, root))).map((file) => relative(repository, file).split(sep).join("/"));
	return [...new Set(files)]
		.filter((file) => !exclude.some((pattern) => pattern.test(file)))
		.flatMap((file) =>
			read(file, readFileSync(join(repository, file), "utf8"))
				.split("\n")
				.flatMap((line, at) => words.flatMap(({ pattern, finding }) => [...line.matchAll(pattern)].map(() => ({ file, finding, line: at + 1 })))),
		);
}

export const UNRESOLVED_LINK = "links a relative path that doesn't resolve";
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

/** Each relative link of a Markdown document under the roots whose path, read from the document's directory, is missing from the
 *  repository, by its line. A link to a fragment of another document is checked for the document alone. */
export function unresolvedLinkFindings(repository: string, roots: readonly string[], exclude: readonly RegExp[]): TFound[] {
	const files = roots.flatMap((root) => filesUnder(repository, join(repository, root))).map((file) => relative(repository, file).split(sep).join("/"));
	return [...new Set(files)]
		.filter((file) => file.endsWith(".md") && !exclude.some((pattern) => pattern.test(file)))
		.flatMap((file) => {
			// Quoted code keeps its line breaks, so a finding's line is the document's.
			const text = readFileSync(join(repository, file), "utf8").replace(QUOTED_CODE, (code) => code.replace(/[^\n]/g, " "));
			return text.split("\n").flatMap((line, at) =>
				[...line.matchAll(MARKDOWN_LINK)].flatMap(([, target = ""]) => {
					const path = target.split("#")[0] ?? "";
					if (path === "" || NOT_A_PATH.test(target)) return [];
					return existsSync(join(repository, dirname(file), decodedPath(path))) ? [] : [{ file, finding: UNRESOLVED_LINK, line: at + 1 }];
				}),
			);
		});
}

/** Each use of a removed synonym as a whole word in the files under the roots, apart from the vocabulary table itself. */
export function vocabularyFindings(repository: string, roots: readonly string[], tableFile: string, exclude: readonly RegExp[]): TFound[] {
	const table = vocabularyOf(readFileSync(join(repository, tableFile), "utf8"));
	const synonyms = table.flatMap(({ term, removed }) => removed.map((synonym) => ({ pattern: wholeWord(synonym), finding: `names ${term} as ${synonym}` })));
	return wordFindings(repository, roots, exclude, synonyms, (file, text) => (file === tableFile ? text.replace(tableSection(text), "") : text));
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
	return wordFindings(repository, roots, [...exclude, new RegExp(`^${escaped(statedIn)}$`)], words, (_file, text) => text);
}

/** A safety check stated as an absence over a class expression: a count of its members held to zero, or a membership negated.
 *  The open world doesn't prove absence, so such a check passes where a fact is missing. A negation a line sets a variable from
 *  states an expected refutation, whose refusal and witness the line after it reads, so it isn't a safety check. */
const ABSENCE_CHECKS: readonly TWordFinding[] = [
	{ pattern: /\b(?:exactly|at most) 0,?\s+individuals of\b/gi, finding: "states a safety check as an absence of a class expression's members" },
	{ pattern: /(?<!\bfrom )\bnot that individual \S+ is a\b/gi, finding: "states a safety check as a negated membership" },
];

/** Each safety check over a class expression stated as an absence, in the files under the roots. A check proves containment instead. */
export function absenceCheckFindings(repository: string, roots: readonly string[], exclude: readonly RegExp[]): TFound[] {
	return wordFindings(repository, roots, exclude, ABSENCE_CHECKS, (_file, text) => text);
}

export const MOUNTS_ROUTE_OUTSIDE_SURFACE = "mounts a route or touches the server app outside the allowed route surface";
const ROUTE_MOUNT_METHODS = new Set(["addRoute", "addRouteIfAbsent", "addAll", "addRpcMethods", "checkAddStaticFolder", "checkAddIndexFolder", "addKnownStaticFolder", "use"]);

/** Strips parentheses and type assertions from `expr`. */
function unwrap(expr: ts.Expression): ts.Expression {
	let current = expr;
	while (
		ts.isParenthesizedExpression(current) ||
		ts.isAsExpression(current) ||
		ts.isTypeAssertionExpression(current) ||
		ts.isSatisfiesExpression(current) ||
		ts.isNonNullExpression(current)
	)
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

/** The files that may import each call primitive: the boundaries of a call. */
export type TCallPrimitives = Readonly<Record<TCallPrimitive, readonly string[]>>;

/**
 * Returns each import of a call primitive in a file that its `allowed` entry doesn't list, and each namespace or default import, run-time
 * load or re-export of the call context, which reaches every primitive. A call's authority comes from a verified verdict at a boundary,
 * and the work beneath runs through the call context's narrow helpers, so what a file can't import, it can't set.
 */
export function callPrimitiveFindings(sources: TSources, allowed: TCallPrimitives): TFound[] {
	const primitives = new Set<string>(CALL_PRIMITIVES);
	const isPrimitive = (name: string): name is TCallPrimitive => primitives.has(name);
	const isCallContext = (specifier: ts.Expression | undefined): boolean => specifier !== undefined && ts.isStringLiteralLike(specifier) && CALL_CONTEXT_MODULE.test(specifier.text);
	return [...sources].flatMap(([file, source]) => {
		const found: TFound[] = [];
		const visit = (node: ts.Node): void => {
			if (ts.isImportDeclaration(node) && isCallContext(node.moduleSpecifier) && node.importClause !== undefined && !node.importClause.isTypeOnly) {
				const { name, namedBindings } = node.importClause;
				if (name !== undefined || (namedBindings !== undefined && ts.isNamespaceImport(namedBindings)))
					found.push({ file, finding: IMPORTS_CALL_CONTEXT_WHOLE, line: lineOf(node) });
				const named = namedBindings !== undefined && ts.isNamedImports(namedBindings) ? namedBindings.elements.filter((element) => !element.isTypeOnly) : [];
				for (const element of named) {
					const imported = (element.propertyName ?? element.name).text;
					if (isPrimitive(imported) && !allowed[imported].includes(file)) found.push({ file, finding: `${IMPORTS_CALL_PRIMITIVE}: ${imported}`, line: lineOf(element) });
				}
			} else if (ts.isExportDeclaration(node) && isCallContext(node.moduleSpecifier)) {
				found.push({ file, finding: RE_EXPORTS_CALL_CONTEXT, line: lineOf(node) });
			} else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && isCallContext(node.arguments[0])) {
				found.push({ file, finding: IMPORTS_CALL_CONTEXT_WHOLE, line: lineOf(node) });
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	});
}

/** Each route mount, `.app` access, or `new Hono(...)` construction outside `allowedFiles`. */
export function routeSurfaceFindings(sources: TSources, allowedFiles: readonly string[]): TFound[] {
	const allowed = new Set(allowedFiles);
	return [...sources]
		.filter(([file]) => !allowed.has(file))
		.flatMap(([file, source]) => {
			const found: TFound[] = [];
			const visit = (node: ts.Node): void => {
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
				ts.forEachChild(node, visit);
			};
			visit(source);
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
		const visitMutations = (node: ts.Node): void => {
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
			ts.forEachChild(node, visitMutations);
		};
		visitMutations(source);
		if (!allowed.has(file)) {
			const visitReads = (node: ts.Node): void => {
				if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && PROCESS_MODULES.has(node.moduleSpecifier.text)) {
					const clause = node.importClause;
					if (clause !== undefined && !clause.isTypeOnly && clause.namedBindings !== undefined) {
						const importsNamespace = ts.isNamespaceImport(clause.namedBindings);
						const importsEnv = ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.some((el) => !el.isTypeOnly && (el.propertyName ?? el.name).text === "env");
						if (importsNamespace || importsEnv) found.push({ file, finding: READS_PROCESS_ENV, line: lineOf(node) });
					}
				} else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && !mutatedEnvNodes.has(node) && asProcessEnvNode(node) === node) {
					found.push({ file, finding: READS_PROCESS_ENV, line: lineOf(node) });
				}
				ts.forEachChild(node, visitReads);
			};
			visitReads(source);
		}
		return found;
	});
}
