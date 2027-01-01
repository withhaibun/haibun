/**
 * Artifact: a graph individual for something a step of actuality produced beside its own outcome.
 *
 * An artifact can be a screenshot, a recording, a page's HTML or a trace of a call. The record holds the artifact's
 * location and kind, and doesn't hold its content. An artifact is usually already a file, so its record references that
 * file. The record references the step that produced it, so actuality's artifacts are read the same way as its steps.
 */
import { MADE_HERE } from "./record-identity.js";
import * as z from "zod";
import { ArtifactTypeSchema, HAIBUN_LOG_LEVELS } from "./protocol.js";
import { ACTUALITY_FIELD, RECORDED_AT_TIME_FIELD } from "../actuality/domains/seq-path.js";
import { Access, LinkRelations, PersistedVertexSchema, SEQ_PATH_LABEL, type TDomainDefinition } from "./resources.js";
import { PROV_ENTITY } from "./vocabularies.js";
import { declareDomain } from "./declared-at.js";
import { stripTrailingSlash } from "./local-origin.js";
import { ARTIFACTS_PATH } from "./served-paths.js";

const RUN_ARTIFACT_DOMAIN = "run-artifact";

/** The route under which the instance serves the artifacts whose records its reader may read. */
export const ARTIFACTS_ROUTE = stripTrailingSlash(ARTIFACTS_PATH);

/** The sandbox flags of an artifact a step saved, wherever the artifact is shown. An artifact can hold the page a step
 *  checked, so it doesn't run a script or access an origin. It can open a link in a tab of its own. A frame states these
 *  flags as its sandbox. */
export const ARTIFACT_SANDBOX = "allow-popups allow-popups-to-escape-sandbox";

/** The Content-Security-Policy each served artifact carries, and each file of a served folder on a server that dispatches
 *  `/rpc` calls. A file opened by its address doesn't run a script on that server's origin. */
export const ARTIFACT_POLICY = `sandbox ${ARTIFACT_SANDBOX}`;

/** Returns the address of the artifact whose artifact path is `path`. */
export const artifactAddress = (path: string): string => `${ARTIFACTS_PATH}${path}`;

/** Returns the artifact path an address of this instance states, or undefined for an address of something else. */
export const artifactPathAt = (address: string): string | undefined => (address.startsWith(ARTIFACTS_PATH) ? address.slice(ARTIFACTS_PATH.length) : undefined);

export const RUN_ARTIFACT_LABEL = "Artifact";

/** Artifact field names. The schema, the topology and each writer of an artifact read them. */
export const RUN_ARTIFACT_FIELD = {
	id: "id",
	/** The artifact's kind as actuality names it, such as an image, a recording or a trace. */
	artifactType: "artifactType",
	/** Its artifact path (`artifactPathOf`), which names its file in the instance's artifact directory, and its address under ARTIFACTS_ROUTE. */
	path: "path",
	mediaType: "mediaType",
	/** The artifact's log level. An artifact of actuality's work has the level of its steps. A trace of actuality's
	 *  internal operations has a lower level. */
	level: "level",
	generatedAtTime: "generatedAtTime",
	/** The actuality feature that produced it. */
	actuality: ACTUALITY_FIELD,
	/** When this record was written. */
	recordedAtTime: RECORDED_AT_TIME_FIELD,
} as const;

/** Artifact edge names. */
export const RUN_ARTIFACT_EDGE = {
	/** The step that produced it. */
	isPartOf: "isPartOf",
} as const;

