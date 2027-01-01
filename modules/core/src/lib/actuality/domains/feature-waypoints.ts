/**
 * The record of a feature's relations to the waypoints it reaches (the waypoint roadmap's L3 and L6): the test case of each waypoint it
 * uses, each it defines and each it establishes, which WayfareStepper reads from the feature's resolved steps and writes into the
 * instance's store, and which the Unification view and the chain lint read back.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import * as z from "zod";
import { WAYPOINT_TERMS } from "../../domains/vocabularies.js";
import { Access, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "../../domains/resources.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { declareDomain } from "../../domains/declared-at.js";

export const FEATURE_WAYPOINTS_LABEL = "FeatureWaypoints";
/** The one level the record of a feature's waypoints is written at. */
export const FEATURE_WAYPOINTS_LEVEL = Access.unrestricted;
export const FEATURE_WAYPOINTS_DOMAIN = "feature-waypoints";

export const FeatureWaypointsSchema = PersistedVertexSchema.extend({
	/** The feature's path, as actuality's levels state it. */
	id: z.string().min(1),
	name: z.string().min(1),
	/** The source of the feature's file, which a link to its declaration reads, where a package holds the file. */
	sourcePath: z.string().min(1).optional(),
	/** The test case of each waypoint its lines ensure or apply, and of each waypoint their proofs name. */
	uses: z.array(z.string()),
	/** The test case of each waypoint whose rule it states. */
	defines: z.array(z.string()),
	/** The test case of each waypoint whose rule it states without a wayfare, whose proof its own lines make hold. */
	establishes: z.array(z.string()),
	generatedAtTime: z.iso.datetime(),
});
export type TFeatureWaypointsRecord = z.infer<typeof FeatureWaypointsSchema>;

// X-DECISION: a feature's relations to its waypoints are unrestricted, as the lines and the outcomes they name are, so a reader at each level
// reads the same Unification view.
export const featureWaypointsDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "waypoint list", plural: "waypoint lists" },
	selectors: [FEATURE_WAYPOINTS_DOMAIN],
	schema: FeatureWaypointsSchema,
	description: "A feature's relations to its waypoints: the test case of each waypoint it uses, defines and establishes.",
	topology: {
		persistedAs: FEATURE_WAYPOINTS_LABEL,
		identity: MADE_HERE,
		accessLevel: FEATURE_WAYPOINTS_LEVEL,
		type: WAYPOINT_TERMS.FeatureWaypoints,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, sourcePath: LinkRelations.SOURCE_PATH.rel },
		// A waypoint's test case is recorded as its verdict is, so a feature that hasn't run reaches one the store doesn't hold.
		edges: {
			uses: { rel: LinkRelations.USED.rel, iri: WAYPOINT_TERMS.uses, range: EARL_LABEL.testCase, reference: true },
			defines: { rel: LinkRelations.IS_RELATED_TO.rel, iri: WAYPOINT_TERMS.defines, range: EARL_LABEL.testCase, reference: true },
			establishes: { rel: LinkRelations.IS_RELATED_TO.rel, iri: WAYPOINT_TERMS.establishes, range: EARL_LABEL.testCase, reference: true },
		},
		displayLabel: "name",
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});
