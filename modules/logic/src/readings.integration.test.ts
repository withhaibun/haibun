/**
 * Each reading the logic engine holds, with each verdict a line can end with: a table of lines and whether their feature
 * passes, and the path of each record a proof writes.
 */
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, expect, it } from "vitest";
import { failWithDefaults, getDefaultWorld, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { UNTIL_RETRY_MS } from "./domains/readings.js";
import { heldWithinRefusal, lastTimeSinceSaid } from "./pipelines/prove.js";
import { whyText } from "./derivations/terms.js";
import { remedySaid } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { AStepper, READING, untilWithoutDuration, declareSteps, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/steps/domains/stepper.js";
import { DOMAIN_STATEMENT } from "@haibun/core/lib/domains/domains.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper];

/** A stepper that declares a step that reads as until without stating how long it proves its statements again. */
class UntilWithoutDuration extends AStepper {
	description = "Declares a step that reads as until without a duration";
	steps = declareSteps({ retry: { description: TEST_STEP, gwta: `retry {statements: ${DOMAIN_STATEMENT}}`, reading: READING.until } });
}

/** A stepper whose step opens a context, refuses the first `refusing` openings, and runs again once after its first result, as a person's retry at the debugger does. */
class OpensWithRerun extends AStepper implements IHasCycles {
	description = "Declares a step that opens a context and runs again once";
	openings = 0;
	private reran = false;
	constructor(private readonly refusing: number) {
		super();
	}
	cycles: IStepperCycles = {
		afterStep: ({ featureStep }) => {
			const rerunStep = featureStep.action.actionName === "opening" && !this.reran;
			if (rerunStep) this.reran = true;
			return Promise.resolve({ rerunStep });
		},
	};
	steps = declareSteps({
		opening: {
			description: TEST_STEP,
			gwta: `opening {statements: ${DOMAIN_STATEMENT}}`,
			reading: READING.within,
			context: async () => (++this.openings <= this.refusing ? { refused: "the context isn't ready" } : (run) => run()),
		},
	});
}

/** A waypoint whose wayfare doesn't make its proof hold, so `ensure It is set` is unknown. */
const UNKNOWN = `${FEATURE_HEADING.wayfare}: Unset\ngiven left as "no"\nwaypoint It is set with variable left is "yes"\n`;

/** A waypoint named `It holds`, whose proof is the statement, through which a prefix that takes one clause takes a statement that joins others. */
const naming = (proof: string): string => `${FEATURE_HEADING.wayfare}: Name\nwaypoint It holds with ${proof}\n`;

/** A call the gate refuses, since its line narrows what it holds to an action other than the one the call requires. */
const REFUSED = `holding only "Read:${Access.unrestricted}", given x as "2"`;
const LACKED = "VariablesStepper:given";
/** A line that reads its statement as refused, and whether its feature passes. */
const REFUSALS: [string, string, boolean][] = [
	["a refused call is refused", `${REFUSED} is refused`, true],
	["a refused call is refused lacking the action it lacked", `${REFUSED} is refused lacking "${LACKED}"`, true],
	["a refused call is refused as its cause", `${REFUSED} is refused as "${REFUSAL_CAUSE.lacksAction}"`, true],
	["a refused call is refused lacking its action and as its cause", `${REFUSED} is refused lacking "${LACKED}" as "${REFUSAL_CAUSE.lacksAction}"`, true],
	["a refused call isn't refused lacking another action", `${REFUSED} is refused lacking "VariablesStepper:show"`, false],
	["a refused call isn't refused as another cause", `${REFUSED} is refused as "${REFUSAL_CAUSE.egress}"`, false],
	["a refused call isn't refused where its action matches and its cause doesn't", `${REFUSED} is refused lacking "${LACKED}" as "${REFUSAL_CAUSE.egress}"`, false],
	["a refused call isn't refused where its cause matches and its action doesn't", `${REFUSED} is refused lacking "VariablesStepper:show" as "${REFUSAL_CAUSE.lacksAction}"`, false],
	["a proved call isn't refused", "passes is refused", false],
	["a refuted call isn't refused", "fails is refused", false],
	["a statement that is unknown without a refusal isn't refused", `${UNKNOWN}ensure It is set is refused`, false],
	["a cause the refusals don't state is refused as the line loads", `${REFUSED} is refused as "weather"`, false],
	[
		"the refusal's fields are the line's products",
		`given refusal as ${REFUSED} is refused lacking "${LACKED}"\nvariable refusal.action is "${LACKED}"\nvariable refusal.cause is "${REFUSAL_CAUSE.lacksAction}"`,
		true,
	],
	[
		"a line that states a refusal renders from its term as written",
		`line ${JSON.stringify(`passes is refused lacking "${LACKED}" as "${REFUSAL_CAUSE.lacksAction}"`)} renders from its term as written`,
		true,
	],
	["a scenario's heading that closes with the words is a heading", "Scenario: A second run is refused\npasses", true],
	["a line whose opening words match no step isn't the reading's", "a run nobody declared is refused", false],
	["a step that wraps a statement holds the closing words in its statement", "not that passes is refused", true],
	["a step that takes no statement doesn't read the closing words as its last value", `not that given y as "2" is refused\nvariable y is "2"`, true],
];

/** A line or lines, and whether their feature passes. */
const READINGS: [string, string, boolean][] = [
	["negation of a refuted call", "not that fails", true],
	["negation of a proved call", "not that passes", false],
	["negation of a line that doesn't resolve", "not that doesnotexist", false],
	["double negation of a proved call", "not that not that passes", true],
	["double negation of a refuted call", "not that not that fails", false],
	["negation of a line that doesn't resolve below two negations", "not that not that who's there", false],
	["four negations of a proved call", `given who as "there"\nnot that not that not that not that variable "who" is "there"`, true],
	["negation of a set variable's existence", `given wtw as 5\nnot that variable "wtw" exists`, false],
	["negation of an unset variable's existence", 'not that variable "unset" exists', true],
	["implication with a refuted condition holds", 'if variable "ghost" exists then fails', true],
	["implication with a proved condition and a proved action", `given a as 1\nif variable "a" exists then passes`, true],
	["implication with a proved condition and a refuted action", `given a as 1\nif variable "a" exists then fails`, false],
	["implication with an unknown condition is unknown, and doesn't run its action", `${UNKNOWN}if ensure It is set then passes`, false],
	["implication with a condition that doesn't resolve", "if doesnotexist then passes", false],
	["implication with an action that doesn't resolve", "if passes then doesnotexist", false],
	[
		"implication whose condition is refuted doesn't run its action",
		`given existing as 2\nScenario: Again\nif not that variable existing exists then given existing as 3\nvariable existing is 2`,
		true,
	],
	["implication nested under an implication", `given who as "there"\nif variable "who" is "there" then if not that variable "who" is "there" then fails`, true],
	["negation of a named implication with a proved condition and a refuted action", `${naming("if variable a exists then variable b exists")}given a as 1\nnot that It holds`, true],
	["negation of a named implication with a refuted condition", `${naming("if variable a exists then variable b exists")}not that It holds`, false],
	["disjunction with a proved alternative", "fails or passes", true],
	["disjunction without a proved alternative", "fails or fails", false],
	["disjunction that stops at its first proved alternative", `passes or given reached as 1\nnot that variable reached exists`, true],
	["disjunction of a conjunction, which `and` binds more tightly", "fails and passes or passes", true],
	["conjunction whose statements each hold", "passes and passes", true],
	["conjunction with a refuted statement", "passes and fails", false],
	["conjunction whose later statement reads what an earlier one set", "given counted as 2 and variable counted is less than 3", true],
	["conjunction whose later statement refutes what an earlier one set", "given counted as 4 and variable counted is less than 3", false],
	["conjunction whose statement holds a comma", 'given shown as counting matching "Haibun-show", show steps and variable shown.total is less than 1000', true],
	["conjunction that stops at its first refuted statement", "fails and given reached as 1 or not that variable reached exists", true],
	["negation of one conjunct", "not that fails and passes", true],
	["negation of a named conjunction with a refuted statement", `${naming("variable a exists and variable b exists")}given a as 1\nnot that It holds`, true],
	["the unknown of a refuted call", "unknown whether fails", false],
	["the unknown of a proved call", "unknown whether passes", false],
	["the unknown of a line that doesn't resolve", "unknown whether this line resolves to no step", false],
	["the negation of an unknown statement stays unknown", `${UNKNOWN}not that ensure It is set`, false],
	["the double negation of an unknown statement stays unknown", `${UNKNOWN}not that not that ensure It is set`, false],
	["the unknown of an unknown statement", `${UNKNOWN}unknown whether ensure It is set`, true],
	["the unknown under a negation of an unknown statement", `${UNKNOWN}unknown whether not that ensure It is set`, true],
	["the negation of the unknown of a proved call", "not that unknown whether passes", true],
	["existence over a domain", "given numbers as 1 and 2 and 3\nsome n in numbers is variable n is 2", true],
	["existence over a domain without a match", "given numbers as 1 and 2 and 3\nnot that some n in numbers is variable n is 4", true],
	["universal over a list of numbers, compared by their order", "given numbers as 1 and 2 and 10\nevery n in numbers is variable n is less than 11", true],
	["universal over a list of numbers with a refuted member", "given numbers as 1 and 2 and 10\nnot that every n in numbers is variable n is less than 3", true],
	["existence over an empty domain", "given nothing as []\nnot that some n in nothing is passes", true],
	["universal over an empty domain", "given nothing as []\nevery n in nothing is fails", true],
	["universal over a domain with a refuted member", 'given Meals as "dinner" and "lunch"\nnot that every meal in Meals is matches {meal} with "din*"', true],
	[
		"nested quantifiers",
		'given Hosts as "api.example.com"\ngiven Allowed as "example.com"\nevery host in Hosts is some domain in Allowed is matches {host} with "*{domain}"',
		true,
	],
	["a quantifier's variable doesn't stay set after it", 'given Meals as "dinner"\nevery meal in Meals is passes\nnot that variable meal exists', true],
	["existence over the steps domain", 'passes\nsome step in steps is variable step.called is "TestSteps.passes"', true],
	["universal over the steps domain", "passes\nevery step in steps is variable step.stepText exists", true],
	["a statement in quotes doesn't resolve", 'passes\nsome step in steps is "passes"', false],
	[
		"a member keeps its dots while its fields resolve",
		'passes\nsome step in steps is matches {step} with "*.*"\nsome step in steps is variable step.duration is less than 999999',
		true,
	],
	[
		"the steps domain states each record's stepper and its duration",
		'passes\nsome step in steps is variable step.stepper is "TestSteps"\nwhose "called" is "TestSteps.passes", every step in steps is variable step.duration is less than 1000',
		true,
	],
	[
		"a member's check is a negation, whose products a combinator passes on",
		'passes\nwhose "called" is "TestSteps.passes", every step in steps is not that variable step.stepper is "Haibun"',
		true,
	],
	["a step's duration is a field of its member", 'pause for 30ms\nwhose "called" is "Haibun.pause", every step in steps is variable step.duration is more than 29', true],
	[
		"a waypoint states a rule for each value of its argument, which a line proves where the proof holds",
		`declare set Meals as "dinner" and "lunch"\ngiven dinner as "cooked"\ngiven lunch as "raw"\n${FEATURE_HEADING.wayfare}: Cooked is edible\nwaypoint {meal: Meals} is edible with variable {meal} is "cooked"\n"dinner" is edible\nnot that "lunch" is edible`,
		true,
	],
	["a quantifier doesn't observe its own record, which hasn't ended", "passes\nevery step in steps is variable step.endedAtTime exists", true],
	[
		"a quantifier doesn't observe a step it is part of, which hasn't ended",
		'passes\nif passes then not that some step in steps is variable step.called is "LogicStepper.ifThen"',
		true,
	],
	["a domain that isn't registered", "every x in unknown source is passes", false],
	[
		"a combinator's filter selects a quantifier's members, which the store reads by an index",
		'passes\npasses\nexactly 2, whose "called" is "TestSteps.passes", every step in steps is variable step.called is "TestSteps.passes"',
		true,
	],
	[
		"a filter of a line selects the members of that line by its digest",
		`passes\ngiven x as 1\nexactly 1, whose "stepText" is "passes", every step in steps is variable step.called is "TestSteps.passes"`,
		true,
	],
	["a combinator's filter of a field the domain doesn't index is refused", 'passes\nwhose "verdict" is "proved", every step in steps is passes', false],
	["until holds once its statement holds", `given ready as "yes"\nuntil variable ready is "yes" within 1s`, true],
	["until is refuted where its statement doesn't hold in time", `given ready as "yes"\nnot that until variable ready is "never" within 300ms`, true],
	[
		"until runs an action again up to the condition joined to it",
		`given counted as 0\n${FEATURE_HEADING.wayfare}: Count one more\ngiven counted as counted + 1\nwaypoint the count goes on\nuntil the count goes on and variable counted is 3 within 5s\nvariable counted is 3`,
		true,
	],
	[
		"ensure runs the wayfare where the proof is refuted",
		`${FEATURE_HEADING.wayfare}: Count\ngiven runs as "1"\nwaypoint Counted with variable runs is "1"\nensure Counted\nvariable runs is "1"`,
		true,
	],
	["ensure is unknown where the wayfare doesn't prove the proof", `${UNKNOWN}given outcome as unknown whether ensure It is set\nvariable outcome.cause is "failed"`, true],
	[
		"ensure binds a waypoint's placeholder",
		`${FEATURE_HEADING.wayfare}: Greet\ngiven greeted as {who}\nwaypoint Greeted {who} with variable greeted is {who}\nensure Greeted "Ada"\nvariable greeted is "Ada"`,
		true,
	],
	["ensure of a line that isn't a waypoint", "unknown whether ensure passes", true],
	["an alternative whose quoted term holds a connective", `given pair as "a or b"\nvariable pair is "a or b" or fails`, true],
	["a waypoint applied below itself with the same arguments is unknown", `${FEATURE_HEADING.wayfare}: Loop\nensure Looped\nwaypoint Looped with fails\nensure Looped`, false],
];

describe("the readings of the logic engine", () => {
	it("returns from not that and from unknown whether a failure without a refusal's cause as its cause and seqPath, without its text", async () => {
		const failed = await passWithDefaults(`given refusal as not that fails\nvariable refusal.cause is "failed"\nmatches refusal.seqPath with "*.*"`, STEPPERS);
		expect(failed.ok, "the products of not that").toBe(true);
		const thrown = await passWithDefaults(`given thrown as unknown whether throw an exception\nvariable thrown.cause is "failed"`, STEPPERS);
		expect(thrown.ok, "a thrown error's cause").toBe(true);
		const differs = await failWithDefaults(`given refusal as not that fails\nvariable refusal.cause is "lacks-action"`, STEPPERS);
		expect(differs.ok, "a cause other than the failure's").toBe(false);
		const matched = await failWithDefaults(`given refusal as not that fails\nmatches refusal with "*"`, STEPPERS);
		expect(matched.ok, "a refusal matched as text").toBe(false);
	});

	it("types a refusal by the action its call lacked, which a claim reads in place of the refusal's text", async () => {
		const content = `given refused as unknown whether holding only "Read:${Access.unrestricted}", given x as "2"\nvariable refused.action is "VariablesStepper:given"`;
		const typed = await passWithDefaults(content, [...STEPPERS, AuthorityStepper]);
		expect(typed.ok, JSON.stringify(typed.failure)).toBe(true);
	});

	it.each(REFUSALS)("%s", async (_, content, passes) => {
		const steppers = [...STEPPERS, AuthorityStepper];
		const result = passes ? await passWithDefaults(content, steppers) : await failWithDefaults(content, steppers);
		expect(result.ok, JSON.stringify(result.failure)).toBe(passes);
	});

	it("leaves a waypoint line without a proof unknown where the feature reaches it outside a wayfare", async () => {
		const result = await failWithDefaults("waypoint Made", STEPPERS);
		expect(result.failure?.error.message).toContain(whyText("waypoint Made", VERDICT.unknown, "no_proof"));
	});

	it.each(READINGS)("%s", async (_, content, passes) => {
		const result = passes ? await passWithDefaults(content, STEPPERS) : await failWithDefaults(content, STEPPERS);
		expect(result.ok).toBe(passes);
	});

	it("reads the members of a domain under what holding only holds, and refuses a read above it with the read to request", async () => {
		const content = 'passes\nholding only "LogicStepper:every,VariablesStepper:matches", every step in steps is matches {step} with "*"';
		const result = await failWithDefaults(content, [...STEPPERS, AuthorityStepper]);
		expect(result.failure?.error.message).toContain(remedySaid({ do: "request", action: `Read:${Access.unrestricted}` }));
	});

	it("grows the step records by the same count for each quantifier whose filter selects its members, however many records the earlier quantifiers wrote", async () => {
		const quantifier = 'whose "called" is "TestSteps.passes", every step in steps is variable step.called is "TestSteps.passes"';
		const recorded = async (quantifiers: number): Promise<number> => {
			const result = await passWithDefaults(["passes", ...Array.from({ length: quantifiers }, () => quantifier)].join("\n"), STEPPERS);
			expect(result.ok, JSON.stringify(result.failure)).toBe(true);
			return (await readUpTo(result.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS)).length;
		};
		const [none, one, twelve] = [await recorded(0), await recorded(1), await recorded(12)];
		expect(twelve - none, "twelve quantifiers write twelve times the records of one").toBe(12 * (one - none));
	});

	it("refuses a line that reads as until without a duration where it resolves, naming the line, rather than end actuality at its first wait", async () => {
		const result = await failWithDefaults("retry fails", [...STEPPERS, UntilWithoutDuration]);
		expect(result.failure?.stage).toBe("Resolve");
		expect(result.failure?.error.message).toContain(untilWithoutDuration("retry fails"));
	});

	it("ends until at its deadline, however many attempts the deadline allows", { timeout: 15_000 }, async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		let now = 0;
		world.clock = { ...world.clock, now: () => now, wait: (ms) => Promise.resolve(void (now += ms)) };
		const withinMs = 1500 * UNTIL_RETRY_MS;
		const result = await testWithWorld(world, `until variable ready is "never" within ${withinMs}ms`, STEPPERS);
		expect(result.failure?.error.message).toContain(heldWithinRefusal(`until variable ready is "never" within ${withinMs}ms`, VERDICT.unknown, withinMs));
		expect(result.failure?.error.message, "and why the last attempt didn't hold").toContain(lastTimeSinceSaid('variable ready is "never"', VERDICT.unknown));
	});

	it("records an ensure with the waypoint it names, its verdict and why the proof didn't hold, so a level reads the waypoint's evidence", async () => {
		const feature = `${UNKNOWN}unknown whether ensure It is set`;
		const result = await passWithDefaults(feature, STEPPERS);
		expect(result.ok).toBe(true);
		const records = await readUpTo(result.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		const ensured = records.find((record) => record[SEQ_PATH_FIELD.stepText] === "ensure It is set");
		expect(ensured?.[SEQ_PATH_FIELD.verdict], "the waypoint's verdict").toBe(VERDICT.unknown);
		expect(String(ensured?.[SEQ_PATH_FIELD.error]), "why its proof didn't hold").toContain('variable left is "yes"');
	});

	it("proves a statement under a line, each part of the proof at its position", async () => {
		const result = await passWithDefaults(`given who as "there"\nif variable "who" is "there" then not that not that variable "who" is "there"`, STEPPERS);
		expect(result.ok).toBe(true);
		const records = await readUpTo(result.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		const lines = records
			.filter((record) => String(record[SEQ_PATH_FIELD.id]).includes(".0.1.0.2"))
			.map((record) => [String(record[SEQ_PATH_FIELD.id]).split(".0.1.0.2")[1], record[SEQ_PATH_FIELD.verdict]]);
		expect(lines.sort()).toEqual([
			["", "proved"],
			[".1", "proved"],
			[".2", "proved"],
			[".2.1", "refuted"],
			[".2.1.1", "proved"],
		]);
	});
});

describe("a step that opens a context and that a cycle runs again", () => {
	const rerun = async (refusing: number) => {
		let made: OpensWithRerun | undefined;
		class Opens extends OpensWithRerun {
			constructor() {
				super(refusing);
				made = this;
			}
		}
		const { ok } = await passWithDefaults("opening passes", [...STEPPERS, Opens]);
		return { ok, openings: made?.openings };
	};

	it("stays open where it opened", async () => {
		expect(await rerun(0)).toEqual({ ok: true, openings: 1 });
	});

	it("opens where a later opening isn't refused", async () => {
		expect(await rerun(1)).toEqual({ ok: true, openings: 2 });
	});
});
