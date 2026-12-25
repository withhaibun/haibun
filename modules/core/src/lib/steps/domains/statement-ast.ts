/**
 * A statement as data: the bidirectional representation of a line (`StatementAst`). A line parses to one statement through
 * the step it resolves to, and a statement renders as one canonical line through the same step's pattern, so a line, a call a
 * transport carries and a contract's sentence state one step where their statements are equal. A statement is its functor,
 * the predicate the registry names it by, each argument by its pattern's placeholder in the pattern's order, and each option of its
 * pattern the line states, such as `ordered` in `declare ordered set sizes as "S" and "M"`, so a line that states an option and one that leaves it out
 * state different statements.
 *
 * An argument is an expression (`TExpr`): a literal the line states, a term the line resolves such as a variable's name, a nested
 * statement, a list of statements, a comparison, or a value term that computes a value: a sum or a difference of numbers and
 * variables, or the value after a variable's value in its ordered set. A comparison's operator is the one set of operators a store's
 * filter compares by, onto which `whose`'s phrases, a variable's comparisons and a class expression's facets each map.
 */
import * as z from "zod";
import { FILTER_OPERATORS } from "./filter-operators.js";
import { namesValue } from "./names.js";
import { placesOutside, textOfQuotedTerm } from "./quoted-term.js";

/** The kinds of an expression. */
export const EXPR = {
	literal: "literal",
	term: "term",
	statement: "statement",
	statements: "statements",
	comparison: "comparison",
	arithmetic: "arithmetic",
	next: "next",
} as const;

// U-DECISION: an arithmetic operator is named by the N3 math builtin that computes it, and the value after a term by the `next` link
// relation, so a statement's N3 export states each through a vocabulary term.
/** The symbol a line writes for each operator of an arithmetic term. An operator's name is the N3 math builtin that computes it. */
export const ARITHMETIC_SYMBOL = { sum: "+", difference: "-" } as const;
export type TArithmeticOperator = keyof typeof ARITHMETIC_SYMBOL;
/** Each arithmetic operator, by the symbol a line writes. */
const OPERATOR_OF_SYMBOL = new Map<string, TArithmeticOperator>(Object.entries(ARITHMETIC_SYMBOL).map(([operator, symbol]) => [symbol, operator as TArithmeticOperator]));
/** The words that open a term of the next member of an ordered set, such as `the value after phase`. */
export const NEXT_VALUE_WORDS = "the value after";
/** A term of the next member of an ordered set: the words, then the operand. */
const NEXT_VALUE = new RegExp(`^${NEXT_VALUE_WORDS} (.+)$`);
/** A number as a line writes it. */
const NUMBER = /^-?\d+(\.\d+)?$/;

// U-DECISION: a comparison's operators are a store filter's operators, to which `whose`, a variable's comparisons and a class
// expression's facets already map, and the operator of `falls under`, which holds for a concept and each narrower concept. The
// unification of the three dialects reads one operator set, and a store's read keeps its own operators.
/** The operator of `falls under`: a field's concept is the concept, or a concept narrower than it. */
export const CONCEPT_OPERATOR = "under";
/** The operators a comparison states. */
export const COMPARISON_OPERATORS = [...FILTER_OPERATORS, CONCEPT_OPERATOR] as const;
export type TComparisonOperator = (typeof COMPARISON_OPERATORS)[number];

/** The operators that order a value before or after another, which a class expression states as OWL 2's facets. */
export const ORDERING_OPERATORS = ["gte", "gt", "lte", "lt"] as const satisfies readonly TComparisonOperator[];
export type TOrderingOperator = (typeof ORDERING_OPERATORS)[number];

/** The comparison that names a concept, which holds for a field that reaches the concept, a narrower one or an exact match of either. */
export const CONCEPT_COMPARISON = "falls under";
/** The operator of each comparison `whose` states, by its phrase: matches holds the text without regard to case, is equals it, is one
 *  of equals one of the comma-separated values, falls under equals a concept or a concept that falls under it, and is more than and
 *  is less than order by it, numbers by size and any other value by its text. The longer phrases come before is, which begins them. */
export const WHOSE_OPERATOR = {
	matches: "contains",
	"is more than": "gt",
	"is less than": "lt",
	"is one of": "in",
	[CONCEPT_COMPARISON]: CONCEPT_OPERATOR,
	is: "eq",
} as const satisfies Readonly<Record<string, TComparisonOperator>>;
/** A comparison's phrase as `whose` states it, such as `is more than`. */
export type TFieldComparisonPhrase = keyof typeof WHOSE_OPERATOR;
/** A comparison's phrase, then its value as written. */
const COMPARED_BY = new RegExp(`^(${Object.keys(WHOSE_OPERATOR).join("|")}) (.+)$`);
/** Whether a text is one of `whose`'s phrases. */
const isWhosePhrase = (text: string): text is TFieldComparisonPhrase => Object.hasOwn(WHOSE_OPERATOR, text);

/** A comparison's expression: its operator and its compared value. */
export type TComparisonExpr = Extract<TExpr, { kind: typeof EXPR.comparison }>;
/** An expression a line states as text: a literal or a term. */
export type TTextExpr = Extract<TExpr, { text: string }>;

/** The refusal of a text that isn't a comparison `whose` states. */
export const notComparison = (written: string): string => `${JSON.stringify(written)} isn't a comparison: state ${Object.keys(WHOSE_OPERATOR).join(", ")}, then the value`;

