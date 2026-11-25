import { describe, expect, it } from "vitest";
import { z } from "zod";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { Access, LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import { INSTRUMENTATION_TYPES, RETAINED_TYPES, URAKATA_LABEL, urakataTaskDomainDefinition } from "../../domains/urakata.js";
import { requireTargetTypes, tickerRefusals, type TDeclaredTicker } from "./ticker-declarations.js";

/** Domains that declare the Urakata type, which records actuality itself. */
const DOMAINS = mapDefinitionsToDomains([urakataTaskDomainDefinition]);
/** A type that declares the days its completed records are kept. */
const COMPLETED = "schema:CompletedActionStatus";
const retainedDefinition = {
	selectors: ["delivery"],
	schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), endedAtTime: z.string().optional(), actionStatus: z.enum([COMPLETED]) }),
	description: "A delivery that a store keeps by its status",
	topology: {
		persistedAs: "Delivery",
		accessLevel: Access.private,
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			endedAtTime: LinkRelations.ENDED_AT_TIME.rel,
			actionStatus: LinkRelations.ACTION_STATUS.rel,
		},
		retention: { [COMPLETED]: 14 },
	},
};
const ticker = (id: string, starts: boolean, stepper = "AStepper"): TDeclaredTicker => ({ stepper, id, targetCollection: [URAKATA_LABEL], starts });

describe("the tickers steppers declare", () => {
	it("name the instrumentation types, or each persisted type they name, and a type the domains don't declare is refused", () => {
		expect(requireTargetTypes(INSTRUMENTATION_TYPES, DOMAINS, "retention")).toEqual([URAKATA_LABEL]);
		expect(requireTargetTypes([URAKATA_LABEL], DOMAINS, "monitor")).toEqual([URAKATA_LABEL]);
		expect(() => requireTargetTypes(["Nowhere"], DOMAINS, "stray")).toThrow("the ticker stray names Nowhere, which a stepper doesn't declare as a persisted type");
		expect(() => requireTargetTypes([], DOMAINS, "empty")).toThrow("the ticker empty doesn't name a type of record");
	});

	it("name the retained types: each instrumentation type and each type that declares its retention", () => {
		expect(requireTargetTypes(RETAINED_TYPES, mapDefinitionsToDomains([urakataTaskDomainDefinition, retainedDefinition]), "retention")).toEqual([URAKATA_LABEL, "Delivery"]);
		expect(requireTargetTypes(INSTRUMENTATION_TYPES, mapDefinitionsToDomains([urakataTaskDomainDefinition, retainedDefinition]), "retention")).toEqual([URAKATA_LABEL]);
		expect(() => requireTargetTypes(RETAINED_TYPES, {}, "retention")).toThrow("the ticker retention works over the retained types, and a loaded stepper doesn't declare one");
	});

	it("are refused where they work over the instrumentation types and the domains don't declare one, as an empty list is refused", () => {
		expect(() => requireTargetTypes(INSTRUMENTATION_TYPES, {}, "retention")).toThrow(
			"the ticker retention works over the instrumentation types, and a loaded stepper doesn't declare one",
		);
	});

	it("are refused where one starts without the stepper that owns the registry, two state one id, or one names an undeclared type", () => {
		expect(tickerRefusals([ticker("quiet", false)], false, DOMAINS), "a ticker the options don't start").toEqual([]);
		expect(tickerRefusals([ticker("busy", true, "BusyStepper")], false, DOMAINS)).toEqual([
			"BusyStepper starts the ticker busy, which ticks through the urakata registry, and actuality doesn't hold one; load urakata-stepper",
		]);
		expect(tickerRefusals([ticker("twice", true, "A"), ticker("twice", false, "B")], true, DOMAINS)).toEqual([
			"the ticker twice is declared by A and B; give each ticker its own id",
		]);
		expect(tickerRefusals([{ ...ticker("stray", true), targetCollection: ["Nowhere"] }], true, DOMAINS)).toEqual([
			"the ticker stray names Nowhere, which a stepper doesn't declare as a persisted type",
		]);
	});
});
