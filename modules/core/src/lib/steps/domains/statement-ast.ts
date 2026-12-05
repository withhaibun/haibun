/**
 * A statement as data: the bidirectional representation of a line (`StatementAst`). A line parses to one statement through
 * the step it resolves to, and a statement renders as one canonical line through the same step's pattern, so a line, a call a
 * transport carries and a contract's sentence state one step where their statements are equal. A statement is its functor,
 * the predicate the registry names it by, and each argument by its pattern's placeholder in the pattern's order.
 *
 * An argument is an expression (`TExpr`): a literal the line states, a term the line resolves such as a variable's name, a nested
 * statement, a list of statements, or a comparison. A comparison's operator is the one set of operators a store's filter
 * compares by, onto which `whose`'s phrases, a variable's comparisons and a class expression's facets each map.
 */
import * as z from "zod";
import { FILTER_OPERATORS } from "./quad-types.js";
import type { TFieldComparisonPhrase } from "../../domains/lists.js";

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

/** The operator of each comparison `whose` states, by its phrase. */
export const WHOSE_OPERATOR: Readonly<Record<TFieldComparisonPhrase, TComparisonOperator>> = {
	matches: "contains",
	"is more than": "gt",
	"is less than": "lt",
	"is one of": "in",
	"falls under": CONCEPT_OPERATOR,
	is: "eq",
};

/** An expression: an argument of a statement. */
export type TExpr =
	| { kind: typeof EXPR.literal; text: string }
	| { kind: typeof EXPR.term; text: string }
	| { kind: typeof EXPR.statement; statement: TStatementAst }
	| { kind: typeof EXPR.statements; statements: TStatementAst[] }
	| { kind: typeof EXPR.comparison; operator: TComparisonOperator; value: TExpr };

/** An argument of a statement: the placeholder of its pattern it fills, and its expression. */
export type TStatementArg = { name: string; expr: TExpr };
/** A statement: the predicate its step proves and its arguments in its pattern's order. */
export type TStatementAst = { functor: string; args: TStatementArg[] };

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
	z.object({ functor: z.string().min(1), args: z.array(z.object({ name: z.string().min(1), expr: ExprSchema }).strict()) }).strict(),
);
