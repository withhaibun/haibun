/**
 * Each reading the logic engine holds, with each verdict a line can end with: a table of lines and whether their feature
 * passes, and the path of each record a proof writes.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { describe, expect, it } from "vitest";
import { failWithDefaults, getDefaultWorld, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { statementList, UNTIL_RETRY_MS } from "./domains/readings.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { AStepper, READING, untilWithoutDuration, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { DOMAIN_STATEMENT } from "@haibun/core/lib/domains/domains.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";

const STEPPERS = [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper];

/** A stepper that declares a step that reads as until without stating how long it proves its statements again. */
class UntilWithoutDuration extends AStepper {
	description = "Declares a step that reads as until without a duration";
	steps = declareSteps({ retry: { description: TEST_STEP, gwta: `retry {statements: ${DOMAIN_STATEMENT}}`, reading: READING.until } });
}

/** A step that reads its statement within a resource one caller holds at a time, as a browser session holds its page: a call
 *  nested in the chain that holds it acts at once, and any other waits its turn. */
class HeldWithin extends AStepper {
	description = "Proves statements within a resource one caller holds at a time";
	readonly #holding = new AsyncLocalStorage<true>();
	#queue: Promise<unknown> = Promise.resolve();
	#held<T>(run: () => Promise<T>): Promise<T> {
		if (this.#holding.getStore() === true) return run();
		const turn = this.#queue.then(() => this.#holding.run(true, run));
		this.#queue = turn.catch((): void => undefined);
		return turn;
	}
	steps = declareSteps({
		heldWithin: {
			description: TEST_STEP,
			gwta: `within the held resource, {what: ${DOMAIN_STATEMENT}}`,
			reading: READING.within,
			context: () => Promise.resolve(<T>(run: () => Promise<T>) => this.#held(run)),
		},
		touchHeld: { description: TEST_STEP, exact: "touch the held resource", action: () => this.#held(() => Promise.resolve(actionOK())) },
	});
}

/** A line or lines, and whether their feature passes. */
const READINGS: [string, string, boolean][] = [
	["negation of a refuted call", "didn't fails", true],
	["negation of a proved call", "didn't passes", false],
	["negation of a line that doesn't resolve", "didn't doesnotexist", false],
	["double negation of a proved call", "didn't didn't passes", true],
	["double negation of a refuted call", "didn't didn't fails", false],
	["negation of a line that doesn't resolve below two negations", "didn't didn't who's there", false],
	["four negations of a proved call", 'set who to "there"\ndidn\'t didn\'t didn\'t didn\'t variable "who" is "there"', true],
	["negation of a set variable's existence", 'set wtw to 5\ndidn\'t variable "wtw" exists', false],
	["negation of an unset variable's existence", 'didn\'t variable "unset" exists', true],
	["implication with a refuted condition holds", 'didn\'t where variable "ghost" exists, passes', false],
	["implication with a proved condition and a proved action", 'set a to 1\ndidn\'t where variable "a" exists, passes', false],
	["implication with a proved condition and a refuted action", 'set a to 1\ndidn\'t where variable "a" exists, fails', true],
	["implication nested under an implication", 'set who to "there"\nwhere variable "who" is "there", where didn\'t variable "who" is "there", passes', true],
	["disjunction with a proved alternative", "any of fails, passes", true],
	["disjunction without a proved alternative", "any of fails, fails", false],
	["maybe holds whatever its statement's verdict", "maybe fails\nmaybe passes\ndidn't didn't maybe this line resolves to no step", true],
	["repetition with a condition that doesn't resolve", "whenever doesnotexist, ends with OK", false],
	["repetition with an action that doesn't resolve", "whenever passes, doesnotexist", false],
	["repetition whose action is refuted", "didn't whenever passes, fails", true],
	["repetition whose condition is refuted", "whenever didn't passes, fails", true],
	["repetition until its condition is refuted", 'whenever didn\'t variable "fresh" exists, set fresh to 1\nvariable "fresh" is "1"', true],
	["repetition that doesn't run its action", 'set existing to 2\nwhenever didn\'t variable "existing" exists, set existing to 3\nvariable "existing" is "2"', true],
	["repetition that doesn't run its refuted action", 'set existing to 2\nwhenever didn\'t variable "existing" exists, fails', true],
	["existence over a domain", 'set of numbers is [1, 2, 3]\nsome n in numbers is where set temp to {n}, variable temp is "2"', true],
	["existence over a domain without a match", "set of numbers is [1, 2, 3]\ndidn't some n in numbers is where set temp to {n}, variable temp is 4", true],
	["existence over an empty domain", "set of nothing as [string]\ndidn't some n in nothing is passes", true],
	["universal over an empty domain", "set of nothing as [string]\nevery n in nothing is fails", true],
	["universal over a domain with a refuted member", 'set of Meals is ["dinner", "lunch"]\ndidn\'t every meal in Meals is matches {meal} with "din*"', true],
	[
		"nested quantifiers",
		'set of Hosts is ["api.example.com"]\nset of Allowed is ["example.com"]\nevery host in Hosts is some domain in Allowed is matches {host} with "*{domain}"',
		true,
	],
	["a quantifier's variable doesn't stay set after it", 'set of Meals is ["dinner"]\nevery meal in Meals is passes\ndidn\'t variable meal exists', true],
	["existence over the steps domain", 'passes\nsome step in steps is variable step.called is "TestSteps.passes"', true],
	["universal over the steps domain", "passes\nevery step in steps is variable step.stepText exists", true],
	["a quoted statement under a quantifier is proved", 'passes\nsome step in steps is "variable step.duration is more than 999999"', false],
	["a quoted statement under every is proved", 'passes\nevery step in steps is "variable step.duration is more than 999999"', false],
	[
		"a member keeps its dots while its fields resolve",
		'passes\nsome step in steps is matches {step} with "*.*"\nsome step in steps is variable step.duration is less than 999999',
		true,
	],
	[
		"the steps domain states each record's stepper and its duration",
		'passes\nsome step in steps is variable step.stepper is "TestSteps"\nevery step in steps is where variable step.called is "TestSteps.passes", variable step.duration is less than 1000',
		true,
	],
	[
		"a step's duration is a field of its member",
		'pause for 30ms\nevery step in steps is where variable step.called is "Haibun.pause", variable step.duration is more than 29',
		true,
	],
	[
		"a universal states a rule whose head a line proves where its body holds",
		'set of Meals is ["dinner", "lunch"]\nset dinner to "cooked"\nfor every {meal: Meals} where variable {meal} is "cooked", {meal} is edible\n"dinner" is edible\ndidn\'t "lunch" is edible',
		true,
	],
	["a quantifier doesn't observe its own record, which hasn't ended", "passes\nevery step in steps is variable step.endedAtTime exists", true],
	[
		"a quantifier doesn't observe a step it is part of, which hasn't ended",
		'passes\nwhere passes, didn\'t some step in steps is variable step.called is "LogicStepper.where"',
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
		'passes\nset x to 1\nexactly 1, whose "stepText" is "passes", every step in steps is variable step.called is "TestSteps.passes"',
		true,
	],
	["a combinator's filter of a field the domain doesn't index is refused", 'passes\nwhose "verdict" is "proved", every step in steps is passes', false],
	["until holds once its statement holds", 'set ready to "yes"\nuntil variable ready is "yes" within 1s', true],
	["until is refuted where its statement doesn't hold in time", 'set ready to "yes"\ndidn\'t until variable ready is "never" within 300ms', true],
	[
		"ensure runs the wayfare where the proof is refuted",
		`${FEATURE_HEADING.wayfare}: Count\nset runs to "1"\nwaypoint Counted with variable runs is "1"\nensure Counted\nvariable runs is "1"`,
		true,
	],
	[
		"ensure is unknown where the wayfare doesn't prove the proof",
		`${FEATURE_HEADING.wayfare}: Unset\nset left to "no"\nwaypoint It is set with variable left is "yes"\nset outcome from maybe ensure It is set\nvariable outcome.verdict is "unknown"`,
		true,
	],
	[
		"ensure binds a waypoint's placeholder",
		`${FEATURE_HEADING.wayfare}: Greet\nset greeted to {who}\nwaypoint Greeted {who} with variable greeted is {who}\nensure Greeted "Ada"\nvariable greeted is "Ada"`,
		true,
	],
	["ensure of a line that isn't a waypoint", "didn't ensure passes", true],
	["an alternative whose quoted term holds a comma", 'set pair to "a,b"\nany of variable pair is "a,b", fails', true],
	["an alternative that quotes a combinator holding a comma", 'any of fails, "at least 1, show steps"', true],
	["a waypoint applied below itself with the same arguments is unknown", `${FEATURE_HEADING.wayfare}: Loop\nensure Looped\nwaypoint Looped with fails\nensure Looped`, false],
];

describe("the readings of the logic engine", () => {
	it("returns from didn't why its statement didn't hold, as a refused call's error text and seqPath, which a feature that expects a failure matches", async () => {
		const refusal = await passWithDefaults('set refusal from didn\'t fails\nvariable refusal.refusal is "test fail"\nmatches refusal.seqPath with "*.*"', STEPPERS);
		expect(refusal.ok, "not's products").toBe(true);
		const thrown = await passWithDefaults('set thrown from didn\'t throw an exception\nmatches thrown.refusal with "the step threw: *"', STEPPERS);
		expect(thrown.ok, "a thrown error's message").toBe(true);
		const differs = await failWithDefaults("set refusal from didn't fails\nmatches refusal.refusal with \"*isn't permitted*\"", STEPPERS);
		expect(differs.ok, "a refusal other than the expected error").toBe(false);
	});

	it("types a refusal by the action its call lacked, which a claim reads in place of the refusal's text", async () => {
		const content = 'set refused from maybe holding only "Read:public", set x to "2"\nvariable refused.lacksAction is "VariablesStepper:set"';
		const typed = await passWithDefaults(content, [...STEPPERS, AuthorityStepper]);
		expect(typed.ok, JSON.stringify(typed.failure)).toBe(true);
	});

	it.each(READINGS)("%s", async (_, content, passes) => {
		const result = passes ? await passWithDefaults(content, STEPPERS) : await failWithDefaults(content, STEPPERS);
		expect(result.ok).toBe(passes);
	});

	it("reads the members of a domain under what holding only holds, and refuses a read above it with the read to request", async () => {
		const content = 'passes\nholding only "LogicStepper:every,VariablesStepper:matches", every step in steps is matches {step} with "*"';
		const result = await failWithDefaults(content, [...STEPPERS, AuthorityStepper]);
		expect(result.failure?.error.message).toContain("request Read:public from a key that delegates it");
	});

	it("grows the step records by the same count for each quantifier whose filter selects its members, however many records the earlier quantifiers wrote", async () => {
		const quantifier = 'whose "called" is "TestSteps.passes", every step in steps is variable step.called is "TestSteps.passes"';
		const recorded = async (quantifiers: number): Promise<number> => {
			const result = await passWithDefaults(["passes", ...Array.from({ length: quantifiers }, () => quantifier)].join("\n"), STEPPERS);
			expect(result.ok, JSON.stringify(result.failure)).toBe(true);
			return (await readUpTo(result.world.shared.getStore(), { label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS)).length;
		};
		const [none, one, twelve] = [await recorded(0), await recorded(1), await recorded(12)];
		expect(twelve - none, "twelve quantifiers write twelve times the records of one").toBe(12 * (one - none));
	});

	it("refuses a line that reads as until without a duration where it resolves, naming the line, rather than end actuality at its first wait", async () => {
		const result = await failWithDefaults("retry fails", [...STEPPERS, UntilWithoutDuration]);
		expect(result.failure?.stage).toBe("Resolve");
		expect(result.failure?.error.message).toContain(untilWithoutDuration("retry fails"));
	});

	it("runs the calls of a statement nested within a held resource in the chain that holds it, so they don't wait behind their own context", { timeout: 15_000 }, async () => {
		const steppers = [...STEPPERS, HeldWithin];
		const lines = ["within the held resource, until touch the held resource within 1s", "within the held resource, within the held resource, touch the held resource"];
		for (const line of lines) expect((await passWithDefaults(line, steppers)).ok, line).toBe(true);
		const waypoints = lines.flatMap((line, at) => [`${FEATURE_HEADING.wayfare}: Touch ${at}`, `waypoint Touched ${at} with ${line}`, `ensure Touched ${at}`]);
		const proved = await passWithDefaults(waypoints.join("\n"), steppers);
		expect(proved.ok, JSON.stringify(proved.failure)).toBe(true);
	});

	it("ends until at its deadline, however many attempts the deadline allows", { timeout: 15_000 }, async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		let now = 0;
		world.clock = { ...world.clock, now: () => now, wait: (ms) => Promise.resolve(void (now += ms)) };
		const withinMs = 1500 * UNTIL_RETRY_MS;
		const result = await testWithWorld(world, `until variable ready is "never" within ${withinMs}ms`, STEPPERS);
		expect(result.failure?.error.message).toContain(`didn't hold within ${withinMs}ms`);
		expect(result.failure?.error.message, "and why the last attempt didn't hold").toContain('the last time since `variable ready is "never"` is refuted:');
	});

	it("proves a statement under a line, each part of the proof at its position", async () => {
		const result = await passWithDefaults('set who to "there"\nwhere variable "who" is "there", didn\'t didn\'t variable "who" is "there"', STEPPERS);
		expect(result.ok).toBe(true);
		const records = await readUpTo(result.world.shared.getStore(), { label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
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

describe("a list of statements", () => {
	it("is separated at its commas, apart from a comma inside a quoted or backticked term or a JSON value", () => {
		expect(statementList('fails, variable pair is "a,b", `x,y`, set j to {"a": 1, "b": [2, 3]}')).toEqual([
			"fails",
			'variable pair is "a,b"',
			"`x,y`",
			'set j to {"a": 1, "b": [2, 3]}',
		]);
		expect(statementList('"at least 1, show steps", passes')).toEqual(['"at least 1, show steps"', "passes"]);
	});
});
