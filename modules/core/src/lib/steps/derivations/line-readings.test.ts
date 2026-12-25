/** How much a line that joins many statements is read: each text within it once, and no more readings than state that it has several. */
import { describe, expect, it } from "vitest";
import { DOMAIN_CLAUSE, DOMAIN_STATEMENT } from "../../domains/domains.js";
import { OK } from "../../domains/protocol.js";
import { errorDetail } from "../../domains/util.js";
import { TEST_STEP } from "../../test/test-step.js";
import { CONJUNCTION_PATTERN, DISJUNCTION_PATTERN, IMPLICATION_PATTERN, LOOSENESS, takenBy } from "../domains/connectives.js";
import type { TStepAction } from "../domains/stepper.js";
import { holdsConnective, LineReadings, MOST_READINGS, textsJoined, TOO_MANY_JOINED_REFUSAL } from "./line-readings.js";
import { phraseMatch } from "./named-vars.js";

const stepOf = (gwta: string): TStepAction => ({
	stepperName: "Kitchen",
	actionName: gwta,
	step: { description: TEST_STEP, gwta, action: () => Promise.resolve(OK) },
	options: [],
});
const PATTERNS = [
	"eat",
	`at table {table}, {statement: ${DOMAIN_STATEMENT}}`,
	`not that {statement: ${DOMAIN_CLAUSE}}`,
	`trying {statement: ${DOMAIN_STATEMENT}} within {time}`,
].map(stepOf);
const CONNECTIVES = new Map([CONJUNCTION_PATTERN, DISJUNCTION_PATTERN, IMPLICATION_PATTERN].map((pattern) => [pattern, stepOf(pattern)]));

/** A reader of `line`, and each text it looks for a step of. */
function reading(line: string) {
	const texts: string[] = [];
	const stepsOf = (text: string): TStepAction[] => {
		texts.push(text);
		return PATTERNS.flatMap((step) => {
			const values = phraseMatch(String(step.step.gwta), text)?.values;
			const joinsNothing = values !== undefined && Object.values(values).every(({ term, domain }) => takenBy(domain) !== undefined || !holdsConnective(term));
			return joinsNothing ? [{ ...step, stepValuesMap: values }] : [];
		});
	};
	return { read: new LineReadings(line, stepsOf, CONNECTIVES), texts };
}
const joined = (count: number, statement: string, words: string) => Array<string>(count).fill(statement).join(words);

/** Why a line isn't read past the bound, or undefined where it is. */
function refusedReading(line: string): string | undefined {
	try {
		reading(line).read.of(line, LOOSENESS.implication);
	} catch (e) {
		return errorDetail(e);
	}
	return undefined;
}

describe("a line that joins many statements", () => {
	const QUALIFIED = "at table 9, eat";
	it.each([
		{ of: "qualifiers that take any statement", line: joined(40, QUALIFIED, " and "), ways: MOST_READINGS },
		{ of: "a qualifier within a qualifier", line: joined(15, `at table 9, ${QUALIFIED}`, " and "), ways: MOST_READINGS },
		{ of: "`or` between statements `and` joins", line: joined(10, joined(4, "eat", " and "), " or "), ways: 1 },
		{ of: "qualifiers `or` and `and` join", line: joined(10, joined(3, QUALIFIED, " and "), " or "), ways: MOST_READINGS },
		{ of: "an implication within each implication's action", line: `${"if eat then ".repeat(40)}eat`, ways: 1 },
		{ of: "an implication within each implication's condition", line: `${"if ".repeat(25)}eat${" then eat".repeat(25)}`, ways: 1 },
		{ of: "a place that closes after its statement", line: joined(10, "trying eat and eat within 5s", " and "), ways: 1 },
		{ of: "statements of which the last doesn't read", line: `${joined(100, QUALIFIED, " and ")} and drink`, ways: 0 },
	])("holds the readings of $of, and looks once for a step of each text", ({ line, ways }) => {
		const { read, texts } = reading(line);
		expect(read.of(line, LOOSENESS.implication).filter(({ joined: statements }) => statements !== undefined)).toHaveLength(ways);
		expect(new Set(texts).size).toBe(texts.length);
	});

	it.each([
		{ of: "statements", line: joined(5000, "eat", " and ") },
		{ of: "qualifiers", line: joined(5000, QUALIFIED, " or ") },
		{ of: "a qualifier within each qualifier", line: `${"at table 9, ".repeat(5000)}eat and eat` },
		{ of: "implications", line: `${"if eat then ".repeat(5000)}eat` },
	])("is refused where it joins more $of than a parse reads", ({ line }) => expect(refusedReading(line)).toBe(TOO_MANY_JOINED_REFUSAL));

	it("reads a statement that holds a document of any length beside another", () => {
		const line = `at table "${"soup, ".repeat(500_000)}", eat or eat`;
		expect(refusedReading(line)).toBeUndefined();
	});

	it("holds each step that takes the whole line beside the ways to join it, since a term's domain can refuse a step", () => {
		const line = "eat and eat";
		const whole = ["{meal}", "eat {meal}", "{course} eat"].map(stepOf);
		const read = new LineReadings(line, (text) => (text === line ? whole : text === "eat" ? [stepOf("eat")] : []), CONNECTIVES);
		expect(read.of(line, LOOSENESS.implication).map(({ action }) => action.actionName)).toEqual([...whole.map(({ actionName }) => actionName), CONJUNCTION_PATTERN]);
	});

	it("states the texts its connectives stand between, up to an implication after one", () => {
		expect(textsJoined("eat and drink or rest and if eat then rest")).toEqual(["eat", "drink", "rest", "if eat then rest"]);
		expect(textsJoined("if eat then rest")).toEqual(["eat", "rest"]);
		expect(textsJoined("eat and and rest")).toEqual(["eat", "and rest"]);
		expect(textsJoined(joined(20_000, "eat", " and "))).toHaveLength(20_000);
	});
});
