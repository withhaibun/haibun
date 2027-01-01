/**
 * Discovery reads the concern catalog built once for each set of registered domains, and builds it again once a domain is
 * registered (PF35, CP7R3).
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { getDefaultWorld } from "../../test/lib.js";
import { registerDomains } from "../../domains/domains.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { concernCatalogOf } from "./discover-steps.js";
import { pageTargetDeclaredTwiceRefusal } from "../../domains/hypermedia.js";
import { declareDomain, declareTargets } from "../../domains/declared-at.js";
import { AStepper, declareSteps } from "../domains/stepper.js";
import { SHU_VOCABULARY } from "../../domains/vocabularies.js";
import { STEP_DEFINITIONS_LIST } from "./discover-steps.js";
import { listedProducts, matchingItems } from "../../domains/lists.js";

describe("the concern catalog discovery reads", () => {
	it("is built once while the registered domains don't change, and again once a domain is registered", () => {
		const world = getDefaultWorld();
		const catalog = concernCatalogOf(world);
		expect(concernCatalogOf(world), "the held catalog").toBe(catalog);
		registerDomains(world, [
			[
				declareDomain({
					selectors: ["Gadget"],
					schema: z.object({ id: z.string(), name: z.string(), generatedAtTime: z.string() }),
					description: "A gadget a test declares",
					topology: {
						persistedAs: "Gadget",
						identity: MADE_HERE,
						id: "id",
						accessLevel: Access.confidential,
						properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel },
					},
				}),
			],
		]);
		const rebuilt = concernCatalogOf(world);
		expect(rebuilt).not.toBe(catalog);
		expect(Object.keys(rebuilt.persisted)).toContain("Gadget");
		expect(rebuilt.persisted.Gadget?.identity, "a type states what identifies its records").toEqual(MADE_HERE);
		const products = { steps: [], steppers: [], domains: {}, concerns: rebuilt, predicates: [], total: 0, saturated: false };
		const read = (text: string) => listedProducts(products, STEP_DEFINITIONS_LIST, [{ listing: matchingItems(text) }], false);
		expect(read("gadget"), "a caller that names a type reads its concern").toMatchObject({ products: { concerns: { persisted: { Gadget: expect.anything() } } } });
		expect(Object.keys((read("gadget") as { products: { concerns: typeof rebuilt } }).products.concerns.persisted)).toEqual(["Gadget"]);
		expect((read("no such type") as { products: { concerns: typeof rebuilt } }).products.concerns.persisted).toEqual({});
	});
});

const { declarations } = declareTargets(SHU_VOCABULARY, {
	"chat-submit": { keyed: false, description: "The control that sends the question a reader wrote" },
	"graph-node": { keyed: true, description: "A node of the graph's reading, by the node's id" },
});

/** A stepper whose views state the page targets `declarations` declares. */
class TargetsStepper extends AStepper {
	description = "Declares page targets";
	cycles = { getConcerns: () => ({ targets: declarations }) };
	steps = declareSteps({});
}

describe("the page targets of the concern catalog", () => {
	it("states each target the steppers declare by its concern, without its origin, and refuses a concern declared twice", () => {
		const world = getDefaultWorld();
		world.runtime.steppers = [new TargetsStepper()];
		expect(concernCatalogOf(world).targets).toEqual({
			"shu:chat-submit": { concern: "shu:chat-submit", keyed: false, description: "The control that sends the question a reader wrote" },
			"shu:graph-node": { concern: "shu:graph-node", keyed: true, description: "A node of the graph's reading, by the node's id" },
		});
		const twice = getDefaultWorld();
		twice.runtime.steppers = [new TargetsStepper(), new TargetsStepper()];
		expect(() => concernCatalogOf(twice)).toThrow(pageTargetDeclaredTwiceRefusal("shu:chat-submit"));
	});

	it("leaves the targets out of a narrowed read of the definitions, since a step doesn't name a target", () => {
		const world = getDefaultWorld();
		world.runtime.steppers = [new TargetsStepper()];
		const { persisted, references, targets } = concernCatalogOf(world);
		const narrowed = STEP_DEFINITIONS_LIST.narrows?.concerns?.([], { steps: [], domains: {}, concerns: { persisted, references, targets } }, []);
		expect(narrowed).toEqual({ persisted: {}, references: {}, targets: {} });
	});
});
