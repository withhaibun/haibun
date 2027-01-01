/** A step as its events, its records and its result state it, where a value's domain states what a record holds in the value's place. */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, READING, type TFeatureStep, type TStepperStep } from "../../steps/domains/stepper.js";
import { OK, VERDICT } from "../../domains/protocol.js";
import { DOMAIN_CLAUSE, mapDefinitionsToDomains } from "../../domains/domains.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { createSteppers } from "../../domains/util.js";
import { itemAt } from "../../domains/item-at.js";
import { NOT_THAT_GWTA, recordChange, type TStepContract } from "../../steps/domains/contract.js";
import { CONJUNCTION_PATTERN } from "../../steps/domains/connectives.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { TEST_STEP } from "../../test/test-step.js";
import { Resolver } from "../pipelines/resolver.js";
import { OBSCURED_VALUE } from "../../steps/domains/secrets.js";
import { ActionSchema, isReturned, readAction, returnedTo, widening, withheldAt } from "../../domains/actions.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { referenceTo } from "../../records/domains/unit.js";
import { asRecorded, resultText, returnedResult, returnedValues, startRecord } from "./step-records.js";

/** A domain whose value a record leaves the part after `#` out of, as an invite's link is recorded without its token. */
const DOMAIN_TICKET = "ticket";
const COLLECTION = "Collection";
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

	it("states the values that the statement right above a step binds, and no value that one further up binds", () => {
		const call = { accessLevel: Access.unrestricted, performedBy: "did:example:a" };
		const step = { ...recorded("enter hall with my ticket"), runtimeArgs: { name: "Ada", count: 2 } };
		const started = (bound?: TFeatureStep["bound"]) =>
			startRecord("1-1", { ...step, ...(bound === undefined ? {} : { bound }) }, {}, { ranVia: "local" }, call, undefined, "2026-12-25T00:00:00.000Z");
		expect(started()).not.toHaveProperty(SEQ_PATH_FIELD.bindings);
		expect(started({ names: ["name"], readAt: Access.confidential, quotedAt: Access.confidential })).toMatchObject({ [SEQ_PATH_FIELD.bindings]: '{"name":"Ada"}' });
	});
});

/** An action of a step's own. */
const DOOR_ACTION = "Door:open";

