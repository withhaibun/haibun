/**
 * The access levels a repository's source writes as text in place of the constants `access-levels.ts` declares, read through the TypeScript parser.
 *
 * The invariant: a line states a level only through `Access` or `AccessQuery`, so a level is named in one place, and a change of its name changes one line.
 * The rule refuses each text that is a level's word alone, or a list of them that commas join, wherever it stands: a value, an argument, a member of an enum, a literal type. Within a longer text the
 * rule reads the level of a read or a write action, the value of a qualifier that states a level, and the value of the level's field. It refuses an earlier name of a level there too, since no code
 * reads one. An earlier name alone is a term of another vocabulary, such as a directive of an HTTP cache or the kind of a key.
 *
 * A second invariant: a read or a write action states confidential or unrestricted alone. `readAction` and `writeAction` take no other level, and the rule refuses a text that puts `disclosed` after an action's
 * prefix, since a record is disclosed by a write at unrestricted of a record that was confidential, and every reader of unrestricted records reads it.
 *
 * A third invariant: a line compares a level with confidential, and not with unrestricted. Everyone reads a disclosed record as they read an unrestricted one, so a comparison with unrestricted alone treats a
 * disclosed record as one that not everyone reads. A test compares the levels it wrote, so the rule doesn't read one.
 */
import * as ts from "../adapters/typescript-source.js";
import { Access, type AccessLevel, AccessLevelSchema, VISIBILITIES } from "../domains/access-levels.js";
import { readAction, writeAction } from "../domains/actions.js";
import { LinkRelations } from "../domains/link-relations.js";
import { QUALIFIER } from "../domains/qualifiers.js";
import { EARLIER_LEVELS } from "../records/updates/access-level-names.js";
import type { TFound } from "./baseline.js";
import { lineOf, nodesOf, type TSources } from "./repository-files.js";

export const WRITES_A_LEVEL = "writes an access level as a text, in place of the constant access-levels.ts declares for it";
export const ACTS_AT_DISCLOSED = `states a read or a write action at ${Access.disclosed}, where an action states ${VISIBILITIES.join(" or ")}: build it with readAction or writeAction`;
export const COMPARES_WITH_UNRESTRICTED = `compares a level with ${Access.unrestricted}, which a ${Access.disclosed} record isn't, though everyone reads both: compare it with ${Access.confidential}, or read visibilityOf`;

/** The module that declares each level's constant, whose literals are the constants' values. */
const DECLARES_LEVELS = /(?:^|\/)lib\/domains\/access-levels\.ts$/;
/** A test, a suite that tests share, or what stands in for a party in one. */
export const OF_A_TEST = /\.test(?:-fake)?\.ts$|\/test\/|(?:^|\/)tests[^/]*\//;
const LEVEL = `(?:${AccessLevelSchema.options.join("|")})`;
/** A text that is a level's word alone, or a list of them that commas join. */
const LEVEL_LIST = new RegExp(`^${LEVEL}(?:, ?${LEVEL})*$`);
/** What begins an action that states a level: the read's and the write's prefix. */
const ACTION_PREFIXES = [readAction, writeAction].map((action) => action(Access.unrestricted).slice(0, -Access.unrestricted.length));
/** The phrases of the qualifiers whose value is a level. */
const LEVEL_PHRASES = [QUALIFIER.readingAt.phrase, QUALIFIER.atAccess.phrase].map((phrase) => `${phrase} `);
/** A level's word, or the name that a level had. */
const NAMED = `(?:${[...AccessLevelSchema.options, ...Object.values(EARLIER_LEVELS)].join("|")})`;
/** A level stated within a longer text: after an action's prefix, after a qualifier's phrase, as a class or an attribute's value that a style or markup states, or as the value of the level's field in a text of JSON or of a query. */
const STATED_WITHIN = new RegExp(
	`(?<before>\\b(?:${[...ACTION_PREFIXES, ...LEVEL_PHRASES].map(RegExp.escape).join("|")})|\\b${LinkRelations.ACCESS_LEVEL.rel}[^\\w$]{1,6}|[\\w-]=\\\\?["'])(?<level>${NAMED})\\b|(?<dot>(?<!\\bAccess(?:Query)?)\\.)(?<class>${NAMED})(?=\\s*[{,:])`,
	"g",
);

