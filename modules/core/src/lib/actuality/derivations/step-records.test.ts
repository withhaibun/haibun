/** A step as its events, its records and its result state it, where a value's domain states what a record holds in the value's place. */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, READING, type TFeatureStep } from "../../steps/domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { DOMAIN_CLAUSE, mapDefinitionsToDomains } from "../../domains/domains.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { createSteppers } from "../../domains/util.js";
import { itemAt } from "../../domains/item-at.js";
import { NOT_THAT_GWTA } from "../../steps/domains/contract.js";
import { CONJUNCTION_PATTERN } from "../../steps/domains/connectives.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { TEST_STEP } from "../../test/test-step.js";
import { Resolver } from "../pipelines/resolver.js";
import { OBSCURED_VALUE } from "../../steps/domains/secrets.js";
import { Access } from "../../domains/resources.js";
import { SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { asRecorded, startRecord } from "./step-records.js";

/** A domain whose value a record leaves the part after `#` out of, as an invite's link is recorded without its token. */
const DOMAIN_TICKET = "ticket";
const TOKEN = "0b7e";
const TICKET = `/door#${TOKEN}`;
const SECRET = "a-held-secret";
const ticket = declareDomain({
	selectors: [DOMAIN_TICKET],
	schema: z.string(),
	recordedAs: (value) => itemAt(String(value).split("#"), 0),
	description: "A ticket, whose part after # its records leave out",
});
const domains = mapDefinitionsToDomains([ticket], resolveOrigin);

class Door extends AStepper {
	description = "A step that takes a ticket, a prefix and the connective that hold it.";
	steps = declareSteps({
		enter: { description: TEST_STEP, gwta: `enter {place} with {ticket: ${DOMAIN_TICKET}}`, action: () => Promise.resolve(OK) },
		notThat: { description: TEST_STEP, gwta: NOT_THAT_GWTA, reading: READING.notThat },
		allOf: { description: TEST_STEP, gwta: CONJUNCTION_PATTERN, reading: READING.allOf },
		counting: { description: TEST_STEP, gwta: `counting {statement: ${DOMAIN_CLAUSE}}`, action: () => Promise.resolve(OK) },
	});
	cycles = { getConcerns: () => ({ domains: [ticket] }) };
}
const steppers = createSteppers([Door]);
const recorded = (line: string): TFeatureStep =>
	asRecorded(itemAt(itemAt(new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content: line }])), 0).featureSteps, 0), domains, []);

describe("a step as its records state it", () => {
	it("states what the domain of a value records in the value's place, and each other word as the line writes it", () => {
		expect(recorded(`enter "${TICKET}" with "${TICKET}"`).in).toBe(`enter "${TICKET}" with "/door"`);
		expect(recorded(`enter hall with "${TICKET}"`)).toMatchObject({ in: 'enter hall with "/door"', action: { stepValuesMap: { ticket: { term: "/door" } } } });
	});

	it("states it in each statement that the line holds, at each depth", () => {
		const { in: line, action } = recorded(`counting enter hall with "${TICKET}" and not that enter hall with "${TICKET}"`);
		expect(line).toBe('counting enter hall with "/door" and not that enter hall with "/door"');
		expect(JSON.stringify(action.stepValuesMap)).not.toContain(TOKEN);
	});

	it("states a line whose values it replaces nothing of as the line is written", () => {
		expect(recorded("enter hall  with my ticket").in).toBe("enter hall  with my ticket");
	});

	it("records the values a statement binds, each as its domain states and with each secret obscured", () => {
		const held = { ...recorded("enter hall with my ticket"), runtimeArgs: { pass: TICKET, who: SECRET, count: 2 }, argDomains: { pass: DOMAIN_TICKET } };
		expect(asRecorded(held, domains, [SECRET]).runtimeArgs).toEqual({ pass: "/door", who: OBSCURED_VALUE, count: 2 });
	});

	it("states the values that the statement right above a step binds, at no wider a level than that statement read them at, and no value that one further up binds", () => {
		const call = { accessLevel: Access.public, performedBy: "did:example:a", turnCeiling: undefined };
		const step = { ...recorded("enter hall with my ticket"), runtimeArgs: { name: "Ada", count: 2 } };
		const started = (bound?: TFeatureStep["bound"]) =>
			startRecord("1-1", { ...step, ...(bound === undefined ? {} : { bound }) }, {}, { ranVia: "local" }, call, undefined, "2026-12-25T00:00:00.000Z");
		expect(started()).toMatchObject({ accessLevel: Access.public });
		expect(started()).not.toHaveProperty(SEQ_PATH_FIELD.bindings);
		expect(started({ names: ["name"], readAt: Access.private })).toMatchObject({ accessLevel: Access.private, [SEQ_PATH_FIELD.bindings]: '{"name":"Ada"}' });
	});
});