describe("what a value that a step returned states of who reads it", () => {
	const LETTER = "letter";
	const letter = declareDomain({
		selectors: [LETTER],
		schema: z.object({ id: z.string(), accessLevel: z.enum([Access.confidential, Access.unrestricted]) }),
		description: "A letter",
		topology: {
			persistedAs: LETTER,
			identity: MADE_HERE,
			id: "id",
			noun: { one: "letter", many: "letters" },
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel, accessLevel: LinkRelations.ACCESS_LEVEL.rel },
		},
	});
	const known = mapDefinitionsToDomains([ticket, letter], resolveOrigin);
	const returning = (products: TStepContract["products"], requires: Pick<TStepperStep, "capability" | "readsAt"> = {}): TStepperStep => ({
		description: TEST_STEP,
		gwta: "return it",
		contract: { products },
		action: () => Promise.resolve(OK),
		...requires,
	});

	it("is the level that a returned record states", () => {
		expect(returnedValues(returning(LETTER), { id: "a", accessLevel: Access.unrestricted }, known)).toEqual([{ level: Access.unrestricted }]);
		expect(returnedValues(returning(LETTER, { readsAt: Access.unrestricted }), { id: "a", accessLevel: Access.confidential }, known)).toEqual([{ level: Access.confidential }]);
	});

	it("is nothing for a member of a collection that the call reads by its name, and its level for a member of another", () => {
		const named = ({ label, id }: { label: string; id: string }) => label === COLLECTION && id === "a";
		const inThe = (id: string) =>
			returnedValues(returning(LETTER), { id: "b", accessLevel: Access.confidential, [LinkRelations.CONTEXT.rel]: referenceTo(COLLECTION, id) }, known, named);
		expect([inThe("a"), inThe("c")]).toEqual([[], [{ level: Access.confidential }]]);
	});

	it("is nothing for a record that the call reads by its name, and its level for another", () => {
		const named = ({ label, id }: { label: string; id: string }) => label === LETTER && id === "a";
		const at = (id: string) => returnedValues(returning(LETTER), { id, accessLevel: Access.confidential }, known, named);
		expect([at("a"), at("b")]).toEqual([[], [{ level: Access.confidential }]]);
	});

	it("is the level the step reads at for a value that isn't a record, and confidential where the step states none", () => {
		expect(returnedValues(returning(DOMAIN_TICKET, { readsAt: Access.unrestricted }), {}, known)).toEqual([{ level: Access.unrestricted }]);
		expect(returnedValues(returning(DOMAIN_TICKET, { capability: readAction(Access.unrestricted) }), {}, known)).toEqual([{ level: Access.unrestricted }]);
		const opens = { ...returning(DOMAIN_TICKET, { capability: DOOR_ACTION }), contract: { products: DOMAIN_TICKET, changes: [recordChange(LETTER)] } };
		expect(returnedValues(opens, { accessLevel: Access.unrestricted }, known), "a value that states a level isn't a record").toEqual([{ level: Access.confidential }]);
	});

	it("is confidential and held by the step's action for a value of a read that states an action of its own in place of a level", () => {
		expect(returnedValues(returning(DOMAIN_TICKET, { capability: DOOR_ACTION }), {}, known)).toEqual([{ level: Access.confidential, heldBy: DOOR_ACTION }]);
	});

	it("is confidential and held by the step's action for a value of a step that admits a key's own root and states no level", () => {
		const admits = {
			...returning(DOMAIN_TICKET, { capability: DOOR_ACTION }),
			contract: { products: DOMAIN_TICKET, changes: [recordChange(LETTER)] },
			admitsOwnRoot: { because: "a test's key holds nothing else" },
		};
		expect(returnedValues(admits, {}, known)).toEqual([{ level: Access.confidential, heldBy: DOOR_ACTION }]);
		expect(returnedValues({ ...admits, readsAt: Access.confidential }, {}, known), "a level the step states is the value's").toEqual([{ level: Access.confidential }]);
	});

	it("states a file's data in a result's text by its media type and size", () => {
		expect(resultText({ name: "a.txt", file: "data:text/plain;base64,YQ==" })).toBe(JSON.stringify({ name: "a.txt", file: "a text/plain file of 1 bytes" }));
		expect(resultText({ text: "as written" })).toBe("as written");
	});

	it("is each field's own, and none for the products of a statement", () => {
		const fields = returnedValues(returning({ sent: LETTER, words: DOMAIN_TICKET }), { sent: { id: "a", accessLevel: Access.unrestricted }, words: TICKET }, known);
		expect(fields).toEqual([{ level: Access.unrestricted }, { level: Access.confidential }]);
		expect(returnedValues(returning({ of: "statement" }), {}, known)).toEqual([]);
	});

	it("is returned to a caller that reads at its level, or that holds the action whose holders read it", () => {
		const read = { level: Access.confidential, heldBy: ActionSchema.parse(DOOR_ACTION) };
		expect(isReturned({ level: Access.disclosed }, Access.unrestricted, [])).toBe(true);
		expect(isReturned({ level: Access.confidential }, Access.unrestricted, [DOOR_ACTION])).toBe(false);
		expect(isReturned(read, Access.unrestricted, [DOOR_ACTION])).toBe(true);
		expect(isReturned(read, Access.unrestricted, [readAction(Access.unrestricted)])).toBe(false);
		expect(isReturned(read, Access.confidential, [])).toBe(true);
	});

	it("is withheld by a verdict that states the action its caller lacks and the request of it, as the gate's refusal of that action does", () => {
		const read = { level: Access.confidential, heldBy: ActionSchema.parse(DOOR_ACTION) };
		expect(returnedTo({ level: Access.disclosed }, Access.unrestricted, [])).toEqual({ asked: readAction(Access.unrestricted), holds: true });
		expect(returnedTo({ level: Access.confidential }, Access.unrestricted, [DOOR_ACTION])).toEqual(withheldAt(Access.confidential));
		expect(withheldAt(Access.confidential)).toEqual({ asked: readAction(Access.confidential), holds: false, ...widening(readAction(Access.confidential)) });
		expect(returnedTo(read, Access.unrestricted, [DOOR_ACTION])).toEqual({ asked: DOOR_ACTION, holds: true });
		expect(returnedTo(read, Access.unrestricted, [readAction(Access.unrestricted)])).toEqual({ asked: DOOR_ACTION, holds: false, ...widening(DOOR_ACTION) });
	});

	it("leaves a result that passed and quotes a value its call doesn't read with that verdict and without the value, and a result its call reads whole", () => {
		const passed = { ok: true as const, products: { said: "a value" }, name: "a step", in: "a line", seqPath: [1] };
		expect(returnedResult(passed)).toBe(passed);
		expect(returnedResult({ ...passed, unread: Access.confidential })).toEqual({
			ok: true,
			verdict: VERDICT.proved,
			name: "a step",
			in: "a line",
			seqPath: [1],
			unread: Access.confidential,
			withheld: withheldAt(Access.confidential),
		});
		expect(returnedResult({ ...passed, ok: false, errorMessage: passed.name, unread: Access.confidential })).not.toHaveProperty("withheld");
	});
});
