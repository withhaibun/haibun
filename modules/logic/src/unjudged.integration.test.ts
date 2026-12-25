/**
 * A statement that isn't judged proves nothing, however a line negates or combines it: one that no step reads, one whose argument or context
 * doesn't read, one whose permission its caller doesn't hold, and one whose step doesn't finish. Each form below holds where its statement is
 * refuted, which the same table asserts of statements a check refuted.
 */
import { describe, expect, it } from "vitest";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import LogicStepper from "./logic-stepper.js";

/** A stepper whose steps read, and each end without a check: one throws an error that isn't a refusal, as one that loses its connection does, one requires an action, and one
 *  takes a number. */
class ReadingStepper extends AStepper {
	description = "Declares steps that read and end without a check";
	steps = declareSteps({
		stopsShort: { description: TEST_STEP, gwta: "stops short", contract: {}, action: () => Promise.reject(new Error("the connection closed")) },
		opensDrawer: { description: TEST_STEP, gwta: "the drawer is empty", capability: "ReadingStepper:open", contract: {}, action: () => Promise.resolve(OK) },
		countsTo: { description: TEST_STEP, gwta: `counts to {count: ${DOMAIN_NUMBER}}`, contract: {}, action: () => Promise.resolve(OK) },
	});
}
const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper, AuthorityStepper, ReadingStepper];

/** A statement that holds and one a check refutes, each of which only reads, as a waypoint's proof does. */
const HOLDS = 'variable who is "there"';
const DIFFERS = 'variable who is "elsewhere"';
/** A waypoint whose wayfare states no proof, so nothing judges that it was reached. */
const UNPROVED = `${FEATURE_HEADING.wayfare}: Unproved\ngiven made as 1\nwaypoint It is made\n`;
const GIVEN = `${UNPROVED}${FEATURE_HEADING.scenario}: Prove\ngiven who as "there"\ngiven numbers as 1 and 2\n`;
/** A feature that names `proof` as the waypoint `It holds`, sets the variables the statements read, and proves `line`. */
const named = (proof: string, line: string): string => `${FEATURE_HEADING.wayfare}: Name\nwaypoint It holds with ${proof}\n${GIVEN}${line}`;

/** Each way a line negates or combines a statement such that the line holds where the statement is refuted, as the feature that states it. */
const HOLDS_WHERE_REFUTED: Record<string, (statement: string) => string> = {
	negation: (statement) => `${GIVEN}not that ${statement}`,
	"three negations": (statement) => `${GIVEN}not that not that not that ${statement}`,
	"a universal over the negation": (statement) => `${GIVEN}every n in numbers is not that ${statement}`,
	"an existence of the negation": (statement) => `${GIVEN}some n in numbers is not that ${statement}`,
	"the negation of a universal": (statement) => `${GIVEN}not that every n in numbers is ${statement}`,
	"the negation of an existence": (statement) => `${GIVEN}not that some n in numbers is ${statement}`,
	"an implication as its condition": (statement) => `${GIVEN}if ${statement} then ${DIFFERS}`,
	"an implication of the negation": (statement) => `${GIVEN}if ${HOLDS} then not that ${statement}`,
	"the negation of an implication": (statement) => named(`if ${HOLDS} then ${statement}`, "not that It holds"),
	"a disjunction with the negation": (statement) => `${GIVEN}${DIFFERS} or not that ${statement}`,
	"a conjunction with the negation": (statement) => `${GIVEN}${HOLDS} and not that ${statement}`,
	"the negation of a waypoint it proves": (statement) => named(statement, "not that It holds"),
	"the negation of a waypoint proved by a disjunction with it": (statement) => named(`${DIFFERS} or ${statement}`, "not that It holds"),
	"the negation of a waypoint proved by a conjunction with it": (statement) => named(`${HOLDS} and ${statement}`, "not that It holds"),
	"a waypoint its negation proves": (statement) => named(`not that ${statement}`, "It holds"),
	"the negation of its own binding": (statement) => `${GIVEN}not that given found as ${statement}`,
};

const REFUTED: Record<string, string> = {
	"a comparison that differs": DIFFERS,
	"a pattern that doesn't match": 'matches who with "else*"',
	"the existence of a variable that isn't set": "variable neverSet exists",
	"membership of a list that doesn't hold the value": '"3" is in numbers',
};

/** The statements whose negation is refused as the feature loads, so it states no verdict. */
const REFUSED_AT_LOAD: Record<string, string> = { "a line no step reads": "whoo is there", "a waypoint without a proof": "It is made" };
const UNJUDGED: Record<string, string> = {
	"a comparison of a variable that isn't set": 'variable whoo is "there"',
	"a comparison of a property its variable doesn't hold": "variable numbers.count is less than 2",
	"a search in a variable that isn't set": 'variable whoo contains "there"',
	"an order of a variable that isn't set": "variable whoo is less than 3",
	"a pattern over a variable that isn't set": 'matches whoo with "*"',
	"membership of a set that isn't declared": '"1" is in numbres',
	"a comparison with a name that isn't set": "variable who is whoo",
	"an argument its domain refuses": 'counts to "soon"',
	"a comparison with a value the variable's domain refuses": 'variable numbers.length is "many"',
	"a list a quantifier doesn't find": "every m in numbres is variable m is 1",
	"a context that doesn't open": 'holding capability {"id": "a"} over "https://a.example/", variable who is "there"',
	"a permission its caller doesn't hold": 'holding only "Read:public", the drawer is empty',
	"a step that throws": "stops short",
	"an ensure of a line that isn't a waypoint": `ensure ${HOLDS}`,
};

const combined = (statements: Record<string, string>): [string, string, string][] =>
	Object.entries(statements).flatMap(([what, statement]) =>
		Object.entries(HOLDS_WHERE_REFUTED).map(([form, feature]): [string, string, string] => [what, form, feature(statement)]),
	);

describe("a statement a check refuted", () => {
	it.each(combined(REFUTED))("%s proves %s", async (_what, _form, feature) => {
		const { ok, failure } = await passWithDefaults(feature, STEPPERS);
		expect(ok, `${feature}\n${JSON.stringify(failure)}`).toBe(true);
	});
});

describe("a statement that isn't judged", () => {
	it.each(combined({ ...REFUSED_AT_LOAD, ...UNJUDGED }))("%s doesn't prove %s", async (_what, _form, feature) => {
		expect((await failWithDefaults(feature, STEPPERS)).ok, feature).toBe(false);
	});

	it.each(Object.entries(UNJUDGED))("%s leaves its negation unknown", async (_what, statement) => {
		const { ok, failure } = await passWithDefaults(`${GIVEN}unknown whether not that ${statement}`, STEPPERS);
		expect(ok, JSON.stringify(failure)).toBe(true);
	});
});
