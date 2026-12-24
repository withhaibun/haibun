/**
 * A line that takes a read statement resolves where each statement it holds reads, and is refused as it loads where one doesn't, with the
 * cause that states the placeholder and the issue, and a remedy. A statement dispatches to the one step that proves its functor, with
 * each statement it holds dispatched the same way.
 */
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, READING, UNRESOLVED_STEP, UNTIL_DURATION, type TStatedRule } from "../../steps/domains/stepper.js";
import { OK, Origin } from "../../domains/protocol.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { featureStepOfStatement, Resolver } from "./resolver.js";
import { createSteppers } from "../../domains/util.js";
import { DOMAIN_READ_STATEMENT, DOMAIN_STATEMENT, mapDefinitionsToDomains } from "../../domains/domains.js";
import { TEST_STEP } from "../../test/test-step.js";
import { NOT_THAT_GWTA } from "../../steps/domains/contract.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { carriedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { UNREAD_ISSUE } from "../../steps/derivations/read-statement.js";
import { waypointPattern } from "../../steps/domains/waypoint-pattern.js";
import { EXPR, type TStatementAst } from "../../steps/domains/statement-ast.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import * as z from "zod";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";

const action = async () => Promise.resolve(OK);
const SOURCE = { path: "library.feature" };
/** A waypoint by its outcome, with the lines of its proof and of its wayfare. */
const rule = (outcome: string, proof: string[], wayfare: string[]): TStatedRule => ({
	outcome,
	description: outcome,
	pattern: waypointPattern(outcome),
	proof: proof.map((line) => ({ in: line, source: SOURCE })),
	wayfare: wayfare.map((line) => ({ in: line, source: SOURCE })),
	source: SOURCE,
	library: SOURCE.path,
});
const RULES = [
	rule("the pages are held", ["read pages"], []),
	rule("the pages are fetched", ["read pages"], ["send a request"]),
	rule("the pages are sent", ["send a request"], []),
	rule("the pages are named", [], ["send a request"]),
	rule("the pages are counted", ["count the lost pages"], []),
	rule("the held pages are read", ["the pages are fetched"], []),
	rule("the pages are assumed held", ["assuming hypothesis, read pages"], []),
];

class Reads extends AStepper {
	description = "A step that takes a read statement, a read, a step that changes no record and sends a request, the combinators and the waypoints.";
	steps = declareSteps({
		watching: { description: TEST_STEP, gwta: `watching {statement: ${DOMAIN_READ_STATEMENT}}`, action },
		read: { description: TEST_STEP, gwta: "read pages", contract: {}, action },
		readOf: { description: TEST_STEP, gwta: "read page {id} of {type}( newest)?", contract: {}, action },
		readThrough: { description: TEST_STEP, gwta: `read through {statement: ${DOMAIN_STATEMENT}}`, contract: {}, action },
		send: { description: TEST_STEP, gwta: "send a request", contract: { changes: [], actionType: OUTSIDE_ACTION.send }, action },
		notThat: { description: TEST_STEP, gwta: NOT_THAT_GWTA, contract: { changes: [] }, reading: READING.notThat },
		unknownWhether: { description: TEST_STEP, gwta: `unknown whether {statements: ${DOMAIN_STATEMENT}}`, contract: { changes: [] }, reading: READING.unknownWhether },
		until: { description: TEST_STEP, gwta: `until {statements: ${DOMAIN_STATEMENT}} within {${UNTIL_DURATION}}`, contract: { changes: [] }, reading: READING.until },
		ensure: { description: TEST_STEP, gwta: `ensure {outcome: ${DOMAIN_STATEMENT}}`, unique: true, contract: { changes: [] }, reading: READING.ensure },
		within: { description: TEST_STEP, gwta: `inside the page {statement: ${DOMAIN_STATEMENT}}`, contract: { changes: [] }, reading: READING.within },
		assuming: { description: TEST_STEP, gwta: `assuming {set}, {statements: ${DOMAIN_STATEMENT}}`, contract: {}, reading: READING.within, assumes: true },
		apply: { description: TEST_STEP, rules: () => RULES, fallback: true, reading: READING.apply },
	});
}

const steppers = () => createSteppers([Reads]);
/** The steps the line resolves to as a feature states it, or the refusal of its resolution. */
const resolving = (line: string) => new Resolver(steppers(), []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content: line }]));
/** The refusal the resolution of the line carries: its cause and its remedy. */
const refusalOf = async (line: string) =>
	carriedRefusal(
		await resolving(line).then(
			() => undefined,
			(err: unknown) => err,
		),
	);
const unread = (field: string, issue: string) => ({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue }, remedy: { do: REMEDY.edit, field: "statement" } });

