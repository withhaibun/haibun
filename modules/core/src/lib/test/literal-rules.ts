/**
 * The string literals a repository's source writes in place of a constant, read through the TypeScript parser.
 *
 * A compact IRI (`prefix:name`) of a vocabulary that `vocabularies.ts` declares is named through a constant that module
 * declares for it, so each IRI is written once for every module that names it. A symbol is named through its entry in a table of
 * symbols (`domains/symbols.ts`), which states its glyph, its word and its meaning once.
 *
 * A module specifier, a literal type and the name of a type that `typeof` returns aren't such literals: the language states
 * each of them.
 */
import * as ts from "../adapters/typescript-source.js";
import { COINED_IRI_ROOTS } from "../domains/vocabularies.js";
import * as VOCABULARY from "../domains/vocabularies.js";
import { LinkRelations } from "../domains/link-relations.js";
import { SYMBOLS, type TSymbol } from "../domains/symbols.js";
import { VOCABULARY_ENTRIES } from "../domains/vocabulary-registry.js";
import type { TFound } from "./baseline.js";
import { lineOf, nodesOf, type TSources } from "./repository-files.js";
import { isView } from "./view-rules.js";

/** The module that declares each compact IRI's constant, whose literals are the constants' values. */
const VOCABULARIES = /(?:^|\/)lib\/domains\/vocabularies\.ts$/;
/** The prefixes whose compact IRIs a string's spelling doesn't distinguish from other strings. A DID begins `did:`, as a term of
 *  the DID vocabulary does, so a DID's method, such as `did:web`, reads as a compact IRI: a literal of such a prefix is a compact
 *  IRI where it is the value of a constant `vocabularies.ts` declares. */
const UNREADABLE_PREFIXES: ReadonlySet<string> = new Set(["did"]);
/** haibun's own prefix, which names the terms haibun coins and which `NAMESPACE` doesn't bind. */
const HAIBUN_PREFIX = VOCABULARY.HBN_PREFIX.slice(0, -1);
/** A literal written as a compact IRI of a prefix whose spelling distinguishes it, haibun's included. */
const COMPACT_IRI = new RegExp(`^(?:${[...Object.keys(VOCABULARY.NAMESPACE).filter((prefix) => !UNREADABLE_PREFIXES.has(prefix)), HAIBUN_PREFIX].join("|")}):[A-Za-z][\\w-]*$`);
/** The compact IRIs `vocabularies.ts` declares a constant for: each string constant it exports that a prefix it declares begins. */
const PREFIXED = new RegExp(`^(?:${[...Object.keys(VOCABULARY.NAMESPACE), HAIBUN_PREFIX].join("|")}):[A-Za-z]`);
const DECLARED: ReadonlySet<string> = new Set(Object.values<unknown>(VOCABULARY).filter((value): value is string => typeof value === "string" && PREFIXED.test(value)));
/** Whether a literal is a compact IRI that `vocabularies.ts` declares a constant for, or one of a prefix it declares. */
const isCompactIri = (text: string): boolean => COMPACT_IRI.test(text) || DECLARED.has(text);
/** The names of the types `typeof` returns, which a comparison with it writes as the language states them. */
const TYPEOF_NAMES: ReadonlySet<string> = new Set(["string", "number", "boolean", "function", "object", "undefined", "bigint", "symbol"]);

export const WRITES_COMPACT_IRI = "writes a compact IRI that vocabularies.ts declares a constant for";
export const WRITES_COINED_IRI = "writes an IRI under a namespace that vocabularies.ts declares, in place of the constant that names it";

/** A string literal of a source, at its line. */
type TLiteral = { readonly text: string; readonly line: number };

/** Whether a literal is a module specifier, a literal type, or the name of a type that `typeof` returns in a comparison. */
function statedByTheLanguage(node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral): boolean {
	const { parent } = node;
	if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent) || ts.isLiteralTypeNode(parent)) return true;
	if (ts.isModuleDeclaration(parent) || ts.isImportTypeNode(parent.parent)) return true;
	if (ts.isCallExpression(parent) && (parent.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(parent.expression) && parent.expression.text === "require")))
		return true;
	if (ts.isBinaryExpression(parent) && TYPEOF_NAMES.has(node.text)) return ts.isTypeOfExpression(parent.left) || ts.isTypeOfExpression(parent.right);
	return false;
}