/** The refusal of an operator that `whose` doesn't state, which names the operator and the phrases `whose` states. */
export const whoseOperatorRefusal = (operator: string): string => `whose doesn't compare by ${operator}. State one of ${Object.keys(WHOSE_OPERATOR).join(", ")}.`;

/** The comparison a line states as `whose` does, its phrase then its value: its operator and the value it compares by, a literal where
 *  the line quotes it and a term otherwise. Undefined where the text doesn't start with a phrase. */
export function whoseComparison(written: string): (TComparisonExpr & { value: TTextExpr }) | undefined {
	const compared = COMPARED_BY.exec(written.trim());
	if (compared === null) return undefined;
	const [, phrase, value] = compared;
	if (phrase === undefined || value === undefined || !isWhosePhrase(phrase)) return undefined;
	const quoted = textOfQuotedTerm(value);
	return { kind: EXPR.comparison, operator: WHOSE_OPERATOR[phrase], value: quoted === undefined ? { kind: EXPR.term, text: value } : { kind: EXPR.literal, text: quoted } };
}

/** An expression: an argument of a statement. */
export type TExpr =
	| { kind: typeof EXPR.literal; text: string }
	| { kind: typeof EXPR.term; text: string }
	| { kind: typeof EXPR.statement; statement: TStatementAst }
	| { kind: typeof EXPR.statements; statements: TStatementAst[] }
	| { kind: typeof EXPR.comparison; operator: TComparisonOperator; value: TExpr }
	| { kind: typeof EXPR.arithmetic; operator: TArithmeticOperator; left: TExpr; right: TExpr }
	| { kind: typeof EXPR.next; value: TExpr };

/** A value term's expression: an arithmetic term or a term of the next member of an ordered set. */
export type TValueTermExpr = Extract<TExpr, { kind: typeof EXPR.arithmetic | typeof EXPR.next }>;

/** An operand of a value term: a number, a value term, or a term that names a value. Undefined where it is none of them. */
function operandOf(written: string): TExpr | undefined {
	if (NUMBER.test(written)) return { kind: EXPR.literal, text: written };
	const term = valueTerm(written);
	return term === undefined && namesValue(written) ? { kind: EXPR.term, text: written } : term;
}

/** The value term a line's unquoted value states: `x + n` and `x - n` over numbers and names, or `the value after x`. A sum reads to its last symbol, so one of three
 *  operands is computed from left to right. Undefined where the text doesn't state one. */
export function valueTerm(written: string): TValueTermExpr | undefined {
	const [last] = [...OPERATOR_OF_SYMBOL].flatMap(([symbol, operator]) => Array.from(placesOutside(written, ` ${symbol} `), (at) => ({ at, operator }))).sort((a, b) => b.at - a.at);
	if (last !== undefined) {
		const [left, right] = [operandOf(written.slice(0, last.at)), operandOf(written.slice(last.at + ARITHMETIC_SYMBOL[last.operator].length + 2))];
		return left === undefined || right === undefined ? undefined : { kind: EXPR.arithmetic, operator: last.operator, left, right };
	}
	const after = NEXT_VALUE.exec(written)?.[1];
	return after !== undefined && namesValue(after) ? { kind: EXPR.next, value: { kind: EXPR.term, text: after } } : undefined;
}

/** The names a value term reads: each operand that is a variable's name. */
export function namesComputed(expr: TExpr): string[] {
	if (expr.kind === EXPR.term) return [expr.text];
	if (expr.kind === EXPR.next) return namesComputed(expr.value);
	return expr.kind === EXPR.arithmetic ? [expr.left, expr.right].flatMap(namesComputed) : [];
}

/** Whether a literal operand states a number, which a line writes without quotes. */
export const isNumberText = (text: string): boolean => NUMBER.test(text);

/** An argument of a statement: the placeholder of its pattern it fills, and its expression. */
export type TStatementArg = { name: string; expr: TExpr };
/** A statement: the predicate its step proves, its arguments in its pattern's order, and the options its line states. */
export type TStatementAst = { functor: string; args: TStatementArg[]; options: string[] };

export const ExprSchema: z.ZodType<TExpr> = z.lazy(() =>
	z.discriminatedUnion("kind", [
		z.object({ kind: z.literal(EXPR.literal), text: z.string() }).strict(),
		z.object({ kind: z.literal(EXPR.term), text: z.string().min(1) }).strict(),
		z.object({ kind: z.literal(EXPR.statement), statement: StatementAstSchema }).strict(),
		z.object({ kind: z.literal(EXPR.statements), statements: z.array(StatementAstSchema).min(1) }).strict(),
		z.object({ kind: z.literal(EXPR.comparison), operator: z.enum(COMPARISON_OPERATORS), value: ExprSchema }).strict(),
		z.object({ kind: z.literal(EXPR.arithmetic), operator: z.enum(Object.keys(ARITHMETIC_SYMBOL) as TArithmeticOperator[]), left: ExprSchema, right: ExprSchema }).strict(),
		z.object({ kind: z.literal(EXPR.next), value: ExprSchema }).strict(),
	]),
);

export const StatementAstSchema: z.ZodType<TStatementAst> = z.lazy(() =>
	z.object({ functor: z.string().min(1), args: z.array(z.object({ name: z.string().min(1), expr: ExprSchema }).strict()), options: z.array(z.string().min(1)) }).strict(),
);
