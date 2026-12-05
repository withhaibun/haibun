/**
 * A statement from a resolved line's values, and the canonical line a statement renders as (`astToLine`). A line parses to its
 * statement through the pattern of the step it resolves to, and the statement renders through the same pattern, so a line
 * renders as written where it states its values as the canonical line states them. A value of a statement's domain is a nested
 * statement, a value of a domain that holds a list of statements is each of them, a value of `whose`'s comparison is its
 * operator and the compared value, and an unquoted value of a value term's domain that states a sum, a difference or the value
 * after a variable is that value term.
 */
import { DOMAIN_FIELD_COMPARISON, DOMAIN_STATEMENT, DOMAIN_VALUE_TERM } from "../../domains/domains.js";
import { itemAt } from "../../domains/item-at.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { phraseParts } from "../domains/phrase.js";
import type { TFeatureStep, TStepComparison } from "../domains/stepper.js";
import {
	ARITHMETIC_SYMBOL,
	EXPR,
	isNumberText,
	NEXT_VALUE_WORDS,
	notComparison,
	valueTerm,
	WHOSE_OPERATOR,
	whoseComparison,
	type TComparisonOperator,
	type TExpr,
	type TFieldComparisonPhrase,
	type TStatementAst,
} from "../domains/statement-ast.js";
import { literalTerm, namedInterpolation, renderStepLine } from "./named-vars.js";

type TDomains = Readonly<Record<string, TRegisteredDomain>>;
/** Parses a nested line to its statement. */
export type TParseLine = (line: string) => TStatementAst;
/** The pattern of the step that proves a functor. */
export type TPatternOf = (functor: string) => string;

/** The separator of a list of statements, as a line writes it. */
const STATEMENT_SEPARATOR = ", ";
/** The delimiters a statement list reads past a comma within: a quoted or backticked term, and a JSON value. */
const PAIRED: Readonly<Record<string, string>> = { '"': '"', "`": "`", "{": "}", "[": "]" };

/** Reads a list of statements: the statements its commas separate. A comma inside a quoted or backticked term or a JSON
 *  value doesn't separate statements. */
export function statementList(text: string): string[] {
	const statements: string[] = [];
	const open: string[] = [];
	let start = 0;
	for (let at = 0; at < text.length; at++) {
		const char = text.charAt(at);
		const closing = open.at(-1);
		if (closing === '"' || closing === "`") {
			if (char === closing) open.pop();
		} else if (char === closing) open.pop();
		else if (PAIRED[char] !== undefined) open.push(PAIRED[char]);
		else if (char === "," && open.length === 0) {
			statements.push(text.slice(start, at).trim());
			start = at + 1;
		}
	}
	return [...statements, text.slice(start).trim()];
}

/** A universal rule's opening: its variable and its domain, then the statements `where` states. */
const UNIVERSAL_OPENING = /^\{(\w+):\s*([^}]+)\} where (.+)$/;
/** A universal rule, `{x: D} where B, H`: its variable, its domain, its body and its head. */
export type TUniversal = { variable: string; domain: string; body: string; head: string };

/** Reads a universal rule, or returns undefined where the text doesn't state one. Its head is the last statement of the list `where`
 *  states, and its body each statement before the head, so a comma inside a quoted or backticked term or a JSON value doesn't
 *  separate the head. */
export function universalOf(text: string): TUniversal | undefined {
	const opened = UNIVERSAL_OPENING.exec(text);
	if (opened === null) return undefined;
	const [, variable, domain, statements] = opened;
	if (variable === undefined || domain === undefined || statements === undefined) return undefined;
	const listed = statementList(statements);
	const head = listed.at(-1);
	if (listed.length < 2 || head === undefined || head === "") return undefined;
	return { variable, domain: domain.trim(), body: listed.slice(0, -1).join(STATEMENT_SEPARATOR), head };
}

/** The lines a value states, where its domain holds statements: a statement's one line, or each line of a list of statements. */
export function statementsOf({ domain, term }: Pick<TStepValue, "domain" | "term">, domains: TDomains): string[] | undefined {
	if (domain === DOMAIN_STATEMENT) return [term];
	return domains[domain]?.statements === true ? statementList(term) : undefined;
}

/** The lines a resolved step states as its statements: each value of a domain that holds statements, in its pattern's order. A step
 *  whose pattern doesn't take a value doesn't hold a map of values. */