/** The literals of each source read, which each rule reads of the same sources. */
const LITERALS = new WeakMap<ts.SourceFile, TLiteral[]>();

/** The string literals of a source that the language doesn't state, read once for each source. */
function literalsOf(source: ts.SourceFile): TLiteral[] {
	const read = LITERALS.get(source);
	if (read !== undefined) return read;
	const found: TLiteral[] = [];
	for (const node of nodesOf(source)) {
		if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !statedByTheLanguage(node)) found.push({ text: node.text, line: lineOf(node) });
		else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push({ text: node.text, line: lineOf(node) });
	}
	LITERALS.set(source, found);
	return found;
}

/** Each compact IRI a source writes as a literal, apart from `vocabularies.ts`, which declares their constants. */
export function compactIriFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		VOCABULARIES.test(file) ? [] : literalsOf(source).flatMap(({ text, line }) => (isCompactIri(text) ? [{ file, finding: `${WRITES_COMPACT_IRI}: ${text}`, line }] : [])),
	);
}

/** Each literal a source writes under a namespace `vocabularies.ts` declares, an absolute IRI or URN, apart from `vocabularies.ts`,
 *  which declares them. A term is written once, and a module names it through its constant. */
export function coinedIriFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		VOCABULARIES.test(file)
			? []
			: literalsOf(source).flatMap(({ text, line }) => (COINED_IRI_ROOTS.some((root) => text.startsWith(root)) ? [{ file, finding: `${WRITES_COINED_IRI}: ${text}`, line }] : [])),
	);
}

export const WRITES_AN_OUTSIDE_ADDRESS =
	"writes an address on another host as something to load, and an instance reaches another host only where its operator or a person states it";
/** Each module that declares the hosts an operator's setting selects, such as a model provider's. */
const SELECTED_HOSTS = /(?:^|\/)domains\/hosts\.ts$/;
/** An address a literal states as what is loaded: the literal itself, or the source of an element, a style or an import the literal writes. An address
 *  within prose, as a message links its documentation, isn't one. */
