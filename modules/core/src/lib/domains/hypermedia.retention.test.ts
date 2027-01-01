/**
 * The retention a type declares: the days a store keeps its ended records by their status.
 */
import { MADE_HERE } from "./record-identity.js";
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { buildResourceRels, undeclaredResourceTypeRefusal } from "./hypermedia.js";
import { retentionNotEnumRefusal, retentionNotWholeRefusal, retentionUnheldRefusal } from "./resource-rels.js";
import { mapDefinitionsToDomains } from "./domains.js";
import { Access, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "./resources.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { declareDomain } from "./declared-at.js";

const [COMPLETED, FAILED] = ["schema:CompletedActionStatus", "schema:FailedActionStatus"];

/** A type whose status is `status` and whose retention is `retention`. */
const retained = (status: z.ZodType, retention: Record<string, number>): TDomainDefinition =>
	declareDomain({
		selectors: ["delivery"],
		schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), endedAtTime: z.string().optional(), actionStatus: status }),
		description: "A delivery that a store keeps by its status",
		topology: {
			persistedAs: "Delivery",
			identity: MADE_HERE,
			accessLevel: Access.confidential,
			id: "id",
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
				endedAtTime: LinkRelations.ENDED_AT_TIME.rel,
				actionStatus: LinkRelations.ACTION_STATUS.rel,
			},
			retention,
		},
	});
const rels = (status: z.ZodType, retention: Record<string, number>) => buildResourceRels(mapDefinitionsToDomains([retained(status, retention)], resolveOrigin));
const STATUS = z.enum([COMPLETED, FAILED]);

describe("a type's retention", () => {
	it("is the days by status the type declares", () => {
		expect(rels(STATUS, { [COMPLETED]: 14, [FAILED]: 30 }).retention("Delivery")).toEqual({ [COMPLETED]: 14, [FAILED]: 30 });
	});

	it("refuses a status its status field doesn't hold, and a status field that doesn't state its values", () => {
		expect(() => rels(STATUS, { "schema:LostActionStatus": 14 })).toThrow(retentionUnheldRefusal("Delivery", ["schema:LostActionStatus"], "actionStatus", [COMPLETED, FAILED]));
		expect(() => rels(z.string(), { [COMPLETED]: 14 })).toThrow(retentionNotEnumRefusal("Delivery", "actionStatus"));
	});

	it("refuses days that aren't a whole number above 0", () => {
		for (const days of [0, -1, 1.5]) expect(() => rels(STATUS, { [COMPLETED]: days })).toThrow(retentionNotWholeRefusal("Delivery", [[COMPLETED, days]]));
	});

	it("is refused for a type the domains don't declare", () => {
		expect(() => rels(STATUS, { [COMPLETED]: 14 }).retention("Unheld")).toThrow(undeclaredResourceTypeRefusal("Unheld", "doesn't declare retention"));
	});
});