export const stepStatements = ({ action: { stepValuesMap } }: TFeatureStep, domains: TDomains): string[] =>
	stepValuesMap === undefined
		? []
		: Object.values(stepValuesMap).flatMap((value) => {
				const lines = statementsOf(value, domains);
				return lines === undefined ? [] : lines;
			});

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

/** The expression of a value a part of domain `part` takes. */
function exprOf(value: TStepValue, part: string, domains: TDomains, parse: TParseLine): TExpr {
	const lines = statementsOf({ domain: part, term: value.term }, domains);
	if (part === DOMAIN_STATEMENT && lines !== undefined) return { kind: EXPR.statement, statement: parse(value.term) };
	if (lines !== undefined) return { kind: EXPR.statements, statements: lines.map(parse) };
	if (part === DOMAIN_FIELD_COMPARISON) return comparisonOf(value.term);
	const computed = part === DOMAIN_VALUE_TERM && value.origin === Origin.defined ? valueTerm(value.term) : undefined;
	if (computed !== undefined) return computed;
	return { kind: isLiteral(value, domains) ? EXPR.literal : EXPR.term, text: value.term };
}

/** The statement of a resolved line or of a call a transport built, named by the predicate its step proves, with each argument in
 *  its pattern's order and the options the line states. The placeholder the step's pattern compares holds a comparison by the
 *  pattern's operator. `parse` parses each nested line. */
export function astOfValues({ functor, values, options, compares }: TStated, pattern: string, domains: TDomains, parse: TParseLine): TStatementAst {
	return {
		functor,
		options: [...options],
		args: phraseParts(pattern).map(({ name, domain }) => {
			const value = values?.[name];
			if (value === undefined) throw new Error(`A line of the pattern \`${pattern}\` doesn't state {${name}}. State a value for {${name}} in the line.`);
			const expr = exprOf(value, domain, domains, parse);
			return { name, expr: compares?.part === name ? { kind: EXPR.comparison, operator: compares.operator, value: expr } : expr };
		}),
	};
}

/** The values a statement's arguments give the placeholders of `pattern`, each a quoted literal, as a line that quotes each value
 *  states them. Throws for an argument that isn't a literal or a placeholder the pattern doesn't name, since a call states each value
 *  of a placeholder as a literal. */
export function quotedValuesOf({ args }: TStatementAst, pattern: string): Record<string, TStepValue> {
	const { stepValuesMap } = namedInterpolation(pattern);
	return Object.fromEntries(
		args.map(({ name, expr }) => {
			const placeholder = stepValuesMap?.[name];
			if (placeholder === undefined) throw new Error(`the pattern \`${pattern}\` doesn't name {${name}}; state a value for each of its placeholders`);
			if (expr.kind !== EXPR.literal) throw new Error(`{${name}} states a ${expr.kind}, and a call states each value as a literal`);
			return [name, { ...placeholder, term: expr.text, origin: Origin.quoted }];
		}),
	);
}

/** An operator's phrase, as `whose` states it. Throws for an operator that `whose` doesn't state. */
function whosePhrase(operator: TComparisonOperator): TFieldComparisonPhrase {
	const phrase = WHOSE_PHRASE.get(operator);
	if (phrase === undefined) throw new Error(`whose doesn't compare by ${operator}. State one of ${Object.keys(WHOSE_OPERATOR).join(", ")}.`);
	return phrase;
}

/** The text an operand of a value term renders as: a number as written, other literal text quoted, and a term or a value term as it is. */
function operandLine(expr: TExpr, patternOf: TPatternOf, domains: TDomains): string {
	if (expr.kind === EXPR.literal) return isNumberText(expr.text) ? expr.text : literalTerm(expr.text, undefined);
	return exprLine(expr, undefined, patternOf, domains);
}

/** The text an expression renders as for a part of `domain`: a literal of a domain that isn't written as it stands is quoted, a
 *  nested statement renders as its line, a comparison renders through `whose`'s phrase for a field's comparison and as its value
 *  where the step's pattern states the operator, and every other term is stated as it is. */
function exprLine(expr: TExpr, domain: string | undefined, patternOf: TPatternOf, domains: TDomains): string {
	if (expr.kind === EXPR.literal) return domain !== undefined && domains[domain]?.written === true ? expr.text : literalTerm(expr.text, domain);
	if (expr.kind === EXPR.term) return expr.text;
	if (expr.kind === EXPR.statement) return astToLine(expr.statement, patternOf, domains);
	if (expr.kind === EXPR.statements) return expr.statements.map((one) => astToLine(one, patternOf, domains)).join(STATEMENT_SEPARATOR);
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
