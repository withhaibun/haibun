/**
 * The records of a text that several people edit at the same time. A `TextDraft` names the Body whose text it changes and the digest of
 * the text it starts from. A `TextDraftUpdate` holds one change of the draft, the words a person typed between two pauses, as a Yjs
 * update, which each page merges with the others in any order into the same text (collab-crdt.md).
 *
 * The records are written, read, held at a level and removed as every record is, and an instance doesn't merge them. A draft isn't read
 * more widely than the text it changes, and an update isn't read more widely than its draft or that text.
 */
import * as z from "zod";
import { LinkRelations } from "./link-relations.js";
import { PersistedVertexSchema } from "./resource-identity.js";
import { BODY_DIGEST, SOURCE_DIGEST } from "./web-annotation.js";

/** The edge from a draft, and from each of its updates, to the Body whose text it changes. */
export const DRAFT_SOURCE = LinkRelations.HAS_SOURCE.rel;
/** The edge from an update to its draft. */
export const UPDATE_DRAFT = LinkRelations.PART_OF.rel;
/** The edge from an update to whoever wrote it, which the store states. */
export const UPDATE_WRITER = LinkRelations.WAS_ATTRIBUTED_TO.rel;

/** The call an update offers, by its rel: its removal, once a saved state holds it. An instance's store declares the step. */
export const DRAFT_UPDATE_LINK = { remove: "remove" } as const;

/** The most octets of one update. An update that holds a draft's whole state is bounded by it as well, so it bounds the text of a draft. */
export const TEXT_DRAFT_UPDATE_OCTETS = 1_048_576;

/** Octets as unpadded base64url text, at most `TEXT_DRAFT_UPDATE_OCTETS` of them. */
const UpdateSchema = z
	.string()
	.regex(/^[\w-]+$/)
	.max(Math.ceil((TEXT_DRAFT_UPDATE_OCTETS * 4) / 3));

/** What a draft and an update state of the text they change: its Body, and the digest of the text as the writer read it, which a store
 *  compares with the text it holds. */
const DraftedTextShape = {
	[DRAFT_SOURCE]: z.string().min(1).describe("The id of the Body whose text it changes."),
	[SOURCE_DIGEST]: z.string().min(1).describe("The digest of the Body's text as the writer read it, which a store compares with the text it holds."),
};

export const TextDraftSchema = PersistedVertexSchema.extend({ id: z.string(), ...DraftedTextShape, generatedAtTime: z.string() });
export type TTextDraft = z.infer<typeof TextDraftSchema>;

export const TextDraftUpdateSchema = PersistedVertexSchema.extend({
	id: z.string(),
	[UPDATE_DRAFT]: z.string().min(1).describe("The id of the draft the update is part of."),
	...DraftedTextShape,
	update: UpdateSchema.describe("The change as the octets of a Yjs update, in base64url."),
	[BODY_DIGEST]: z
		.string()
		.min(1)
		.optional()
		.describe("The digest of the text a person saves, where the update holds the whole state of the draft at that text. An update without it holds words nobody has saved."),
	generatedAtTime: z.string(),
});
export type TTextDraftUpdate = z.infer<typeof TextDraftUpdateSchema>;
