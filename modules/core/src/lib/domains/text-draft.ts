/**
 * The records of a text that several people edit at the same time. A `TextDraft` names the Body whose text it changes and the digest of
 * the text it starts from. A `TextDraftUpdate` holds one change of the draft, the words a person typed between two pauses, as a Yjs
 * update, which each page merges with the others in any order into the same text, or the save of a text that holds such changes
 * (collab-crdt.md).
 *
 * The records are written, read, held at a level and removed as every record is, and an instance doesn't merge them. Each is written once
 * under the id its writer gives it, since what other people type is placed beside the characters it holds. A draft isn't read
 * more widely than the text it changes, and an update isn't read more widely than its draft or that text.
 */
import * as z from "zod";
import { base64Octets } from "./base64.js";
import { draftChangeIn, draftClientOf } from "./draft-change.js";
import { LinkRelations } from "./link-relations.js";
import { PersistedVertexSchema } from "./resource-identity.js";
import { BODY_DIGEST, SOURCE_DIGEST } from "./web-annotation.js";

/** The edge from a draft, and from each of its updates, to the Body whose text it changes. */
export const DRAFT_SOURCE = LinkRelations.HAS_SOURCE.rel;
/** The edge from an update to its draft. */
export const UPDATE_DRAFT = LinkRelations.PART_OF.rel;
/** The edge from an update to whoever wrote it, which the store states. */
export const UPDATE_WRITER = LinkRelations.WAS_ATTRIBUTED_TO.rel;
/** The field of an update that its id is. */
export const UPDATE_NONCE = "nonce";
/** The field of a save that names the updates whose words the saved text holds. */
export const SAVED = "saved";

/** The call a draft offers, by its rel: its removal with its updates, once the text holds their words. An instance's store declares the step. */
export const DRAFT_LINK = { remove: "remove" } as const;

/** The most octets of one update. */
export const TEXT_DRAFT_UPDATE_OCTETS = 1_048_576;
/** The most pieces of text and deletions of one update. */
export const TEXT_DRAFT_UPDATE_CHANGES = 200;
/** The text of octets in unpadded base64url (RFC 4648 §5): four characters for each three octets, and two or three for those left. */
const BASE64URL = /^(?:[\w-]{4})*(?:[\w-]{2,3})?$/;
/** The most updates that one save names. */
const SAVED_UPDATES = 2_000;

/** What a draft and an update state of the text they change: its Body, and the digest of the text as the writer read it, which a store
 *  compares with the text it holds. */
const DraftedTextShape = {
	[DRAFT_SOURCE]: z.string().min(1).describe("The id of the Body whose text it changes."),
	[SOURCE_DIGEST]: z.string().min(1).describe("The digest of the Body's text as the writer read it, which a store compares with the text it holds."),
};

export const TextDraftSchema = PersistedVertexSchema.extend({ id: z.string(), ...DraftedTextShape, generatedAtTime: z.string() });
export type TTextDraft = z.infer<typeof TextDraftSchema>;

/** Returns the change an update states, or why it isn't a change of the draft by the client the update's nonce names. */
export function changeOfUpdate({ nonce, update }: { readonly nonce: string; readonly update: string }): ReturnType<typeof draftChangeIn> {
	return BASE64URL.test(update) ? draftChangeIn(base64Octets(update), draftClientOf(nonce), TEXT_DRAFT_UPDATE_CHANGES) : { refused: "it isn't octets in base64url" };
}

export const TextDraftUpdateSchema = PersistedVertexSchema.extend({
	id: z.string(),
	[UPDATE_NONCE]: z
		.string()
		.regex(/^[\w-]+$/)
		.describe(
			"Random text its writer chose, which is the update's id and names the Yjs client that wrote its change. It holds no quote, so it isn't the name of a change each page computes.",
		),
	[UPDATE_DRAFT]: z.string().min(1).describe("The id of the draft the update is part of."),
	...DraftedTextShape,
	update: z
		.string()
		.regex(BASE64URL)
		.max(Math.ceil((TEXT_DRAFT_UPDATE_OCTETS * 4) / 3))
		.optional()
		.describe("The change as the octets of a Yjs update, in base64url."),
	[BODY_DIGEST]: z.string().min(1).optional().describe("The digest of the text a person saves. A save states it with the updates it holds, and no change."),
	[SAVED]: z.array(z.string()).max(SAVED_UPDATES).optional().describe("The ids of the updates whose words the saved text holds."),
	generatedAtTime: z.string(),
}).superRefine(({ nonce, update, [BODY_DIGEST]: digest, [SAVED]: saved }, ctx) => {
	const refuse = (field: string, message: string) => void ctx.addIssue({ code: "custom", path: [field], message });
	if (update === undefined && (digest === undefined || saved === undefined)) refuse("update", "an update states a change, or the digest of a saved text with the updates it holds");
	if (update === undefined) return;
	if (digest !== undefined || saved !== undefined) refuse(BODY_DIGEST, "a save states no change");
	const change = changeOfUpdate({ nonce, update });
	if ("refused" in change) refuse("update", `the update isn't a change of the draft's text that its nonce names: ${change.refused}`);
});
export type TTextDraftUpdate = z.infer<typeof TextDraftUpdateSchema>;
