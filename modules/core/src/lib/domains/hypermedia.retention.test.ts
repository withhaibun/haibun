/**
 * The retention a type declares: the days a store keeps its ended records by their status.
 */
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { buildResourceRels } from "./hypermedia.js";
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
			accessLevel: Access.private,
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
		expect(() => rels(STATUS, { "schema:LostActionStatus": 14 })).toThrow(
			`Delivery declares retention for schema:LostActionStatus, which actionStatus doesn't hold; name one of ${COMPLETED}, ${FAILED}`,
		);
		expect(() => rels(z.string(), { [COMPLETED]: 14 })).toThrow("Delivery declares retention by actionStatus, and its schema doesn't state the values of actionStatus as an enum");
	});

	it("refuses days that aren't a whole number above 0", () => {
		for (const days of [0, -1, 1.5])
			expect(() => rels(STATUS, { [COMPLETED]: days })).toThrow(`Delivery declares retention of ${days} days for ${COMPLETED}; state the days as a whole number above 0`);
	});

	it("is refused for a type the domains don't declare", () => {
		expect(() => rels(STATUS, { [COMPLETED]: 14 }).retention("Unheld")).toThrow("Unheld isn't a declared resource type, so it doesn't declare retention; declare the type");
	});
});
