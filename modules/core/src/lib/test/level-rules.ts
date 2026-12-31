/**
 * The access levels a repository's source writes as text in place of the constants `access-levels.ts` declares, read through the TypeScript parser.
 *
 * The invariant: a line states a level only through `Access` or `AccessQuery`, so a level is named in one place, and a change of its name changes one line.
 * The rule refuses each text that is a level's word alone, or a list of them that commas join, wherever it stands: a value, an argument, a member of an enum, a literal type. Where the same
 * word is a term of another vocabulary, such as a directive of an HTTP cache or the kind of a key, the line names that vocabulary's constant from the module that declares it. The rule reads
 * such a declaration by its form, and keeps no list of them: the word is the value of a property of an object that a module declares `as const` at its top level. Within a longer text the rule reads the level of a read or a write action, the value of a qualifier that states a level, and the value of the
 * level's field.
 *
 * A second invariant: a read or a write action states private or public alone. `readAction` and `writeAction` take no other level, and the rule refuses a text that puts `opened` after an action's
 * prefix, since a record is opened by a write at public of a record that was private, and every reader of public records reads it.
 */
import * as ts from "../adapters/typescript-source.js";
import { Access, AccessLevelSchema, VISIBILITIES } from "../domains/access-levels.js";
import { readAction, writeAction } from "../domains/actions.js";
import { LinkRelations } from "../domains/link-relations.js";
import { QUALIFIER } from "../domains/qualifiers.js";
import type { TFound } from "./baseline.js";
import { lineOf, nodesOf, type TSources } from "./repository-files.js";

export const WRITES_A_LEVEL = "writes an access level as a text, in place of the constant access-levels.ts declares for it";
export const ACTS_AT_OPENED = `states a read or a write action at ${Access.opened}, where an action states ${VISIBILITIES.join(" or ")}: build it with readAction or writeAction`;

/** The module that declares each level's constant, whose literals are the constants' values. */
const DECLARES_LEVELS = /(?:^|\/)lib\/domains\/access-levels\.ts$/;
const LEVEL = `(?:${AccessLevelSchema.options.join("|")})`;
/** A text that is a level's word alone, or a list of them that commas join. */
const LEVEL_LIST = new RegExp(`^${LEVEL}(?:, ?${LEVEL})*$`);
/** What begins an action that states a level: the read's and the write's prefix. */
const ACTION_PREFIXES = [readAction, writeAction].map((action) => action(Access.public).slice(0, -Access.public.length));
/** The phrases of the qualifiers whose value is a level. */
const LEVEL_PHRASES = [QUALIFIER.readingAt.phrase, QUALIFIER.atAccess.phrase].map((phrase) => `${phrase} `);
/** A level stated within a longer text: after an action's prefix, after a qualifier's phrase, or as the value of the level's field in a text of JSON or of a query. */
const STATED_WITHIN = new RegExp(
	`(?<before>\\b(?:${[...ACTION_PREFIXES, ...LEVEL_PHRASES].map(RegExp.escape).join("|")})|\\b${LinkRelations.ACCESS_LEVEL.rel}[^\\w$]{1,6})(?<level>${LEVEL})\\b`,
	"g",
);

/** A level a source writes as text: the node that writes it, and where in the node's own text each level's word begins. A node that is the word alone states `whole`. */
export type TLevelText = { readonly node: ts.Node; readonly level: string } & ({ readonly whole: true } | { readonly whole: false; readonly at: number });

/** Whether a literal is a module specifier, which the language states. */
const statedByTheLanguage = ({ parent }: ts.Node): boolean => ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent);

/** Whether a literal is a term in the declaration of a vocabulary's constants: the value of a property of an object that a module declares `as const` at its top level. */
// X-DECISION: the module that declares another vocabulary's term writes the word once, so the rule permits that one form and no named site. A level stated through such a constant isn't
// a level's constant, and the types of `Access` don't tell the two apart; the rename of the levels to words that no other vocabulary uses ends the overlap.
function declaresATerm({ parent }: ts.Node): boolean {
	if (!ts.isPropertyAssignment(parent) || !ts.isObjectLiteralExpression(parent.parent)) return false;
	const cast = parent.parent.parent;
	if (!ts.isAsExpression(cast) || !ts.isConstTypeReference(cast.type) || !ts.isVariableDeclaration(cast.parent)) return false;
	return ts.isVariableStatement(cast.parent.parent.parent) && ts.isSourceFile(cast.parent.parent.parent.parent);
}

/** Each level a source writes as text. */
export function levelTextsOf(source: ts.SourceFile): TLevelText[] {
	const found: TLevelText[] = [];
	for (const node of nodesOf(source)) {
		const whole = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
		const chunk = whole || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
		if (!chunk || statedByTheLanguage(node)) continue;
		if (whole && LEVEL_LIST.test(node.text)) {
			if (declaresATerm(node)) continue;
			found.push({ node, level: node.text, whole: true });
			continue;
		}
		for (const match of node.getText().matchAll(STATED_WITHIN)) {
			const { before = "", level = "" } = match.groups ?? {};
			found.push({ node, level, whole: false, at: match.index + before.length });
		}
	}
	return found;
}

/** The constant of `opened`, as a source writes it. */
const OPENED_CONSTANTS: ReadonlySet<string> = new Set(["Access", "AccessQuery"].map((levels) => `${levels}.${Access.opened}`));
/** The texts of a template that end with an action's prefix and are followed by the constant of `opened`. */
const actionsAtOpened = (source: ts.SourceFile): ts.Node[] =>
	nodesOf(source).filter(
		(node) =>
			(ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) && ACTION_PREFIXES.some((prefix) => node.text.endsWith(prefix)) && OPENED_CONSTANTS.has(followingExpression(node)),
	);
/** The text of the expression that follows a template's head or middle. */
function followingExpression(chunk: ts.Node): string {
	const template = ts.isTemplateHead(chunk) ? chunk.parent : chunk.parent.parent;
	if (!ts.isTemplateExpression(template)) return "";
	const spans = template.templateSpans;
	return spans[ts.isTemplateHead(chunk) ? 0 : spans.findIndex((span) => span.literal === chunk) + 1]?.expression.getText() ?? "";
}

/** Each level a source writes as text, apart from `access-levels.ts`, which declares the constants, and each action a source states at `opened`. */
export function levelTextFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) =>
		DECLARES_LEVELS.test(file)
			? []
			: [
					...levelTextsOf(source).map(({ node, level }): TFound => ({ file, finding: `${WRITES_A_LEVEL}: ${level}`, line: lineOf(node) })),
					...actionsAtOpened(source).map((node): TFound => ({ file, finding: ACTS_AT_OPENED, line: lineOf(node) })),
				],
	);
}