const LOADED_ADDRESS = /(?:^|\burl\(\s*["']?|\bsrc=\\?["']?|@import\s+["'])(?<address>(?:https?|wss?):\/\/(?<host>[^\s/?#"'`)\\:]+))/g;
/** The hosts of the published specifications and projects whose addresses name something and aren't loaded, beside the vocabularies' own. */
const NAMING_HOSTS: ReadonlySet<string> = new Set([
	...[...Object.values(VOCABULARY.NAMESPACE), ...VOCABULARY_ENTRIES.map(({ source }) => source)].map((iri) => new URL(iri).host),
	"json-schema.org",
	"tools.ietf.org",
	"spec.commonmark.org",
	"www.iana.org",
	"w3c.github.io",
	"w3c-cg.github.io",
	"www.dublincore.org",
	"w3c-ccg.github.io",
	"www.sitemaps.org",
]);
/** An IRI that ends at its fragment's sign names a vocabulary: a request doesn't carry a fragment, so an address isn't written so. */
const NAMESPACE_IRI = /#$/;
/** A name that resolves to no host of another site: a loopback name, and each name RFC 2606 and RFC 6761 reserve. */
const RESERVED_HOST = /^(?:localhost|127\.\d+\.\d+\.\d+|\[.*|0\.0\.0\.0|(?:.*\.)?(?:example|invalid|test|localhost|example\.(?:com|org|net)))$/;

/** Each address on another host that a source, or a built bundle read as one, states as something to load. */
export function outsideAddressFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		SELECTED_HOSTS.test(file)
			? []
			: literalsOf(source).flatMap(({ text, line }) =>
					[...text.matchAll(LOADED_ADDRESS)].flatMap(({ groups }) => {
						const { address = "", host = "" } = groups ?? {};
						return NAMING_HOSTS.has(host) || RESERVED_HOST.test(host) || NAMESPACE_IRI.test(text) ? [] : [{ file, finding: `${WRITES_AN_OUTSIDE_ADDRESS}: ${address}`, line }];
					}),
				),
	);
}

/** Each address on another host that a build's scripts state as something to load, from the text of each output by its path. */
export const builtAddressFindings = (outputs: Readonly<Record<string, string>>): TFound[] =>
	outsideAddressFindings(
		new Map(
			Object.entries(outputs)
				.filter(([path]) => path.endsWith(".js"))
				.map(([path, text]) => [path, ts.parseSource(path, text)]),
		),
	);

export const WRITES_A_MARK = "writes a symbol in place of the entry of a symbol table that states it";
/** The tables of symbols: core's, and the table each module or repository states its own in, beside it. */
export const SYMBOL_TABLE = /(?:^|\/)domains\/symbols\.ts$/;
/** The symbols that every source reads from core's table, apart from a view, which reads each symbol from a table.
 *  C-DECISION: prose and notation write a bullet, a pilcrow, a question mark, an arrow, a multiplication sign, and the signs of logic and of
 *  approximation for themselves, so they aren't among them. */
const WRITTEN_BY_PROSE: readonly TSymbol[] = [
	SYMBOLS.unmarked,
	SYMBOLS.prose,
	SYMBOLS.unknown,
	SYMBOLS.leadsTo,
	SYMBOLS.comesFrom,
	SYMBOLS.times,
	SYMBOLS.nestedFailure,
	SYMBOLS.contradiction,
	SYMBOLS.assumed,
];
const MARKS: readonly string[] = Object.values<TSymbol>(SYMBOLS).flatMap((symbol) => (WRITTEN_BY_PROSE.includes(symbol) ? [] : [symbol.glyph]));
/** A character that draws rather than spells: an arrow, a mathematical or technical sign, a geometric shape, a dingbat, an emoji, and the signs a control shows. */
const DRAWN = /[\u2190-\u2BFF\u{1F000}-\u{1FAFF}\u00D7\u203A\uFF0B]\uFE0F?/gu;

/** Each literal of a source that writes a symbol, apart from the symbol tables: a mark of core's table anywhere, so the terminal, the page and a test show
 *  one set, and any drawn character in a view, whose source is under one of the roots `views` lists and isn't a test. */
export function markFindings(sources: TSources, views: readonly string[]): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		if (SYMBOL_TABLE.test(file)) return [];
		const drawsIn = (text: string): string[] => (isView(file, views) ? (text.match(DRAWN) ?? []) : MARKS.filter((mark) => text.includes(mark)));
		return literalsOf(source).flatMap(({ text, line }) => drawsIn(text).map((mark) => ({ file, finding: `${WRITES_A_MARK}: ${mark}`, line })));
	});
}

/** What a symbol whose glyph another symbol states does, and a symbol that doesn't name itself or state what it means. */
export const sharesAGlyph = (name: string, glyph: string, other: string): string => `${name} states the glyph ${glyph}, which ${other} states`;
export const statesNothing = (name: string, field: string): string => `${name} states an empty ${field}`;
/** What the variation selectors draw differently, which is one glyph. */
const VARIATION = /[\uFE0E\uFE0F]/g;

/** Each symbol of the tables among `sources` whose glyph an earlier symbol states, so one glyph states one thing in every surface, and each whose word or
 *  meaning is empty. */
export function symbolFindings(sources: TSources): TFound[] {
	const stated = new Map<string, string>();
	return [...sources].flatMap(([file, source]) => {
		if (!SYMBOL_TABLE.test(file)) return [];
		return nodesOf(source).flatMap((node): TFound[] => {
			if (!ts.isPropertyAssignment(node) || !ts.isObjectLiteralExpression(node.initializer)) return [];
			const fields = new Map(
				node.initializer.properties.flatMap((field) =>
					ts.isPropertyAssignment(field) && ts.isStringLiteralLike(field.initializer) ? [[field.name.getText(), field.initializer.text]] : [],
				),
			);
			const glyph = fields.get("glyph");
			if (glyph === undefined) return [];
			const name = node.name.getText();
			const drawn = glyph.replace(VARIATION, "");
			const other = stated.get(drawn);
			if (other === undefined) stated.set(drawn, name);
			const findings = [
				...(other === undefined ? [] : [sharesAGlyph(name, glyph, other)]),
				...[...fields].flatMap(([field, text]) => (text.trim() === "" ? [statesNothing(name, field)] : [])),
			];
			return findings.map((finding) => ({ file, finding, line: lineOf(node) }));
		});
	});
}

