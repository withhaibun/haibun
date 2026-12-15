/**
 * The string literals a repository's source writes in place of a constant, read through the TypeScript parser.
 *
 * A compact IRI (`prefix:name`) of a vocabulary that `vocabularies.ts` declares is named through a constant that module
 * declares for it, so each IRI is written once for every module that names it.
 *
 * A module specifier, a literal type and the name of a type that `typeof` returns aren't such literals: the language states
 * each of them.
 */
import ts from "typescript";
import { COINED_IRI_ROOTS } from "../domains/vocabularies.js";
import * as VOCABULARY from "../domains/vocabularies.js";
import { LinkRelations } from "../domains/link-relations.js";
import type { TFound } from "./baseline.js";
import { lineOf, type TSources } from "./repository-files.js";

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
	const visit = (node: ts.Node): void => {
		if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !statedByTheLanguage(node)) found.push({ text: node.text, line: lineOf(node) });
		else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push({ text: node.text, line: lineOf(node) });
		ts.forEachChild(node, visit);
	};
	visit(source);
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
		const visit = (node: ts.Node): void => {
			if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
				const key = hierarchicalRel(node.initializer);
				if (key !== undefined) aliases.set(node.name.text, key);
			}
			const equality =
				ts.isBinaryExpression(node) &&
				(node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken || node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken);
			const key = equality ? (relationOf(node.left) ?? relationOf(node.right)) : ts.isCaseClause(node) ? relationOf(node.expression) : undefined;
			if (key !== undefined) found.push({ file, finding: `${TESTS_ONE_RELATION}: ${key}`, line: lineOf(node) });
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	});
}
