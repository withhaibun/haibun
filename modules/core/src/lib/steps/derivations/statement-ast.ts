/**
 * A statement from a resolved line's values, and the canonical line a statement renders as (`astToLine`). A line parses to its
 * statement through the pattern of the step it resolves to, and the statement renders through the same pattern, so a line
 * renders as written where it states its values as the canonical line states them. A value of a statement's domain is a nested
 * statement, a value of a domain that holds a list of statements is each of them, and a value of `whose`'s comparison is its
 * operator and the compared value.
 */
import { DOMAIN_FIELD_COMPARISON, DOMAIN_STATEMENT } from "../../domains/domains.js";
import { comparisonParts, QUOTED, type TFieldComparisonPhrase } from "../../domains/lists.js";
import { itemAt } from "../../domains/item-at.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { phraseParts } from "../domains/phrase.js";
import type { TFeatureStep } from "../domains/stepper.js";
import { EXPR, WHOSE_OPERATOR, type TComparisonOperator, type TExpr, type TStatementAst } from "../domains/statement-ast.js";
import { literalTerm, renderStepLine } from "./named-vars.js";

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
const WHOSE_PHRASE = new Map(Object.entries(WHOSE_OPERATOR).map(([phrase, operator]) => [operator, phrase as TFieldComparisonPhrase]));

// U-DECISION: a line parses to a comparison only through `whose`'s phrases. A variable's comparisons and a class expression's
// facets map to the same operators, and parse to them once the steppers' unification states them as comparisons.
/** The comparison `whose` states: its operator and the value it compares by, a literal where the line quotes it. */
function comparisonOf(written: string): TExpr {
	const parts = comparisonParts(written);
	if (parts === undefined) throw new Error(`${JSON.stringify(written)} isn't a comparison. State ${Object.keys(WHOSE_OPERATOR).join(", ")}, then the value.`);
	const quoted = QUOTED.exec(parts.value)?.[1];
	const value: TExpr = quoted === undefined ? { kind: EXPR.term, text: parts.value } : { kind: EXPR.literal, text: quoted };
	return { kind: EXPR.comparison, operator: WHOSE_OPERATOR[parts.phrase], value };
}

/** The expression of a value a part of domain `part` takes. */
function exprOf(value: TStepValue, part: string, domains: TDomains, parse: TParseLine): TExpr {
	const lines = statementsOf({ domain: part, term: value.term }, domains);
	if (part === DOMAIN_STATEMENT && lines !== undefined) return { kind: EXPR.statement, statement: parse(value.term) };
	if (lines !== undefined) return { kind: EXPR.statements, statements: lines.map(parse) };
	if (part === DOMAIN_FIELD_COMPARISON) return comparisonOf(value.term);
	return { kind: isLiteral(value, domains) ? EXPR.literal : EXPR.term, text: value.term };
}

/** The statement of a resolved line or of a call a transport built, named by the predicate its step proves, with each argument in
 *  its pattern's order. `parse` parses each nested line. */
export function astOfValues(functor: string, values: Readonly<Record<string, TStepValue>> | undefined, pattern: string, domains: TDomains, parse: TParseLine): TStatementAst {
	return {
		functor,
		args: phraseParts(pattern).map(({ name, domain }) => {
			const value = values?.[name];
			if (value === undefined) throw new Error(`A line of the pattern \`${pattern}\` doesn't state {${name}}. State a value for {${name}} in the line.`);
			return { name, expr: exprOf(value, domain, domains, parse) };
		}),
	};
}

/** An operator's phrase, as `whose` states it. Throws for an operator that `whose` doesn't state. */
function whosePhrase(operator: TComparisonOperator): TFieldComparisonPhrase {
	const phrase = WHOSE_PHRASE.get(operator);
	if (phrase === undefined) throw new Error(`whose doesn't compare by ${operator}. State one of ${Object.keys(WHOSE_OPERATOR).join(", ")}.`);
	return phrase;
}

/** The text an expression renders as for a part of `domain`: a literal of a domain that isn't written as it stands is quoted, a
 *  nested statement renders as its line, and every other term is stated as it is. */
function exprLine(expr: TExpr, domain: string | undefined, patternOf: TPatternOf, domains: TDomains): string {
	if (expr.kind === EXPR.literal) return domain !== undefined && domains[domain]?.written === true ? expr.text : literalTerm(expr.text, domain);
	if (expr.kind === EXPR.term) return expr.text;
	if (expr.kind === EXPR.statement) return astToLine(expr.statement, patternOf, domains);
	if (expr.kind === EXPR.statements) return expr.statements.map((one) => astToLine(one, patternOf, domains)).join(STATEMENT_SEPARATOR);
	return `${whosePhrase(expr.operator)} ${exprLine(expr.value, undefined, patternOf, domains)}`;
}

/** The canonical line a statement renders as, through the pattern of the step that proves its functor. */
export function astToLine(ast: TStatementAst, patternOf: TPatternOf, domains: TDomains): string {
	const pattern = patternOf(ast.functor);
	const parts = new Map(phraseParts(pattern).map(({ name, domain }) => [name, domain]));
	return renderStepLine(pattern, Object.fromEntries(ast.args.map(({ name, expr }) => [name, exprLine(expr, parts.get(name), patternOf, domains)])));
}

/** Whether two expressions are the same. */
function sameExpr(a: TExpr, b: TExpr): boolean {
	if (a.kind === EXPR.literal || a.kind === EXPR.term) return a.kind === b.kind && a.text === b.text;
	if (a.kind === EXPR.statement) return b.kind === EXPR.statement && sameStatement(a.statement, b.statement);
	if (a.kind === EXPR.statements)
		return b.kind === EXPR.statements && a.statements.length === b.statements.length && a.statements.every((one, at) => sameStatement(one, itemAt(b.statements, at)));
	return b.kind === EXPR.comparison && a.operator === b.operator && sameExpr(a.value, b.value);
}

/** Whether two statements are the same: one functor, and the same expression for each argument in order. */
export function sameStatement(a: TStatementAst, b: TStatementAst): boolean {
	return (
		a.functor === b.functor && a.args.length === b.args.length && a.args.every(({ name, expr }, at) => name === itemAt(b.args, at).name && sameExpr(expr, itemAt(b.args, at).expr))
	);
}
