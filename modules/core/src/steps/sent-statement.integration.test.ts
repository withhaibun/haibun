/**
 * A statement that this instance sends to another host states each name's value, apart from a name that the statement itself binds there, and one that isn't set here is refused before anything is
 * sent. The other host fills each name that it receives with a variable of its own, so a name sent as it is would read that host's variable.
 */
import { describe, expect, it } from "vitest";
import { errorDetail } from "../lib/domains/util.js";
import { boundTo } from "../lib/domains/lists.js";
import { namesNothingRefusal, MISSTATED, mixedNamesRefusal, StepArguments } from "../lib/steps/pipelines/populate-action-args.js";
import { placeholderUnsetSaid } from "../lib/actuality/pipelines/feature-variables.js";
import { SECRET_IN_NAME } from "../lib/steps/domains/value-text.js";
import { quotedTerm } from "../lib/steps/domains/quoted-term.js";
import { validatedFeatureStep } from "../lib/steps/pipelines/call-step.js";
import { runRegistry } from "../lib/steps/pipelines/step-registry.js";
import { passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";

/** What this instance holds: a text, a record, a text that holds a name in braces, one that ends with a backslash, a number and a secret. */
const HELD = [
	'given held as "Ada"',
	'given note as {"id": "n1"}',
	'given braced as "\\{theirs}"',
	`given ends as ${quotedTerm("a\\")}`,
	"given n as 5",
	'given password as "hidden"',
];

async function sender() {
	const { ok, world, failure } = await passWithDefaults(HELD.join("\n"), [Haibun, VariablesStepper, LogicStepper]);
	expect(ok, failure?.error.message).toBe(true);
	const steppers = world.runtime.steppers ?? [];
	/** The statement that another host receives for `statement`, stated within one of this instance's where `within` binds a member. */
	return async (statement: string, within = (step: ReturnType<typeof validatedFeatureStep>) => step): Promise<unknown> => {
		const step = validatedFeatureStep(runRegistry(world).named("Haibun-onHost"), { hostId: 2, statement }, [0, 4], world, steppers);
		return (await new StepArguments(world, within(step)).sent()).statement;
	};
}

describe("a statement sent to another host", () => {
	it.each([
		["a name in braces within a text", 'variable x is "a {held}"', 'variable x is "a Ada"'],
		["a name", "variable x is held", 'variable x is "Ada"'],
		["a path into a record", 'variable x contains "{note.id}"', 'variable x contains "n1"'],
		["a variable's name that a name in braces makes", "variable {held} exists", "variable Ada exists"],
		["the name that a line binds", 'given {held} as "1"', 'given Ada as "1"'],
		["a set's members", 'declare set people as "{held}" and "Grace"', 'declare set people as "Ada" and "Grace"'],
		["a sum", "given m as n + 1", "given m as 6"],
		["a name in braces that a value holds, which is text", "variable x is braced", 'variable x is "\\{theirs}"'],
		["a name in braces after a backslash, which is text", 'variable x is "\\{held}"', 'variable x is "\\{held}"'],
	])("states the value of %s", async (_name, statement, sent) => {
		expect(await (await sender())(statement)).toBe(sent);
	});

	it.each([
		["a quantifier's member", "every y in people is variable x is y", "every y in people is variable x is y"],
		["a member within a text, beside a name of this instance's", 'some y in people is variable x is "{y} and {held}"', 'some y in people is variable x is "{y} and Ada"'],
		["a member of the name that this instance holds a value under", "every held in people is variable x is held", "every held in people is variable x is held"],
		[
			"a name bound by a statement before it",
			'if given y as "1" and variable y is "{y}" then variable x is "1"',
			'if given y as "1" and variable y is "{y}" then variable x is "1"',
		],
		["a name bound by a condition", 'if given y as "1" then variable x is y', 'if given y as "1" then variable x is y'],
		["a sum with a name of this instance's in braces", "every y in people is given m as y + {n}", "every y in people is given m as y + 5"],
	])("keeps %s, which the statement binds there", async (_name, statement, sent) => {
		expect(await (await sender())(statement)).toBe(sent);
	});

	it.each([
		["a name in braces", 'variable x is "{theirs}"', placeholderUnsetSaid("theirs")],
		["a name in braces within a text", 'variable x is "a {theirs}"', placeholderUnsetSaid("theirs")],
		["a name", "variable x is theirs", namesNothingRefusal("theirs")],
		["a variable's name that a name in braces makes", "variable {theirs} exists", placeholderUnsetSaid("theirs")],
		["the name that a line binds", 'given {theirs} as "1"', placeholderUnsetSaid("theirs")],
		["a set's member", 'declare set people as "{theirs}"', placeholderUnsetSaid("theirs")],
		["a name that a statement after it binds", 'if variable x is theirs and given theirs as "1" then variable x is "1"', namesNothingRefusal("theirs")],
		["a name that only the other alternative binds", 'if given theirs as "1" or variable x is theirs then variable x is "1"', namesNothingRefusal("theirs")],
		["a sum of a member and this instance's name", "every y in people is given m as y + n", mixedNamesRefusal("n")],
		["a value that would state the member after it as text", 'every y in people is variable x is "{ends}{y}"', MISSTATED],
	])("is refused before it is sent for %s that isn't set here", async (_name, statement, refused) => {
		const sending = (await sender())(statement).then(String, errorDetail);
		expect(await sending).toContain(refused);
	});

	it("is refused where a secret would fill a name in it, as a line that runs here is", async () => {
		expect(await (await sender())("variable {password} exists").then(String, errorDetail)).toContain(SECRET_IN_NAME);
	});

	it("states the member that a statement of this instance binds around it", async () => {
		const send = await sender();
		expect(await send('variable x is "{y.name}"', (step) => boundTo(step, "y", { id: "y1", name: "Grace" }))).toBe('variable x is "Grace"');
	});
});
