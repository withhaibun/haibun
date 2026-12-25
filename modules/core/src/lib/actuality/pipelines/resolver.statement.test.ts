import { describe, it, expect } from "vitest";
import * as z from "zod";

import { AStepper } from "../../steps/domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { BACKGROUNDS_HEADING } from "../../domains/feature-headings.js";
import { expand } from "../../domains/features.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { featureLineRefusal, lineMatchesNoStepRefusal, lineTermRefusal, Resolver, statementDoesNotResolve } from "./resolver.js";
import { createSteppers } from "../../domains/util.js";
import { DOMAIN_STATEMENT } from "../../domains/domains.js";
import { itemAt } from "../../domains/item-at.js";
import { quotedTerm } from "../../steps/domains/quoted-term.js";
import { CONJUNCTION_PATTERN } from "../../steps/domains/connectives.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareSteps } from "../../steps/domains/stepper.js";
import { declareDomain } from "../../domains/declared-at.js";

/** A domain that refuses each term but one, as a class expression refuses a class the ontology doesn't hold yet. */
const DOMAIN_NAMED = "named";

// A test stepper that uses a statement typed placeholder
class StatementStepper extends AStepper {
	description = "A step taking a statement, and a base step.";
	steps = declareSteps({
		meta: { description: TEST_STEP, gwta: `meta {action: ${DOMAIN_STATEMENT}}`, action: async () => Promise.resolve(OK) },
		base: { description: TEST_STEP, gwta: "base action", action: async () => Promise.resolve(OK) },
		each: { description: TEST_STEP, gwta: CONJUNCTION_PATTERN, action: async () => Promise.resolve(OK) },
		named: { description: TEST_STEP, gwta: `named {name: ${DOMAIN_NAMED}}`, action: async () => Promise.resolve(OK) },
		holds: { description: TEST_STEP, gwta: '"{item}" is in {list}', action: async () => Promise.resolve(OK) },
		prose: { description: TEST_STEP, prose: true, action: async () => Promise.resolve(OK) },
	});
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [DOMAIN_NAMED], schema: z.string(), refuses: (term) => (term === "declared" ? undefined : "isn't declared yet"), description: "A name" }),
			],
		}),
	};
}

/** The steps the feature `content` resolves to, or the refusal of its resolution. */
const resolving = (content: string) => new Resolver(createSteppers([StatementStepper]), []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content }]));
/** The first step the feature `content` resolves to. */
const stepOf = (content: string) => itemAt(itemAt(resolving(content), 0).featureSteps, 0);
/** The lines of the statements the step of `line` holds. */
const heldBy = (line: string) => [...stepOf(line).statements.values()].flat().map((held) => held.in);

describe("statement variable validation", () => {
	it("accepts valid statement expansion", () => {
		const features = asExpandedFeatures([{ path: "f1", content: "meta base action" }]);
		const steppers = createSteppers([StatementStepper]);
		const resolver = new Resolver(steppers, []);
		const resolved = resolver.resolveStepsFromFeatures(features);
		const { featureSteps } = itemAt(resolved, 0);
		expect(featureSteps.length).toBe(1);
		expect(itemAt(featureSteps, 0).action.actionName).toBe("meta");
	});
	it("rejects invalid statement expansion", () => {
		const features = asExpandedFeatures([{ path: "f1", content: "meta not-an-action" }]);
		const steppers = createSteppers([StatementStepper]);
		const resolver = new Resolver(steppers, []);
		expect(() => resolver.resolveStepsFromFeatures(features)).toThrow(statementDoesNotResolve("not-an-action", lineMatchesNoStepRefusal("not-an-action")));
	});
});

describe("a statement a line holds", () => {
	it("is parsed at load to the step it resolves to, at each depth, and each a connective joins to its own, so a reader doesn't parse the line again", () => {
		const step = stepOf("base action and meta meta base action");
		expect(step.action.actionName).toBe("each");
		const joined = step.statements.get("statements");
		expect(joined?.map(({ in: line, seqPath }) => [line, seqPath])).toEqual([
			["base action", [1, 0]],
			["meta meta base action", [1, 1]],
		]);
		expect(
			joined
				?.at(-1)
				?.statements.get("action")
				?.map(({ in: line, seqPath }) => [line, seqPath]),
		).toEqual([["meta base action", [1, 1, 0]]]);
	});

	it("refuses the feature at load, with the line's source, where a nested statement doesn't resolve", () => {
		const notResolving = lineMatchesNoStepRefusal("not-an-action");
		expect(() => resolving("base action\nmeta meta not-an-action")).toThrow(
			featureLineRefusal("f1", 2, statementDoesNotResolve("meta not-an-action", statementDoesNotResolve("not-an-action", notResolving))),
		);
	});

	it("names the background that states the line, and the line's number in it, where a background's line doesn't resolve", () => {
		const background = { base: "", name: "setup", path: "/setup.feature", content: "base action\nnot-an-action" };
		const feature = { base: "", name: "f1", path: "f1", content: `base action\n${BACKGROUNDS_HEADING}: setup` };
		const features = expand({ features: [feature], backgrounds: [background] });
		expect(() => new Resolver(createSteppers([StatementStepper]), [background]).resolveStepsFromFeatures(features)).toThrow(
			featureLineRefusal(background.path, 2, lineMatchesNoStepRefusal("not-an-action")),
		);
	});

	it("is as it is written, and is refused within quotes or backticks, which a line states a term by and not a statement", () => {
		const [soup, said] = ['"soup" is in "courses"', `${quotedTerm('"a" is in "b"')} is in "courses"`];
		for (const statement of [soup, said]) expect(heldBy(`meta ${statement}`), statement).toEqual([statement]);
		for (const written of ['"base action"', "`base action`"])
			expect(() => resolving(`meta ${written}`), written).toThrow(statementDoesNotResolve(written, lineMatchesNoStepRefusal(written)));
		expect(lineMatchesNoStepRefusal('"base action"')).toContain("without its outer quotes");
	});

	it("refuses a statement that matches no step where it is written as prose, which passes without an action", () => {
		expect(stepOf("- a list item").action.actionName, "a feature's own line is prose").toBe("prose");
		for (const prose of ["The soup is hot.", "- a list item", "[]"]) {
			const refusal = featureLineRefusal("f1", 1, statementDoesNotResolve(prose, lineMatchesNoStepRefusal(prose)));
			expect(() => resolving(`meta ${prose}`)).toThrow(refusal);
		}
	});

	it("holds a line's terms to their domains at load, and a nested statement's where it runs, after the lines that declare them", () => {
		expect(() => resolving("named undeclared")).toThrow(featureLineRefusal("f1", 1, lineTermRefusal("named undeclared", "name", "isn't declared yet")));
		const step = itemAt(itemAt(resolving("meta named undeclared"), 0).featureSteps, 0);
		expect(step.statements.get("action")?.map(({ action }) => action.actionName)).toEqual(["named"]);
	});
});