// Non-strict for the same reason as SeqPathSchema.
export const RunArtifactSchema = PersistedVertexSchema.extend({
	[RUN_ARTIFACT_FIELD.id]: z.string(),
	[RUN_ARTIFACT_FIELD.artifactType]: ArtifactTypeSchema,
	[RUN_ARTIFACT_FIELD.path]: z.string(),
	[RUN_ARTIFACT_FIELD.mediaType]: z.string(),
	[RUN_ARTIFACT_FIELD.level]: z.enum(HAIBUN_LOG_LEVELS),
	[RUN_ARTIFACT_FIELD.generatedAtTime]: z.string(),
	[RUN_ARTIFACT_FIELD.actuality]: z.string(),
	[RUN_ARTIFACT_FIELD.recordedAtTime]: z.string(),
	/** The id of the record of the step that produced the artifact, beside which a store writes the edge to that record. */
	[RUN_ARTIFACT_EDGE.isPartOf]: z.string().optional(),
});
/** An artifact as a reader names and finds it: its kind and its artifact path. */
type TArtifactLine = { kind: string; path?: string };

/** The fields an artifact's record and the artifact event it copies both hold. */
const ArtifactFieldsSchema = RunArtifactSchema.pick({ [RUN_ARTIFACT_FIELD.artifactType]: true, [RUN_ARTIFACT_FIELD.path]: true }).partial({ [RUN_ARTIFACT_FIELD.path]: true });

/** Returns an artifact's line, from its record or from the artifact event its record copies. Throws for an object that
 *  doesn't state an artifact's kind. */
export function artifactOf(artifact: Record<string, unknown>): TArtifactLine {
	const fields = ArtifactFieldsSchema.parse(artifact);
	const path = fields[RUN_ARTIFACT_FIELD.path];
	return { kind: fields[RUN_ARTIFACT_FIELD.artifactType], ...(path === undefined ? {} : { path }) };
}

export const runArtifactDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "artifact", plural: "artifacts" },
	selectors: [RUN_ARTIFACT_DOMAIN],
	schema: RunArtifactSchema,
	description:
		"Something a step of actuality produced beside its outcome, such as an image, a recording, a page or a trace. The record states where the artifact is and what kind it is. It references the step that produced it.",
	topology: {
		persistedAs: RUN_ARTIFACT_LABEL,
		identity: MADE_HERE,
		displayLabel: RUN_ARTIFACT_FIELD.path,
		accessLevel: Access.confidential,
		subClassOf: PROV_ENTITY,
		id: RUN_ARTIFACT_FIELD.id,
		instrumentation: true,
		// Actuality writes an artifact while any step is in progress, so it isn't a change a step's contract lists, the way
		// a log message isn't: this record is the durable copy of the artifact event the step emits.
		observesActuality: true,
		// A reader receives an artifact as the artifact event a step emits. This record is the durable copy of that event, so
		// announcing the write would report the artifact a second time.
		announceWrites: false,
		properties: {
			[RUN_ARTIFACT_FIELD.id]: LinkRelations.IDENTIFIER.rel,
			// The type offers each artifact type as a filter because this field is `groupedAs`. A reader doesn't write a condition for it.
			[RUN_ARTIFACT_FIELD.artifactType]: LinkRelations.CONTEXT.rel,
			[RUN_ARTIFACT_FIELD.path]: LinkRelations.ARTIFACT_PATH.rel,
			[RUN_ARTIFACT_FIELD.mediaType]: LinkRelations.MEDIA_TYPE.rel,
			[RUN_ARTIFACT_FIELD.level]: LinkRelations.CONTEXT.rel,
			[RUN_ARTIFACT_FIELD.actuality]: LinkRelations.CONTEXT.rel,
			[RUN_ARTIFACT_FIELD.generatedAtTime]: LinkRelations.GENERATED_AT_TIME.rel,
			[RUN_ARTIFACT_FIELD.recordedAtTime]: LinkRelations.RECORDED_AT_TIME.rel,
		},
		edges: { [RUN_ARTIFACT_EDGE.isPartOf]: { rel: LinkRelations.PART_OF.rel, range: SEQ_PATH_LABEL, reference: true, functional: true } },
		// The path is a column, so a store that removes an artifact's record reads by key whether another record names its file.
		sortColumns: { [RUN_ARTIFACT_FIELD.recordedAtTime]: "TIMESTAMPTZ", [RUN_ARTIFACT_FIELD.actuality]: "TEXT", [RUN_ARTIFACT_FIELD.path]: "TEXT" },
	},
});
