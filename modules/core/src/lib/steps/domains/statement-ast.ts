/**
 * A statement as data: the bidirectional representation of a line (`StatementAst`). A line parses to one statement through
 * the step it resolves to, and a statement renders as one canonical line through the same step's pattern, so a line, a call a
 * transport carries and a contract's sentence state one step where their statements are equal. A statement is its functor,
 * the predicate the registry names it by, each argument by its pattern's placeholder in the pattern's order, and each option of its
 * pattern the line states, such as `empty` in `set empty x to "1"`, so a line that states an option and one that leaves it out
 * state different statements.
 *
 * An argument is an expression (`TExpr`): a literal the line states, a term the line resolves such as a variable's name, a nested
 * statement, a list of statements, or a comparison. A comparison's operator is the one set of operators a store's filter
 * compares by, onto which `whose`'s phrases, a variable's comparisons and a class expression's facets each map.
 */
import * as z from "zod";
import { FILTER_OPERATORS } from "./quad-types.js";

/** The kinds of an expression. */
export const EXPR = { literal: "literal", term: "term", statement: "statement", statements: "statements", comparison: "comparison" } as const;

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
/** A value a line quotes. */
const QUOTED = /^"(.*)"$/;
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

/** The comparison a line states as `whose` does, its phrase then its value: its operator and the value it compares by, a literal where
 *  the line quotes it and a term otherwise. Undefined where the text doesn't start with a phrase. */
export function whoseComparison(written: string): (TComparisonExpr & { value: TTextExpr }) | undefined {
	const compared = COMPARED_BY.exec(written.trim());
	if (compared === null) return undefined;
	const [, phrase, value] = compared;
	if (phrase === undefined || value === undefined || !isWhosePhrase(phrase)) return undefined;
	const quoted = QUOTED.exec(value)?.[1];
	return { kind: EXPR.comparison, operator: WHOSE_OPERATOR[phrase], value: quoted === undefined ? { kind: EXPR.term, text: value } : { kind: EXPR.literal, text: quoted } };
}

/** An expression: an argument of a statement. */
export type TExpr =
	| { kind: typeof EXPR.literal; text: string }
	| { kind: typeof EXPR.term; text: string }
	| { kind: typeof EXPR.statement; statement: TStatementAst }
	| { kind: typeof EXPR.statements; statements: TStatementAst[] }
	| { kind: typeof EXPR.comparison; operator: TComparisonOperator; value: TExpr };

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
	]),
);

export const StatementAstSchema: z.ZodType<TStatementAst> = z.lazy(() =>
	z.object({ functor: z.string().min(1), args: z.array(z.object({ name: z.string().min(1), expr: ExprSchema }).strict()), options: z.array(z.string().min(1)) }).strict(),
);
