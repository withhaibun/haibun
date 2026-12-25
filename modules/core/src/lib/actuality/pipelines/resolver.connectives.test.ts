/**
 * The one reading of a line that holds a connective: `and` binds the statements it joins more tightly than `or` does, `or` more tightly than `if … then`, and a prefix
 * more tightly than each of them. A line that reads in two ways is refused with both readings, and one that doesn't read names the text that isn't a statement.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, READING, type TFeatureStep } from "../../steps/domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { DOMAIN_CLAUSE, DOMAIN_STATEMENT, DOMAIN_TEXT, DOMAIN_TITLE } from "../../domains/domains.js";
import { declareDomain } from "../../domains/declared-at.js";
import { createSteppers } from "../../domains/util.js";
import { itemAt } from "../../domains/item-at.js";
import { NOT_THAT_GWTA } from "../../steps/domains/contract.js";
import { CONJUNCTION_PATTERN, DISJUNCTION_PATTERN, IMPLICATION_PATTERN, LIST_CONNECTIVES } from "../../steps/domains/connectives.js";
import { joinedWithinRefusal } from "../../steps/derivations/statement-ast.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { TEST_STEP } from "../../test/test-step.js";
import { featureLineRefusal, joinsNoStatementRefusal, lineMatchesNoStepRefusal, Resolver, severalReadingsRefusal, statementDoesNotResolve } from "./resolver.js";

/** A domain whose bare term holds a connective's words, as a class expression does. */
const DOMAIN_EXPRESSION = "expression";
/** A domain whose bare term holds a connective's words, and which refuses each term but one of them. */
const DOMAIN_PAIRING = "pairing";
const PAIRING = "bread and butter";
const action = () => Promise.resolve(OK);

class Kitchen extends AStepper {
	description = "The connectives, a prefix of one clause, a qualifier of any statement, and the steps they join.";
	steps = declareSteps({
		allOf: { description: TEST_STEP, gwta: CONJUNCTION_PATTERN, reading: READING.allOf },
		anyOf: { description: TEST_STEP, gwta: DISJUNCTION_PATTERN, reading: READING.anyOf },
		ifThen: { description: TEST_STEP, gwta: IMPLICATION_PATTERN, reading: READING.ifThen },
		notThat: { description: TEST_STEP, gwta: NOT_THAT_GWTA, reading: READING.notThat },
		counting: { description: TEST_STEP, gwta: `counting {statement: ${DOMAIN_CLAUSE}}`, action },
		at: { description: TEST_STEP, gwta: `at table {table}, {statement: ${DOMAIN_STATEMENT}}`, action },
		trying: { description: TEST_STEP, gwta: `trying {statement: ${DOMAIN_STATEMENT}} within {time}`, action },
		serve: { description: TEST_STEP, gwta: "serve {dish}", action },
		note: { description: TEST_STEP, gwta: `note {text: ${DOMAIN_TEXT}}`, action },
		eat: { description: TEST_STEP, gwta: "eat", action },
		rest: { description: TEST_STEP, gwta: "rest", action },
		laid: { description: TEST_STEP, gwta: "the knife and fork are laid", action },
		find: { description: TEST_STEP, gwta: `find each {expression: ${DOMAIN_EXPRESSION}}`, action },
		taste: { description: TEST_STEP, gwta: `taste {pairing: ${DOMAIN_PAIRING}}`, action },
		tasteDish: { description: TEST_STEP, gwta: "taste {dish}", fallback: true, action },
		course: { description: TEST_STEP, gwta: `Course: {title: ${DOMAIN_TITLE}}`, action },
		prose: { description: TEST_STEP, prose: true, action },
	});
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [DOMAIN_EXPRESSION], schema: z.string(), holdsConnectives: () => true, description: "An expression that joins its terms by words of its own" }),
				declareDomain({
					selectors: [DOMAIN_PAIRING],
					schema: z.string(),
					holdsConnectives: () => true,
					refuses: (term) => (term === PAIRING ? undefined : "isn't a pairing"),
					description: "Two dishes served together",
				}),
			],
		}),
	};
}

const steppers = createSteppers([Kitchen]);
const resolving = (line: string): TFeatureStep =>
	itemAt(itemAt(new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content: line }])), 0).featureSteps, 0);
/** The reading of a parsed step, with brackets around each statement it holds, at each depth. */
function readingOf({ in: line, action, statements }: TFeatureStep): string {
	const [joined] = Object.values({ ...action.stepValuesMap }).flatMap(({ domain }) => LIST_CONNECTIVES.get(domain)?.words ?? []);
	const held = [...statements.values()].flat();
	if (joined !== undefined) return held.map((one) => `[${readingOf(one)}]`).join(joined);
	return held.reduce((read, one) => read.replace(one.in, `[${readingOf(one)}]`), line);
}