/** The keys of the `LinkRelations` entries in a hierarchy: each beneath another relation, and each another relation is beneath. */
const HIERARCHICAL: ReadonlySet<string> = (() => {
	const entries = Object.entries(LinkRelations).map(([key, relation]) => ({ key, rel: relation.rel, parent: (relation as { subPropertyOf?: string }).subPropertyOf }));
	const parents = new Set(entries.flatMap(({ parent }) => (parent === undefined ? [] : [parent])));
	return new Set(entries.flatMap(({ key, rel, parent }) => (parent !== undefined || parents.has(rel) ? [key] : [])));
})();

/** The name a source imports the relations under. */
const LINK_RELATIONS = "LinkRelations";

export const TESTS_ONE_RELATION = "tests one relation of a hierarchy by equality, which misses each relation declared beneath it";

/** The key of `LinkRelations.KEY.rel` where the entry is in a hierarchy. */
function hierarchicalRel(node: ts.Node): string | undefined {
	if (!ts.isPropertyAccessExpression(node) || node.name.text !== "rel" || !ts.isPropertyAccessExpression(node.expression)) return undefined;
	const { expression, name } = node.expression;
	return ts.isIdentifier(expression) && expression.text === LINK_RELATIONS && HIERARCHICAL.has(name.text) ? name.text : undefined;
}

/** Each equality test and each `case` of a source with a relation of a hierarchy, written as `LinkRelations.KEY.rel` or through a
 *  constant the source binds to it. A reader of a relation reads every relation beneath it through `isSubPropertyOf`. */
export function oneRelationFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		const aliases = new Map<string, string>();
		const found: TFound[] = [];
		const relationOf = (node: ts.Node): string | undefined => hierarchicalRel(node) ?? (ts.isIdentifier(node) ? aliases.get(node.text) : undefined);
		for (const node of nodesOf(source)) {
			if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
				const key = hierarchicalRel(node.initializer);
				if (key !== undefined) aliases.set(node.name.text, key);
			}
			const equality =
				ts.isBinaryExpression(node) &&
				(node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken || node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken);
			const key = equality ? (relationOf(node.left) ?? relationOf(node.right)) : ts.isCaseClause(node) ? relationOf(node.expression) : undefined;
			if (key !== undefined) found.push({ file, finding: `${TESTS_ONE_RELATION}: ${key}`, line: lineOf(node) });
		}
		return found;
	});
}

export const STATES_A_PORT = "states a port of its own, which another test or another checkout's instance may hold";
/** The name of a variable that holds a port. */
const NAMES_A_PORT = /port$/i;

/** Each variable of a test source that holds a port written as a number. A test that starts a server takes a port that is free, through `freePort`, so it
 *  doesn't fail where another process listens there, nor read that process in place of the server it started. */
export function statedPortFindings(tests: TSources): TFound[] {
	return [...tests].flatMap(([file, source]) => {
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			const port = ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && NAMES_A_PORT.test(node.name.text) ? node.initializer : undefined;
			if (port !== undefined && ts.isNumericLiteral(port)) found.push({ file, finding: `${STATES_A_PORT}: ${port.text}`, line: lineOf(node) });
		}
		return found;
	});
}

export const RETYPES_A_MESSAGE = "retypes a message the code under test produces, in place of the export that states it";
/** The matchers that test a thrown error's message. */
const THROW_MATCHERS: ReadonlySet<string> = new Set(["toThrow", "toThrowError"]);
/** The matchers that test a value against an expected text. */
const TEXT_MATCHERS: ReadonlySet<string> = new Set(["toBe", "toEqual", "toStrictEqual", "toContain", "toMatch"]);
/** The asymmetric matchers that test a text where it stands. */
const TEXT_ASYMMETRIC: ReadonlySet<string> = new Set(["stringContaining", "stringMatching"]);
/** The fields that hold an error's message. */
const MESSAGE_FIELDS: ReadonlySet<string> = new Set(["message", "errorMessage"]);
const EXPECT = "expect";
/** A matcher's name, as `toThrow`, which begins `to` and a capital. */
const MATCHER = /^to[A-Z]/;

