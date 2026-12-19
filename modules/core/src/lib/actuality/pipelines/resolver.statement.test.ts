import { describe, it, expect } from "vitest";
import * as z from "zod";

import { AStepper } from "../../steps/domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { featureLineRefusal, lineMatchesNoStepRefusal, lineTermRefusal, Resolver, statementDoesNotResolve } from "./resolver.js";
import { createSteppers } from "../../domains/util.js";
import { DOMAIN_STATEMENT } from "../../domains/domains.js";
import { itemAt } from "../../domains/item-at.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareSteps } from "../../steps/domains/stepper.js";
import { declareDomain } from "../../domains/declared-at.js";

/** A domain whose value is a list of statements, as a conjunction's is. */
const DOMAIN_LISTED = "listed-statements";
/** A domain that refuses each term but one, as a class expression refuses a class the ontology doesn't hold yet. */
const DOMAIN_NAMED = "named";

// A test stepper that uses a statement typed placeholder
class StatementStepper extends AStepper {
	description = "A step taking a statement, and a base step.";
	steps = declareSteps({
		meta: { description: TEST_STEP, gwta: `meta {action: ${DOMAIN_STATEMENT}}`, action: async () => Promise.resolve(OK) },
		base: { description: TEST_STEP, gwta: "base action", action: async () => Promise.resolve(OK) },
		each: { description: TEST_STEP, gwta: `each of {statements: ${DOMAIN_LISTED}}`, action: async () => Promise.resolve(OK) },
		named: { description: TEST_STEP, gwta: `named {name: ${DOMAIN_NAMED}}`, action: async () => Promise.resolve(OK) },
	});
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [DOMAIN_LISTED], schema: z.string().min(1), written: true, statements: true, description: "Statements separated by commas" }),
				declareDomain({ selectors: [DOMAIN_NAMED], schema: z.string(), refuses: (term) => (term === "declared" ? undefined : "isn't declared yet"), description: "A name" }),
			],
		}),
	};
}

/** The steps the feature `content` resolves to, or the refusal of its resolution. */
const resolving = (content: string) => new Resolver(createSteppers([StatementStepper]), []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content }]));

describe("statement variable validation", () => {
	it("accepts valid statement expansion", async () => {
		const features = asExpandedFeatures([{ path: "f1", content: "meta base action" }]);
		const steppers = createSteppers([StatementStepper]);
		const resolver = new Resolver(steppers, []);
		const resolved = await resolver.resolveStepsFromFeatures(features);
		const { featureSteps } = itemAt(resolved, 0);
		expect(featureSteps.length).toBe(1);
		expect(itemAt(featureSteps, 0).action.actionName).toBe("meta");
	});
	it("rejects invalid statement expansion", async () => {
		const features = asExpandedFeatures([{ path: "f1", content: "meta not-an-action" }]);
		const steppers = createSteppers([StatementStepper]);
		const resolver = new Resolver(steppers, []);
		await expect(resolver.resolveStepsFromFeatures(features)).rejects.toThrow(statementDoesNotResolve("not-an-action", lineMatchesNoStepRefusal("not-an-action")));
	});
});

describe("a statement a line holds", () => {
	it("is parsed at load to the steps it resolves to, at each depth and in each list, so a reader doesn't parse the line again", async () => {
		const step = itemAt(itemAt(await resolving("meta each of base action, meta base action"), 0).featureSteps, 0);
		const [listed] = step.statements.get("action") ?? [];
		expect(listed?.action.actionName).toBe("each");
		expect(listed?.statements.get("statements")?.map(({ in: line, seqPath }) => [line, seqPath])).toEqual([
			["base action", [1, 0, 0]],
			["meta base action", [1, 0, 1]],
		]);
	});

	it("refuses the feature at load, with the line's source, where a nested statement or one of a list doesn't resolve", async () => {
		const notResolving = lineMatchesNoStepRefusal("not-an-action");
		await expect(resolving("base action\nmeta meta not-an-action")).rejects.toThrow(
			featureLineRefusal("f1", 2, statementDoesNotResolve("meta not-an-action", statementDoesNotResolve("not-an-action", notResolving))),
		);
		await expect(resolving("each of base action, not-an-action")).rejects.toThrow(featureLineRefusal("f1", 1, statementDoesNotResolve("not-an-action", notResolving)));
	});

	it("holds a line's terms to their domains at load, and a nested statement's where it runs, after the lines that declare them", async () => {
		await expect(resolving("named undeclared")).rejects.toThrow(featureLineRefusal("f1", 1, lineTermRefusal("named undeclared", "name", "isn't declared yet")));
		const step = itemAt(itemAt(await resolving("meta named undeclared"), 0).featureSteps, 0);
		expect(step.statements.get("action")?.map(({ action }) => action.actionName)).toEqual(["named"]);
	});
});