describe("a line that holds a connective", () => {
	it.each([
		["eat and rest and serve soup", "[eat] and [rest] and [serve soup]"],
		["eat and rest or serve soup", "[[eat] and [rest]] or [serve soup]"],
		["eat or rest and serve soup", "[eat] or [[rest] and [serve soup]]"],
		["if eat then rest", "if [eat] then [rest]"],
		["if eat or rest then serve soup and rest", "if [[eat] or [rest]] then [[serve soup] and [rest]]"],
		["if eat then if rest then serve soup", "if [eat] then [if [rest] then [serve soup]]"],
		["if eat then rest or serve soup", "if [eat] then [[rest] or [serve soup]]"],
	])("reads `%s` by the connectives' precedence", (line, reading) => expect(readingOf(resolving(line))).toBe(reading));

	it.each([
		["not that eat and rest", "[not that [eat]] and [rest]"],
		["counting serve soup or not that not that rest", "[counting [serve soup]] or [not that [not that [rest]]]"],
		["if not that eat then rest", "if [not that [eat]] then [rest]"],
	])("reads `%s` with each prefix over the one clause after it", (line, reading) => expect(readingOf(resolving(line))).toBe(reading));

	it("reads a statement that joins others where the words after it close the place that holds it", () => {
		expect(readingOf(resolving("trying eat and rest within 5s and serve soup"))).toBe("[trying [[eat] and [rest]] within 5s] and [serve soup]");
	});

	it.each([
		['serve "soup and bread" and eat', '[serve "soup and bread"] and [eat]'],
		["note `if a then b` or eat", "[note `if a then b`] or [eat]"],
		['note {"said": "eat and rest"} and rest', '[note {"said": "eat and rest"}] and [rest]'],
		["the knife and fork are laid and eat", "[the knife and fork are laid] and [eat]"],
	])("leaves the words of a connective within a quoted or backticked term, a JSON value or a step's own words in `%s`", (line, reading) =>
		expect(readingOf(resolving(line))).toBe(reading),
	);

	it.each([
		["not that serve soup AND eat", "[not that [serve soup]] and [eat]"],
		["serve soup\tand\u00a0eat", "[serve soup] and [eat]"],
		["serve [x and eat", "[serve [x] and [eat]"],
		["serve {x: [y} and eat", "[serve {x: [y}] and [eat]"],
		["serve it`s [x and eat", "[serve it`s [x] and [eat]"],
	])("reads the connective of `%s` in either case, between any white space, and after a bracket or a backtick that nothing closes", (line, reading) => {
		const { statements } = resolving(line);
		expect(
			[...statements.values()]
				.flat()
				.map((one) => `[${readingOf(one)}]`)
				.join(" and "),
		).toBe(reading);
	});

	it.each(["Course: The soup and then the bread or cheese", "find each Dish and served some Guest", "The soup is served, and then the bread.", "- soup and bread"])(
		"is one step where `%s` is a title, a term whose domain joins its own terms, a sentence or a list item",
		(line) => {
			const { action, statements } = resolving(line);
			expect([action.actionName, statements.size]).toEqual([line.startsWith("Course") ? "course" : line.startsWith("find") ? "find" : "prose", 0]);
		},
	);
});

describe("a line that a step's term and a connective both take", () => {
	it("reads as the term where its domain takes it, and as joined statements where the domain refuses it", () => {
		expect(readingOf(resolving(`taste ${PAIRING}`))).toBe(`taste ${PAIRING}`);
		expect(readingOf(resolving("taste soup and eat"))).toBe("[taste soup] and [eat]");
	});
});

describe("a line that holds a connective is refused", () => {
	const refusing = (line: string) => () => resolving(line);
	const refusal = (message: string) => featureLineRefusal("f1", 1, message);

	it("with each reading, where it reads in two ways", () => {
		const line = 'at table "9", eat and rest';
		expect(refusing(line)).toThrow(refusal(severalReadingsRefusal(line, ['at table "9", [eat and rest]', '[at table "9", eat] and [rest]'])));
	});

	it("with three of its readings, where it reads in more ways than a parse can list", () => {
		const lineOf = (count: number) => Array<string>(count).fill('at table "9", eat').join(" and ");
		const [line, first] = [lineOf(40), `[${lineOf(1)}]`];
		const readings = [`at table "9", [${line.slice('at table "9", '.length)}]`, `${first} and [${lineOf(39)}]`, `${first} and ${first} and [${lineOf(38)}]`];
		expect(refusing(line)).toThrow(refusal(severalReadingsRefusal(line, readings)));
	});

	it("with the first text its connectives join that isn't a statement", () => {
		for (const [line, unread] of [
			["eat and drink", "drink"],
			["if thirsty then eat", "thirsty"],
			["eat or serve soup and bread", "bread"],
		] as const)
			expect(refusing(line), line).toThrow(refusal(joinsNoStatementRefusal(line, statementDoesNotResolve(unread, lineMatchesNoStepRefusal(unread)))));
	});

	it("with the statement to state as a waypoint, where a place takes one that holds together more tightly", () => {
		expect(refusing("eat and if rest then serve soup")).toThrow(refusal(joinedWithinRefusal("if rest then serve soup")));
		expect(refusing("if eat then rest and if eat then rest")).toThrow(refusal(joinedWithinRefusal("if eat then rest")));
	});

	it("where a term that isn't quoted would hold the connective", () => {
		const line = "note soup and bread";
		expect(refusing(line)).toThrow(refusal(joinsNoStatementRefusal(line, statementDoesNotResolve("bread", lineMatchesNoStepRefusal("bread")))));
	});
});
