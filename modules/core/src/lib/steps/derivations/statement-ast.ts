/**
 * A statement from a resolved line's values, and the canonical line a statement renders as (`astToLine`). A line parses to its
 * statement through the pattern of the step it resolves to, and the statement renders through the same pattern, so a line
 * renders as written where it states its values as the canonical line states them. A value of a statement's domain is a nested
 * statement, a value of a connective's domain is each statement it joins, a value of `whose`'s comparison is its
 * operator and the compared value, and an unquoted value of a value term's domain that states a sum, a difference or the value
 * after a variable is that value term.
 */
import { DOMAIN_FIELD_COMPARISON, DOMAIN_VALUE_TERM, takesOneStatement } from "../../domains/domains.js";
import { itemAt } from "../../domains/item-at.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { loosenessOf, LIST_CONNECTIVES, takenBy } from "../domains/connectives.js";
import { phraseParts } from "../domains/phrase.js";
import type { TStepComparison } from "../domains/stepper.js";
import {
	ARITHMETIC_SYMBOL,
	EXPR,
	isNumberText,
	NEXT_VALUE_WORDS,
	notComparison,
	valueTerm,
	WHOSE_OPERATOR,
	whoseComparison,
	whoseOperatorRefusal,
	type TComparisonOperator,
	type TExpr,
	type TFieldComparisonPhrase,
	type TStatementAst,
} from "../domains/statement-ast.js";
import { literalTerm, namedInterpolation, renderStepLine } from "./named-vars.js";

type TDomains = Readonly<Record<string, TRegisteredDomain>>;
/** Each statement the place `name` holds, whose text is `line`. */
export type THeldStatements = (name: string, line: string) => readonly TStatementAst[];
/** The pattern of the step that proves a functor. */
export type TPatternOf = (functor: string) => string;

/** Whether a value is a literal: quoted, or of a domain whose term is written as it stands, such as a variable's name. */
const isLiteral = (value: TStepValue, domains: TDomains): boolean => value.origin === Origin.quoted || domains[value.domain]?.written === true;

/** Each operator's phrase, as `whose` states it. */
const WHOSE_PHRASE = new Map<TComparisonOperator, TFieldComparisonPhrase>(Object.entries(WHOSE_OPERATOR).map(([phrase, operator]) => [operator, phrase as TFieldComparisonPhrase]));

/** The comparison `whose` states: its operator and the value it compares by, a literal where the line quotes it. */
function comparisonOf(written: string): TExpr {
	const compared = whoseComparison(written);
	if (compared === undefined) throw new Error(notComparison(written));
	return compared;
}

/** What a resolved line or a call states of its step: the predicate its step proves, the value of each placeholder, the options it
 *  states, and the comparison its step's pattern states, where it states one. */
export type TStated = { functor: string; values: Readonly<Record<string, TStepValue>> | undefined; options: readonly string[]; compares: TStepComparison | undefined };

/** The expression of a value the place `name` of domain `part` takes. */
function exprOf(name: string, value: TStepValue, part: string, domains: TDomains, held: THeldStatements): TExpr {
	if (takesOneStatement(part)) return { kind: EXPR.statement, statement: itemAt(held(name, value.term), 0) };
	if (LIST_CONNECTIVES.has(part)) return { kind: EXPR.statements, statements: [...held(name, value.term)] };
	if (part === DOMAIN_FIELD_COMPARISON) return comparisonOf(value.term);
	const computed = part === DOMAIN_VALUE_TERM && value.origin === Origin.defined ? valueTerm(value.term) : undefined;
	if (computed !== undefined) return computed;
	return { kind: isLiteral(value, domains) ? EXPR.literal : EXPR.term, text: value.term };
}

/** The refusal of a line of `pattern` that doesn't state a required placeholder `name`, which names the pattern and the placeholder. */
export const unstatedPlaceholderRefusal = (pattern: string, name: string): string =>
	`A line of the pattern \`${pattern}\` doesn't state {${name}}. State a value for {${name}} in the line.`;