/** A literal that states a text: a string, a template, or a regular expression. */
type TTextLiteral = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression | ts.RegularExpressionLiteral;
const isTextLiteral = (node: ts.Node | undefined): node is TTextLiteral =>
	node !== undefined && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node) || ts.isRegularExpressionLiteral(node));
/** The method a call names, as `toThrow` for `expect(f).rejects.toThrow(...)`. */
const methodOf = (call: ts.CallExpression): string | undefined => (ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : undefined);
/** The field a property names, where its name is an identifier or a string. */
const fieldOf = (node: ts.PropertyAssignment): string | undefined => (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : undefined);

/** The subject of the `expect(...)` a matcher's chain begins with, as `result.errorMessage` for `expect(result.errorMessage).not.toContain(...)`. */
function expectedSubject(matcher: ts.CallExpression): ts.Expression | undefined {
	let node: ts.Expression = matcher.expression;
	while (ts.isPropertyAccessExpression(node)) node = node.expression;
	return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === EXPECT ? node.arguments[0] : undefined;
}
/** Whether an expression reads a field that holds a message, as `result.errorMessage` or `error?.message`. */
const readsMessage = (node: ts.Expression | undefined): boolean => node !== undefined && ts.isPropertyAccessExpression(node) && MESSAGE_FIELDS.has(node.name.text);
/** Whether a node stands inside an argument of a matcher's call. */
function inMatcher(node: ts.Node): boolean {
	if (ts.isSourceFile(node)) return false;
	const { parent } = node;
	return (ts.isCallExpression(parent) && MATCHER.test(methodOf(parent) ?? "")) || inMatcher(parent);
}
/** The expected value of a message field in a matcher's argument: its literal, or the literal of `expect.stringContaining(...)` that stands for it. */
function fieldExpectation(node: ts.PropertyAssignment): TTextLiteral | undefined {
	if (!MESSAGE_FIELDS.has(fieldOf(node) ?? "") || !inMatcher(node)) return undefined;
	const value = node.initializer;
	if (isTextLiteral(value)) return value;
	const [text] = ts.isCallExpression(value) && TEXT_ASYMMETRIC.has(methodOf(value) ?? "") ? value.arguments : [];
	return isTextLiteral(text) ? text : undefined;
}
/** The literals a test source states as the message the code under test produces: a matcher of a thrown error's message, a matcher of
 *  a message field, and a message field of a matcher's argument. */
function expectedMessages(source: ts.SourceFile): Set<TTextLiteral> {
	const found = new Set<TTextLiteral>();
	for (const node of nodesOf(source)) {
		if (ts.isCallExpression(node)) {
			const method = methodOf(node) ?? "";
			const [expected] = node.arguments;
			const tests = THROW_MATCHERS.has(method) || (TEXT_MATCHERS.has(method) && readsMessage(expectedSubject(node)));
			if (tests && isTextLiteral(expected)) found.add(expected);
		} else if (ts.isPropertyAssignment(node)) {
			const expected = fieldExpectation(node);
			if (expected !== undefined) found.add(expected);
		}
	}
	return found;
}
/** The texts a source writes outside its expectations, a template with its substitutions as written. */
function writtenTexts(source: ts.SourceFile, expected: ReadonlySet<ts.Node>): string[] {
	const texts: string[] = [];
	const visit = (node: ts.Node): void => {
		if (expected.has(node)) return;
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) texts.push(node.text);
		else if (ts.isTemplateExpression(node)) texts.push(node.getText().slice(1, -1));
		ts.forEachChild(node, visit);
	};
	visit(source);
	return texts;
}
/** The pattern a literal states: a regular expression as written, without the flags that keep a position between tests, and a string or a template as its text, with each substitution read as any text. */
function patternOf(literal: TTextLiteral): RegExp {
	if (ts.isRegularExpressionLiteral(literal)) {
		const end = literal.text.lastIndexOf("/");
		return new RegExp(literal.text.slice(1, end), literal.text.slice(end + 1).replace(/[gy]/g, ""));
	}
	if (!ts.isTemplateExpression(literal)) return new RegExp(RegExp.escape(literal.text));
	return new RegExp([literal.head.text, ...literal.templateSpans.map((span) => span.literal.text)].map(RegExp.escape).join("[^]*"));
}

