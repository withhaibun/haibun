/** The saved waypoint type: the outcome of a waypoint and the lines of its wayfare, which WayfareStepper states again after a
 *  restart. */
import * as z from "zod";
import { PROV_PLAN, SCHEMA_HOW_TO } from "./vocabularies.js";
import { Access, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "./resources.js";
import { declareDomain } from "./declared-at.js";

export const SAVED_WAYPOINT_LABEL = "SavedWaypoint";
export const SAVED_WAYPOINT_DOMAIN = "saved-waypoint";
export const SavedWaypointSchema = PersistedVertexSchema.extend({
	/** The waypoint's outcome. */
	id: z.string(),
	lines: z.array(z.string()),
	source: z.string(),
	generatedAtTime: z.string(),
});
export type TSavedWaypoint = z.infer<typeof SavedWaypointSchema>;
/** A saved waypoint's record. It holds the outcome, the lines of the wayfare in order, and the source path. WayfareStepper
 *  reads these records as each feature starts, so a waypoint saved before a restart applies again. The type is a schema.org
 *  HowTo whose steps are the lines. */
export const savedWaypointDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [SAVED_WAYPOINT_DOMAIN],
	schema: SavedWaypointSchema,
	description: "A saved waypoint's outcome and the lines its wayfare runs. Its rule is stated again as each feature starts after a restart.",
	topology: {
		persistedAs: SAVED_WAYPOINT_LABEL,
		accessLevel: Access.private,
		type: SCHEMA_HOW_TO,
		// A waypoint's lines are the steps its wayfare takes: a PROV plan.
		subClassOf: PROV_PLAN,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, lines: LinkRelations.STEP.rel, source: LinkRelations.SOURCE_PATH.rel },
		displayLabel: "id",
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});