/** The statement of a resolved line or of a call a transport built, named by the predicate its step proves, with each argument in
 *  its pattern's order and the options the line states. A placeholder of an optional group the line leaves out isn't an argument. The
 *  placeholder the step's pattern compares holds a comparison by the pattern's operator. `held` returns each statement a placeholder holds. */
export function astOfValues({ functor, values, options, compares }: TStated, pattern: string, domains: TDomains, held: THeldStatements): TStatementAst {
	return {
		functor,
		options: [...options],
		args: phraseParts(pattern).flatMap(({ name, domain, optional }) => {
			const value = values?.[name];
			if (value === undefined && optional) return [];
			if (value === undefined) throw new Error(unstatedPlaceholderRefusal(pattern, name));
			const expr = exprOf(name, value, domain, domains, held);
			return [{ name, expr: compares?.part === name ? { kind: EXPR.comparison, operator: compares.operator, value: expr } : expr }];
		}),
	};
}

/** An operator's phrase, as `whose` states it. Throws for an operator that `whose` doesn't state. */
function whosePhrase(operator: TComparisonOperator): TFieldComparisonPhrase {
	const phrase = WHOSE_PHRASE.get(operator);
	if (phrase === undefined) throw new Error(whoseOperatorRefusal(operator));
	return phrase;
}

/** The text an operand of a value term renders as: a number as written, other literal text quoted, and a term or a value term as it is. */
function operandLine(expr: TExpr, patternOf: TPatternOf, domains: TDomains): string {
	if (expr.kind === EXPR.literal) return isNumberText(expr.text) ? expr.text : literalTerm(expr.text, undefined);
	return exprLine(expr, undefined, patternOf, domains);
}

/** The line that states `lines` in a part of `domain`: the statements a connective joins with its words between them, or the one statement another part takes. */
export function joinedLine(lines: readonly string[], domain: string | undefined): string {
	const connective = domain === undefined ? undefined : LIST_CONNECTIVES.get(domain);
	return connective === undefined ? itemAt(lines, 0) : lines.join(connective.words);
}

/** The refusal of a statement that joins others, whose line is `line`, where a place takes a statement that holds together more tightly. */
export const joinedWithinRefusal = (line: string): string =>
	`\`${line}\` joins statements, and the statement that holds it takes one that doesn't, since a line has no parentheses. State it as a waypoint, and name the waypoint's outcome in its place.`;

/** The line of a statement a part of `domain` holds. Throws where the statement holds together more loosely than the part takes, since its line would read otherwise. */
function heldLine(statement: TStatementAst, domain: string | undefined, patternOf: TPatternOf, domains: TDomains): string {
	const line = astToLine(statement, patternOf, domains);
	const takes = domain === undefined ? undefined : takenBy(domain);
	if (takes !== undefined && loosenessOf(patternOf(statement.functor)) > takes) throw new Error(joinedWithinRefusal(line));
	return line;
}

/** The text an expression renders as for a part of `domain`: a literal of a domain that isn't written as it stands is quoted, a nested statement renders as its line,
 *  statements a connective joins as their lines with its words between them, a comparison renders through `whose`'s phrase for a field's comparison and as its value
 *  where the step's pattern states the operator, and every other term is stated as it is. */
export function exprLine(expr: TExpr, domain: string | undefined, patternOf: TPatternOf, domains: TDomains): string {
	if (expr.kind === EXPR.literal) return domain !== undefined && domains[domain]?.written === true ? expr.text : literalTerm(expr.text, domain);
	if (expr.kind === EXPR.term) return expr.text;
	if (expr.kind === EXPR.statement) return heldLine(expr.statement, domain, patternOf, domains);
	if (expr.kind === EXPR.statements)
		return joinedLine(
			expr.statements.map((one) => heldLine(one, domain, patternOf, domains)),
			domain,
		);
	if (expr.kind === EXPR.arithmetic) return `${operandLine(expr.left, patternOf, domains)} ${ARITHMETIC_SYMBOL[expr.operator]} ${operandLine(expr.right, patternOf, domains)}`;
	if (expr.kind === EXPR.next) return `${NEXT_VALUE_WORDS} ${operandLine(expr.value, patternOf, domains)}`;
	if (domain !== DOMAIN_FIELD_COMPARISON) return exprLine(expr.value, domain, patternOf, domains);
	return `${whosePhrase(expr.operator)} ${exprLine(expr.value, undefined, patternOf, domains)}`;
}