/** A level a source writes as text: the node that writes it, and where in the node's own text each level's word begins. A node that is the word alone states `whole`. */
export type TLevelText = { readonly node: ts.Node; readonly level: string } & ({ readonly whole: true } | { readonly whole: false; readonly at: number });

/** Whether a literal is a module specifier, which the language states. */
const statedByTheLanguage = ({ parent }: ts.Node): boolean => ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent);

/** Each level a source writes as text. */
export function levelTextsOf(source: ts.SourceFile): TLevelText[] {
	const found: TLevelText[] = [];
	for (const node of nodesOf(source)) {
		const whole = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
		const chunk = whole || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
		if (!chunk || statedByTheLanguage(node)) continue;
		if (whole && LEVEL_LIST.test(node.text)) {
			found.push({ node, level: node.text, whole: true });
			continue;
		}
		for (const match of node.getText().matchAll(STATED_WITHIN)) {
			const { dot = "", before = dot, class: named = "", level = named } = match.groups ?? {};
			found.push({ node, level, whole: false, at: match.index + before.length });
		}
	}
	return found;
}

/** The constants of `level`, as a source writes them. */
const constantsOf = (level: AccessLevel): ReadonlySet<string> => new Set(["Access", "AccessQuery"].map((levels) => `${levels}.${level}`));
const [DISCLOSED_CONSTANTS, UNRESTRICTED_CONSTANTS] = [constantsOf(Access.disclosed), constantsOf(Access.unrestricted)];
/** The texts of a template that end with an action's prefix and are followed by the constant of `disclosed`. */
const actionsAtDisclosed = (source: ts.SourceFile): ts.Node[] =>
	nodesOf(source).filter(
		(node) =>
			(ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) && ACTION_PREFIXES.some((prefix) => node.text.endsWith(prefix)) && DISCLOSED_CONSTANTS.has(followingExpression(node)),
	);
/** The text of the expression that follows a template's head or middle. */
function followingExpression(chunk: ts.Node): string {
	const template = ts.isTemplateHead(chunk) ? chunk.parent : chunk.parent.parent;
	if (!ts.isTemplateExpression(template)) return "";
	const spans = template.templateSpans;
	return spans[ts.isTemplateHead(chunk) ? 0 : spans.findIndex((span) => span.literal === chunk) + 1]?.expression.getText() ?? "";
}

/** The comparisons of a source with the constant of `unrestricted`. */
const comparedWithUnrestricted = (source: ts.SourceFile): ts.Node[] =>
	nodesOf(source).filter(
		(node) =>
			ts.isBinaryExpression(node) &&
			[ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind) &&
			[node.left, node.right].some((side) => UNRESTRICTED_CONSTANTS.has(side.getText())),
	);

/** Each level a source writes as text, apart from `access-levels.ts`, which declares the constants, each action a source states at `disclosed`, and each comparison with `unrestricted`. */
export function levelTextFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		DECLARES_LEVELS.test(file)
			? []
			: [
					...levelTextsOf(source).map(({ node, level }): TFound => ({ file, finding: `${WRITES_A_LEVEL}: ${level}`, line: lineOf(node) })),
					...actionsAtDisclosed(source).map((node): TFound => ({ file, finding: ACTS_AT_DISCLOSED, line: lineOf(node) })),
					...(OF_A_TEST.test(file) ? [] : comparedWithUnrestricted(source)).map((node): TFound => ({ file, finding: COMPARES_WITH_UNRESTRICTED, line: lineOf(node) })),
				],
	);
}