describe("a line that takes a read statement", () => {
	it.each([
		"watching read pages",
		'watching read page "p1" of "Page" newest',
		"watching not that read pages",
		"watching unknown whether not that read pages",
		"watching read through read pages",
		"watching the pages are held",
		"watching not that the pages are fetched",
		"watching not that the held pages are read",
		"watching read pages, not that read pages",
	])("resolves `%s`, whose statements each read", async (line) => {
		const resolved = await resolving(line);
		expect(resolved.flatMap(({ featureSteps }) => featureSteps.map(({ action: { actionName } }) => actionName))).toEqual(["watching"]);
	});

	it.each([
		["a step whose contract states empty changes and a SendAction", "watching send a request", "statement", UNREAD_ISSUE.notRead],
		["a negation of a step that isn't a read", "watching not that send a request", "statement.statements", UNREAD_ISSUE.notRead],
		["a combinator over a negation of a step that isn't a read", "watching unknown whether not that send a request", "statement.statements.statements", UNREAD_ISSUE.notRead],
		["a read that holds a statement that isn't a read", "watching read through send a request", "statement.statement", UNREAD_ISSUE.notRead],
		["a second statement that isn't a read", "watching read pages, send a request", "statement", UNREAD_ISSUE.notRead],
		["a step that waits", 'watching until read pages within "5s"', "statement", UNREAD_ISSUE.waits],
		["an ensure of a waypoint", "watching ensure the pages are held", "statement", UNREAD_ISSUE.runsWayfare],
		["a step that opens a context", "watching inside the page read pages", "statement", UNREAD_ISSUE.notRead],
		["a waypoint that states a wayfare, outside a negation", "watching the pages are fetched", "statement", UNREAD_ISSUE.runsWayfare],
		[
			"a waypoint a read holds that states a wayfare, since the read proves its statement apart from a negation",
			"watching not that read through the pages are fetched",
			"statement.statements.statement",
			UNREAD_ISSUE.runsWayfare,
		],
		["a waypoint whose proof states a step that isn't a read", "watching the pages are sent", "statement", UNREAD_ISSUE.notRead],
		["a waypoint that doesn't state a proof", "watching the pages are named", "statement", UNREAD_ISSUE.unproved],
		["a waypoint whose proof states a line that doesn't resolve", "watching the pages are counted", "statement", UNREAD_ISSUE.unresolved],
		["a waypoint whose proof states a hypothesis, under which a standing query doesn't evaluate", "watching the pages are assumed held", "statement", UNREAD_ISSUE.assumes],
	])("refuses %s as its line loads, with the placeholder and the issue", async (_what, line, field, issue) => {
		expect(await refusalOf(line)).toEqual(unread(field, issue));
	});
});

const DOMAINS = mapDefinitionsToDomains(
	[
		declareDomain({ selectors: [DOMAIN_STATEMENT], schema: z.string(), written: true, description: "A statement" }),
		declareDomain({ selectors: [DOMAIN_READ_STATEMENT], schema: z.string(), written: true, statements: true, description: "Statements that read" }),
	],
	resolveOrigin,
);
const literal = (text: string) => ({ kind: EXPR.literal, text });
const READ_OF: TStatementAst = {
	functor: stepMethodName("Reads", "readOf"),
	args: [
		{ name: "id", expr: literal('p "1"') },
		{ name: "type", expr: literal("Page") },
	],
	options: ["newest"],
};
const NEGATED: TStatementAst = { functor: stepMethodName("Reads", "notThat"), args: [{ name: "statements", expr: { kind: EXPR.statement, statement: READ_OF } }], options: [] };

describe("a statement's dispatch", () => {
	it("reaches the one step that proves its functor, with each value its argument states, its options, and each statement it holds dispatched below it", () => {
		const step = featureStepOfStatement({ statement: NEGATED, line: "the negation's line" }, steppers(), DOMAINS, undefined, [3]);
		expect(step).toMatchObject({ in: "the negation's line", seqPath: [3], action: { stepperName: "Reads", actionName: "notThat", options: [] } });
		expect(step.action.stepValuesMap?.statements).toMatchObject({ term: 'read page "p \\"1\\"" of "Page" newest', origin: Origin.defined });
		const [held] = step.statements.get("statements") ?? [];
		expect(held).toMatchObject({ in: 'read page "p \\"1\\"" of "Page" newest', seqPath: [3, 0], action: { actionName: "readOf", options: ["newest"] } });
		expect(held?.action.stepValuesMap).toMatchObject({ id: { term: 'p "1"', origin: Origin.quoted }, type: { term: "Page", origin: Origin.quoted } });
	});

	it("reaches a waypoint by its outcome, and is a Resolver error step where one step doesn't prove its functor or its pattern doesn't name an argument", () => {
		// A Resolver over the steppers parses the rules they state, as a feature's load does, before a statement dispatches to one.
		const scope = steppers();
		new Resolver(scope, []);
		const applied = featureStepOfStatement({ statement: { functor: "the pages are held", args: [], options: [] }, line: "the pages are held" }, scope, DOMAINS, undefined, [0]);
		expect(applied.action).toMatchObject({ actionName: "apply", step: { rule: { outcome: "the pages are held", proof: [{ in: "read pages", action: { actionName: "read" } }] } } });
		const unproved = featureStepOfStatement({ statement: { functor: "Reads-absent", args: [], options: [] }, line: "absent" }, steppers(), DOMAINS, undefined, [0]);
		expect(unproved.action).toMatchObject(UNRESOLVED_STEP);
		const unnamed = featureStepOfStatement({ statement: { ...READ_OF, args: [{ name: "absent", expr: literal("x") }] }, line: "read page" }, steppers(), DOMAINS, undefined, [0]);
		expect(unnamed.action).toMatchObject(UNRESOLVED_STEP);
		const nested = {
			...NEGATED,
			args: [{ name: "statements", expr: { kind: EXPR.statement, statement: { functor: "Reads-absent", args: [], options: [] } } }],
		} satisfies TStatementAst;
		expect(featureStepOfStatement({ statement: nested, line: "not that absent" }, steppers(), DOMAINS, undefined, [0]).action, "a statement it holds").toMatchObject(
			UNRESOLVED_STEP,
		);
	});
});