/** The canonical line a statement renders as, through the pattern of the step that proves its functor. */
export function astToLine(ast: TStatementAst, patternOf: TPatternOf, domains: TDomains): string {
	const pattern = patternOf(ast.functor);
	const parts = new Map(phraseParts(pattern).map(({ name, domain }) => [name, domain]));
	return renderStepLine(pattern, Object.fromEntries(ast.args.map(({ name, expr }) => [name, exprLine(expr, parts.get(name), patternOf, domains)])), ast.options);
}

/** The values a statement's arguments give the placeholders of `pattern`, so a step takes a statement's values without a parse of its
 *  line: a literal is the quoted term a line that quotes the value states, and each other expression is the term it renders as for its
 *  placeholder's domain, as a line writes it without quotes. The placeholder `compares` names takes the compared value, since the
 *  pattern states the operator. Throws for a placeholder the pattern doesn't name. */
export function valuesOf({ args }: TStatementAst, pattern: string, compares: TStepComparison | undefined, patternOf: TPatternOf, domains: TDomains): Record<string, TStepValue> {
	const { stepValuesMap } = namedInterpolation(pattern);
	const parts = new Map(phraseParts(pattern).map(({ name, domain }) => [name, domain]));
	return Object.fromEntries(
		args.map(({ name, expr }) => {
			const placeholder = stepValuesMap?.[name];
			if (placeholder === undefined) throw new Error(`the pattern \`${pattern}\` doesn't name {${name}}; state a value for each of its placeholders`);
			const stated = expr.kind === EXPR.comparison && compares?.part === name ? expr.value : expr;
			if (stated.kind === EXPR.literal) return [name, { ...placeholder, term: stated.text, origin: Origin.quoted }];
			return [name, { ...placeholder, term: exprLine(stated, parts.get(name), patternOf, domains), origin: Origin.defined }];
		}),
	);
}

/** Whether two expressions are the same. */
export function sameExpr(a: TExpr, b: TExpr): boolean {
	if (a.kind === EXPR.literal || a.kind === EXPR.term) return a.kind === b.kind && a.text === b.text;
	if (a.kind === EXPR.statement) return b.kind === EXPR.statement && sameStatement(a.statement, b.statement);
	if (a.kind === EXPR.statements)
		return b.kind === EXPR.statements && a.statements.length === b.statements.length && a.statements.every((one, at) => sameStatement(one, itemAt(b.statements, at)));
	if (a.kind === EXPR.arithmetic) return b.kind === EXPR.arithmetic && a.operator === b.operator && sameExpr(a.left, b.left) && sameExpr(a.right, b.right);
	if (a.kind === EXPR.next) return b.kind === EXPR.next && sameExpr(a.value, b.value);
	return b.kind === EXPR.comparison && a.operator === b.operator && sameExpr(a.value, b.value);
}

/** Whether two statements are the same: one functor, the same options, and the same expression for each argument in order. */
export function sameStatement(a: TStatementAst, b: TStatementAst): boolean {
	const sameOptions = a.options.length === b.options.length && a.options.every((option, at) => option === b.options[at]);
	const sameArgs = a.args.length === b.args.length && a.args.every(({ name, expr }, at) => name === itemAt(b.args, at).name && sameExpr(expr, itemAt(b.args, at).expr));
	return a.functor === b.functor && sameOptions && sameArgs;
}