/** Each literal a test source states as a message the code under test produces. A message the test writes itself, such as the error a
 *  fake throws, is the test's own: a literal that some other text of the source matches is one. Every other message is read from the
 *  constant or the builder its module exports, so a message is written once, and a test reads the words the code throws. */
export function messageLiteralFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		const expected = expectedMessages(source);
		const texts = writtenTexts(source, expected);
		return [...expected]
			.filter((literal) => {
				const pattern = patternOf(literal);
				return !texts.some((text) => pattern.test(text));
			})
			.map((literal): TFound => ({ file, finding: `${RETYPES_A_MESSAGE}: ${literal.getText()}`, line: lineOf(literal) }));
	});
}

export const LINE_RETYPES_A_MESSAGE = "a line retypes a message the code produces, in place of the export that states it";
/** The fields of a line's variable that hold a message, as a step's record states its `error`. */
const LINE_MESSAGE_FIELDS = [...MESSAGE_FIELDS, "error"].join("|");
/** A line's statement that tests a message field of a variable against a text: `matches x.error with "…"`, whose text is a glob, or
 *  `variable x.error contains "…"` and `variable x.error is "…"`. Its group is the text as written. */
const MESSAGE_STATEMENT = new RegExp(
	`(?:matches \\S+\\.(?:${LINE_MESSAGE_FIELDS}) with|variable \\S+\\.(?:${LINE_MESSAGE_FIELDS}) (?:contains|is)) \\\\?"((?:[^"\\\\]|\\\\[^"])*)`,
	"g",
);
/** A glob's wildcard, or a template's substitution, each of which stands for any text. */
const ANY_TEXT = /\*|\$\{[^}]*\}/g;
/** Whether a line's written text states words of its own, outside its wildcards and substitutions. */
const statesWords = (written: string): boolean => /[A-Za-z]/.test(written.replace(ANY_TEXT, ""));
/** The pattern a line's written text states: its words, with each wildcard and substitution read as any text. */
const globPattern = (written: string): RegExp => new RegExp(written.split(ANY_TEXT).map(RegExp.escape).join("[^]*"));
/** What a line's text holds in place of each substitution of its template, which a wildcard reads as any text. */
const SUBSTITUTED = "${}";
/** Each string and template a source writes, a template with each substitution as `SUBSTITUTED`, with the node that writes it. */
function writtenLines(source: ts.SourceFile): Array<{ node: ts.Node; text: string }> {
	const written: Array<{ node: ts.Node; text: string }> = [];
	for (const node of nodesOf(source)) {
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) written.push({ node, text: node.text });
		else if (ts.isTemplateExpression(node)) written.push({ node, text: [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(SUBSTITUTED) });
	}
	return written;
}

/** Each line a source writes that tests a message field against words it writes itself, as a feature's `matches step.error with "*refused*"`.
 *  A message the source writes elsewhere is its own: a text that some other text of the source matches is one. Every other message is read
 *  from the constant or the builder its module exports, so a line reads the words the code states, and a reworded message changes the line. */
export function lineMessageFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) => {
		const written = writtenLines(source);
		return written.flatMap(({ node, text }) =>
			[...text.matchAll(MESSAGE_STATEMENT)]
				.map(([, expected]) => expected ?? "")
				.filter((expected) => statesWords(expected) && !written.some((other) => other.node !== node && globPattern(expected).test(other.text)))
				.map((expected): TFound => ({ file, finding: `${LINE_RETYPES_A_MESSAGE}: "${expected}"`, line: lineOf(node) })),
		);
	});
}
