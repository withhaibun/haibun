/**
 * A statement as data: a list of statements separates at its commas outside a quoted term or a JSON value, two statements are
 * the same where their functors and arguments are, a comparison renders through `whose`'s phrase for its operator, and the
 * schema holds each kind of expression. Parsing a line through the steps it resolves to is in `statement-asts.integration.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { EXPR, StatementAstSchema, whoseOperatorRefusal, type TStatementAst } from "../domains/statement-ast.js";
import { astOfValues, astToLine, sameStatement, statedUnder, statementList, statementListTerm, unstatedPlaceholderRefusal, universalOf } from "./statement-ast.js";
import { Origin } from "../../domains/protocol.js";
import { DOMAIN_FIELD_COMPARISON, DOMAIN_STRING } from "../../domains/domains.js";

const term = (text: string) => ({ kind: EXPR.term, text }) as const;
const ast = (functor: string, ...args: [string, TStatementAst["args"][number]["expr"]][]): TStatementAst => ({
	functor,
	args: args.map(([name, expr]) => ({ name, expr })),
	options: [],
});

describe("a list of statements", () => {
	it("is separated at its commas, apart from a comma inside a quoted or backticked term or a JSON value", () => {
		expect(statementList('fails, variable pair is "a,b", show `x,y`, set j to {"a": 1, "b": [2, 3]}')).toEqual([
			"fails",
			'variable pair is "a,b"',
			"show `x,y`",
			'set j to {"a": 1, "b": [2, 3]}',
		]);
	});

	it("reads a statement that is one quoted or backticked term as its text, and one that starts and ends with terms of its own as it is written", () => {
		expect(statementList('"at least 1, show steps", `counting show steps`, "say \\"a\\", then \\"b\\""')).toEqual([
			"at least 1, show steps",
			"counting show steps",
			'say "a", then "b"',
		]);
		expect(statementList('"soup" is in "courses", `pot` is on `stove`')).toEqual(['"soup" is in "courses"', "`pot` is on `stove`"]);
	});

	it("is stated by one term that reads back as its statements, whatever commas and quotes they hold", () => {
		const lists = [
			["passes"],
			["passes", "fails"],
			["any of passes, fails"],
			["any of passes, fails", "passes"],
			['any of "soup" is in "courses", passes', '"bread" is in "courses"'],
		];
		for (const list of lists) {
			const read = statedUnder("all of {statements: listed}", `all of ${statementListTerm(list)}`, (domain) => domain === "listed")?.values.statements;
			expect(statementList(read === undefined ? "" : read.term), statementListTerm(list)).toEqual(list);
		}
	});
});

describe("a universal rule", () => {
	it("reads its outcome as the last statement of its list, so a body's commas and an outcome's quoted comma stay in place", () => {
		expect(universalOf('{dish: Dishes} where all of variable {dish} is "a, b", variable x exists, {dish} is "hot, sweet"')).toEqual({
			variable: "dish",
			domain: "Dishes",
			body: 'all of variable {dish} is "a, b", variable x exists',
			outcome: '{dish} is "hot, sweet"',
		});
		expect(universalOf('{dish: Dishes} where "any of {dish} is hot, {dish} is cold", {dish} is served')).toMatchObject({
			body: "any of {dish} is hot, {dish} is cold",
			outcome: "{dish} is served",
		});
		expect(universalOf("{dish: Dishes} where {dish} is edible")).toBeUndefined();
	});
});

describe("a statement", () => {
	const nested = ast("outer", ["statement", { kind: EXPR.statement, statement: ast("inner", ["x", term("a")]) }]);

	it("is the same as another with its functor and the same expression for each argument in order", () => {
		expect(sameStatement(nested, structuredClone(nested))).toBe(true);
		expect(sameStatement(ast("inner", ["x", term("a")]), ast("inner", ["x", { kind: EXPR.literal, text: "a" }])), "a term and a literal of one text differ").toBe(false);
		expect(sameStatement(nested, ast("outer", ["statement", { kind: EXPR.statement, statement: ast("inner", ["x", term("b")]) }]))).toBe(false);
	});

	it("validates each kind of expression, and refuses a comparison by an operator the comparisons don't state", () => {
		const compared = ast("whose", ["comparison", { kind: EXPR.comparison, operator: "gt", value: term("3") }]);
		const listed = ast("each", ["statements", { kind: EXPR.statements, statements: [nested, nested] }]);
		for (const one of [nested, compared, listed]) expect(StatementAstSchema.parse(one)).toEqual(one);
		expect(StatementAstSchema.safeParse(ast("whose", ["comparison", { kind: EXPR.comparison, operator: "near" as "gt", value: term("3") }])).success).toBe(false);
	});

	it("renders a comparison through the phrase whose states its operator by, and refuses an operator whose doesn't state", () => {
		const pattern = `whose {field} {comparison: ${DOMAIN_FIELD_COMPARISON}}`;
		const compared = (operator: "gt" | "gte") => ast("whose", ["field", term("total")], ["comparison", { kind: EXPR.comparison, operator, value: term("3") }]);
		expect(astToLine(compared("gt"), () => pattern, {})).toBe("whose total is more than 3");
		expect(
			astToLine(compared("gt"), () => "{field} is more than {comparison}", {}),
			"a pattern that states the operator renders the value",
		).toBe("total is more than 3");
		expect(() => astToLine(compared("gte"), () => pattern, {})).toThrow(whoseOperatorRefusal("gte"));
	});

	it("compares by the text a quoted value states, so a value that holds a quote compares by it and renders as its line wrote it", () => {
		const pattern = `whose {field} {comparison: ${DOMAIN_FIELD_COMPARISON}}`;
		const written = 'is "say \\"hi\\""';
		const values = {
			field: { term: "text", domain: DOMAIN_STRING, origin: Origin.defined },
			comparison: { term: written, domain: DOMAIN_FIELD_COMPARISON, origin: Origin.quoted },
		};
		const stated = astOfValues({ functor: "whose", options: [], compares: undefined, values }, pattern, {}, () => nested);
		expect(stated.args.at(-1)?.expr).toEqual({ kind: EXPR.comparison, operator: "eq", value: { kind: EXPR.literal, text: 'say "hi"' } });
		expect(astToLine(stated, () => pattern, {})).toBe(`whose text ${written}`);
	});

	it("leaves out a placeholder of an optional group the line doesn't state, and refuses a required one it doesn't state", () => {
		const pattern = `click {target: ${DOMAIN_STRING}}( using {mode: ${DOMAIN_STRING}})?`;
		const stated = { functor: "click", options: [], compares: undefined };
		const target = { term: "Knock", domain: DOMAIN_STRING, origin: Origin.quoted };
		expect(astOfValues({ ...stated, values: { target } }, pattern, {}, () => nested).args.map(({ name }) => name)).toEqual(["target"]);
		expect(() => astOfValues({ ...stated, values: {} }, pattern, {}, () => nested)).toThrow(unstatedPlaceholderRefusal(pattern, "target"));
	});
});
