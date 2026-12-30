/**
 * The access levels a repository's source writes as text in place of the constants `access-levels.ts` declares, read through the TypeScript parser.
 *
 * The invariant: a line states a level only through `Access` or `AccessQuery`, so a level is named in one place, and a change of its name changes one line.
 * The rule reads the positions that state a level, and not each use of a level's word, since "private key" and an event named `opened` aren't levels:
 * the value of a field, a variable or a parameter that a level names, a value compared with one, an argument of a function whose parameter is a level, and,
 * within a longer text, the level of a read or a write action, the value of a qualifier that states a level, and the value of the level's field.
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
const LEVELS: ReadonlySet<string> = new Set(AccessLevelSchema.options);
const LEVEL = `(?:${AccessLevelSchema.options.join("|")})`;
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

/** Whether a literal is a module specifier or a literal type, which the language states. */
const statedByTheLanguage = ({ parent }: ts.Node): boolean =>
	ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isLiteralTypeNode(parent) || ts.isExternalModuleReference(parent);

/** The name a property or a member states, where it is an identifier or a text. */
const nameOf = (name: ts.Node | undefined): string | undefined => (name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined);

/** A name that states a level: the level's field, a limit, and each field a step or a record states a level in. */
const NAMES_A_LEVEL = new RegExp(`(?:^(?:${LinkRelations.ACCESS_LEVEL.rel}|access|readsAt|readsRecordsAt|argumentsAt|servedAt|notesAt|readingAt|unheld)$|levels?$|ceiling$)`, "i");
/** A type that is a level. */
const LEVEL_TYPE = /\b(?:AccessLevel|AccessQueryLevel|AccessCeiling|Visibility)\b/;
/** The name an expression ends with, as `accessLevel` for `record.accessLevel`. */
const lastNameOf = (node: ts.Node): string | undefined => (ts.isPropertyAccessExpression(node) ? node.name.text : nameOf(node));
/** A declaration that binds a value to a name, with a type where it states one. */
const isNamedHolder = (node: ts.Node): node is ts.PropertyAssignment | ts.PropertyDeclaration | ts.VariableDeclaration | ts.ParameterDeclaration =>
	ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node) || ts.isParameterDeclaration(node);
const statesALevel = (name: ts.Node | undefined, type?: ts.Node): boolean => NAMES_A_LEVEL.test(nameOf(name) ?? "") || (type !== undefined && LEVEL_TYPE.test(type.getText()));

/** The functions a source declares that take a level, each by its name with the places of its level parameters. A function another source declares isn't read: where its parameter's type
 *  is a level, the compiler refuses a text that isn't one. */
function levelParameters(source: ts.SourceFile): ReadonlyMap<string, ReadonlySet<number>> {
	const found = new Map<string, Set<number>>();
	for (const node of nodesOf(source)) {
		const named = ts.isVariableDeclaration(node) && node.initializer !== undefined && ts.isArrowFunction(node.initializer);
		const declared = named ? node.initializer : ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) ? node : undefined;
		const name = nameOf(named || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) ? node.name : undefined);
		if (declared === undefined || !ts.isFunctionLike(declared) || name === undefined) continue;
		const places = declared.parameters.flatMap((parameter, place) => (statesALevel(parameter.name, parameter.type) ? [place] : []));
		if (places.length > 0) found.set(name, new Set([...(found.get(name) ?? []), ...places]));
	}
	return found;
}

/** Whether a literal that is a level's word alone stands where a level is stated. */
function inLevelPosition(node: ts.Node, takesLevel: ReadonlyMap<string, ReadonlySet<number>>): boolean {
	let held = node;
	while (
		ts.isArrayLiteralExpression(held.parent) ||
		ts.isAsExpression(held.parent) ||
		ts.isParenthesizedExpression(held.parent) ||
		ts.isSatisfiesExpression(held.parent) ||
		(ts.isConditionalExpression(held.parent) && held.parent.condition !== held)
	)
		held = held.parent;
	const holder = held.parent;
	if (isNamedHolder(holder)) return holder.name !== node && statesALevel(holder.name, ts.isPropertyAssignment(holder) ? undefined : holder.type);
	if (ts.isBinaryExpression(holder)) return NAMES_A_LEVEL.test(lastNameOf(holder.left === held ? holder.right : holder.left) ?? "");
	if (!ts.isCallExpression(holder)) return false;
	return takesLevel.get(lastNameOf(holder.expression) ?? "")?.has(holder.arguments.indexOf(held as ts.Expression)) === true;
}

/** Each level a source writes as text. */
export function levelTextsOf(source: ts.SourceFile): TLevelText[] {
	const takesLevel = levelParameters(source);
	const found: TLevelText[] = [];
	for (const node of nodesOf(source)) {
		const whole = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
		const chunk = whole || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
		if (!chunk || statedByTheLanguage(node)) continue;
		if (whole && LEVELS.has(node.text)) {
			if (inLevelPosition(node, takesLevel)) found.push({ node, level: node.text, whole: true });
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
