/**
 * A line parses to its statement through the step it resolves to and renders back as written, each line it nests parses the same
 * way, a line keeps the options it states, a variable's comparison parses to its operator and value, a list of statements parses each of them, `whose`'s comparison parses to its operator and the value it compares by, a line
 * that applies a waypoint is named by the waypoint's outcome, and a call a transport carries parses to the statement of the line it
 * states.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { passWithDefaults } from "../../test/lib.js";
import { LogicStepper } from "../../test/logic-stepper.js";
import { TEST_STEP } from "../../test/test-step.js";
import { actionOK } from "../../domains/util.js";
import { declareDomain } from "../../domains/declared-at.js";
import { wayfareHeading } from "../../domains/feature-headings.js";
import { AStepper, declareSteps, type IHasCycles } from "../domains/stepper.js";
import { EXPR, StatementAstSchema } from "../domains/statement-ast.js";
import { sameStatement } from "../derivations/statement-ast.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { callAst, lineAst, lineOfAst } from "./statement-asts.js";

/** A domain whose written term is a list of statements, as a conjunction's is. */
const DOMAIN_TEST_STATEMENTS = "test-statements";

class EachOf extends AStepper implements IHasCycles {
	description = "Takes a list of statements, as a conjunction does.";
	cycles = {
		getConcerns: () => ({
			domains: [declareDomain({ selectors: [DOMAIN_TEST_STATEMENTS], schema: z.string().min(1), written: true, statements: true, description: "Statements its commas separate" })],
		}),
	};
	steps = declareSteps({ eachOf: { description: TEST_STEP, gwta: `each of {statements: ${DOMAIN_TEST_STATEMENTS}}`, action: () => actionOK() } });
}

const TABLE = "The table is laid";

/** Actuality after a feature that states a waypoint, whose steppers parse and render the lines of a test. */
async function parsing() {
	const content = [wayfareHeading("Lay the table"), 'set laid to "yes"', `waypoint ${TABLE} with variable laid is "yes"`, `ensure ${TABLE}`].join("\n");
	const result = await passWithDefaults([{ path: "/features/table.feature", content }], [Haibun, VariablesStepper, WayfareStepper, LogicStepper, EachOf]);
	expect(result.ok).toBe(true);
	const { world } = result;
	const steppers = world.runtime.steppers ?? [];
	return { world, steppers, parse: (line: string) => lineAst(world, steppers, line) };
}

describe("a line's statement", () => {
	it("renders back as the line it parses from, through the step each line it states resolves to", async () => {
		const { world, steppers, parse } = await parsing();
		const lines = [
			'set greeting to "hello"',
			'whose "method" matches "Haibun-show", show steps',
			'whose "total" is more than 3, show steps',
			'each of set laid to "yes", variable laid is "yes"',
			`ensure ${TABLE}`,
			TABLE,
		];
		for (const line of lines) expect(lineOfAst(world, steppers, StatementAstSchema.parse(parse(line))), line).toBe(line);
	});

	it("nests a statement, each of a list of statements, and whose comparison as its operator and value", async () => {
		const { parse } = await parsing();
		const [whose, each] = [parse('whose "total" is more than 3, show steps'), parse('each of set laid to "yes", variable laid is "yes"')];
		expect(whose.args.map(({ expr }) => expr.kind)).toEqual([EXPR.literal, EXPR.comparison, EXPR.statement]);
		expect(whose.args[1]?.expr).toEqual({ kind: EXPR.comparison, operator: "gt", value: { kind: EXPR.term, text: "3" } });
		expect(each.args[0]?.expr.kind === EXPR.statements && each.args[0].expr.statements.map(({ functor }) => functor)).toEqual(["VariablesStepper-set", "VariablesStepper-is"]);
	});

	it("holds a variable's comparison as a comparison by the operator its step's pattern states, which renders as the pattern", async () => {
		const { world, steppers, parse } = await parsing();
		const compared = (line: string) => parse(line).args[1]?.expr;
		expect(compared('variable laid is less than "3"')).toEqual({ kind: EXPR.comparison, operator: "lt", value: { kind: EXPR.literal, text: "3" } });
		expect(compared('variable laid is more than "3"')).toMatchObject({ kind: EXPR.comparison, operator: "gt" });
		expect(compared('variable laid is "yes"')).toMatchObject({ kind: EXPR.comparison, operator: "eq" });
		expect(compared('variable laid contains "ye"')).toMatchObject({ kind: EXPR.comparison, operator: "contains" });
		expect(lineOfAst(world, steppers, parse('variable laid is less than "3"'))).toBe('variable laid is less than "3"');
	});

	it("names a line that applies a waypoint by the waypoint's outcome, nested in ensure", async () => {
		const { parse } = await parsing();
		expect(parse(TABLE).functor).toBe(TABLE);
		expect(parse(`ensure ${TABLE}`).args[0]?.expr).toEqual({ kind: EXPR.statement, statement: { functor: TABLE, args: [], options: [] } });
	});

	it("holds set's sum, difference and next value as value terms, which render back as the line", async () => {
		const { world, steppers, parse } = await parsing();
		const setTo = (line: string) => parse(line).args[1]?.expr;
		const total = { kind: EXPR.term, text: "earlier.total" };
		expect(setTo("set bound to earlier.total + 2")).toEqual({ kind: EXPR.arithmetic, operator: "sum", left: total, right: { kind: EXPR.literal, text: "2" } });
		expect(setTo("set bound to bound - step + 1")).toMatchObject({ operator: "sum", left: { kind: EXPR.arithmetic, operator: "difference" } });
		expect(setTo("set phase to the value after phase")).toEqual({ kind: EXPR.next, value: { kind: EXPR.term, text: "phase" } });
		expect(setTo('set bound to "earlier.total + 2"')).toEqual({ kind: EXPR.literal, text: "earlier.total + 2" });
		for (const line of ["set bound to earlier.total + 2", "set bound to bound - step + 1", "set phase to the value after phase"])
			expect(lineOfAst(world, steppers, StatementAstSchema.parse(parse(line))), line).toBe(line);
	});

	it("keeps the options a line states, so a line that states an option and one that leaves it out differ", async () => {
		const { world, steppers, parse } = await parsing();
		const [empty, plain] = [parse('set empty laid to "yes"'), parse('set laid to "yes"')];
		expect(empty.options).toEqual(["empty"]);
		expect(sameStatement(empty, plain)).toBe(false);
		expect(lineOfAst(world, steppers, empty)).toBe('set empty laid to "yes"');
		expect(parse('set empty laid as read-only string to "yes"').options).toEqual(["empty", "read-only"]);
	});

	it("is the statement of a call that states the same values, and differs from one that states others", async () => {
		const { world, steppers, parse } = await parsing();
		const call = callAst(world, steppers, "VariablesStepper-set", { what: "laid", value: "yes" });
		expect(sameStatement(call, parse('set laid to "yes"'))).toBe(true);
		expect(sameStatement(call, parse('set laid to "no"'))).toBe(false);
		expect(lineOfAst(world, steppers, call)).toBe('set laid to "yes"');
	});

	it("refuses a line that doesn't resolve to one step", async () => {
		const { parse } = await parsing();
		expect(() => parse("frobnicate the widget")).toThrow();
	});
});
