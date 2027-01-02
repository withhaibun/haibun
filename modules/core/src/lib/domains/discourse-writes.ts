/**
 * The writes of notes and annotations over a quad store: the anchor of a quoted passage, the evidence a value cites, the check
 * that a Note references its subject, and the walk from a record to its conversation's root.
 */
import { contentAddress } from "./content-address.js";
import { itemAt } from "./item-at.js";
import { documentText } from "./markdown-parser.js";
import { isFragment } from "./media-fragments.js";
import { quoteOccurrences, type TTextRange } from "./quote-anchor.js";
import type { IQuadStore } from "../steps/ports.js";
import { referenceTo, type TRecordName } from "../records/domains/unit.js";
import { BODY_LABEL, FRAGMENT_SELECTOR_LABEL, NOTE_LABEL, SPECIFIC_RESOURCE_LABEL, TEXT_QUOTE_SELECTOR_LABEL } from "./record-labels.js";
import { isReplyEdge, LinkRelations } from "./link-relations.js";
import type { AccessLevel } from "./access-levels.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;
import { SOURCE_DIGEST, type TPart } from "./web-annotation.js";

/** The store surface the discourse write helpers call: the writes and the removal of units, and the read of quads. Every
 *  member is an `IQuadStore` member, so every consumer store implements it. */
export type TDiscourseStore = Pick<IQuadStore, "create" | "merge" | "writeMany" | "remove" | "query" | "versionOf">;

/** The store a passage is anchored through, which merges its records. */
type TAnchorStore = Pick<TDiscourseStore, "merge">;

/** The Body whose text an anchor quotes, with the digest of its forms as the anchor's writer read them. */
export type TAnchorSource = { readonly id: string; readonly digest: string };

/** A Body a writer quotes, with the text of each of its forms: its text first, then each representation. */
export type TQuotedBody = TAnchorSource & { readonly forms: readonly string[] };

/** The maximum length of a name read from a text. The name is the text on one line, truncated, so a graph view titles the record by
 *  its text and not its id. */
const TEXT_NAME_MAX = 60;
/** The name a text gives the record it is the text of (`THypermediaTopology.nameFrom`): the words of its markdown on one line, truncated, so no name holds a part of a link. A text without words, such as
 *  an image that states no alternative text, names the record as it is written. */
export function textName(text: string): string {
	const oneLine = documentText(text) || text.replace(/\s+/g, " ").trim();
	return oneLine.length > TEXT_NAME_MAX ? `${oneLine.slice(0, TEXT_NAME_MAX - 1)}…` : oneLine;
}

/** Returns the selector record that locates a part and the text the part reads as. A quoted passage gets a
 *  TextQuoteSelector and a media fragment gets a FragmentSelector. */
const selectorOf = (part: TPart): { label: string; fields: Record<string, string>; reads: string } =>
	isFragment(part)
		? { label: FRAGMENT_SELECTOR_LABEL, fields: { conformsTo: part.conformsTo, value: part.value }, reads: part.value }
		: {
				label: TEXT_QUOTE_SELECTOR_LABEL,
				fields: { exact: part.exact, ...(part.prefix !== undefined ? { prefix: part.prefix } : {}), ...(part.suffix !== undefined ? { suffix: part.suffix } : {}) },
				reads: part.exact,
			};

/** Anchors a part inside `source`, the Body whose text the part quotes, in one unit: a SpecificResource that names the Body and the
 *  digest of its forms as the writer read them, and owns the selector that locates the part. The store refuses an anchor whose
 *  digest differs from the Body it holds. A quote's optional prefix and suffix let a short or repeated quote resolve
 *  to one occurrence. Returns the ids it wrote and the selector's type. A Note's oa:hasTarget (anchor) or dcterms:references linksTo
 *  (cross-reference) points at the SpecificResource. The selector id lets a caller that owns the anchor retract the pair. `label`
 *  is the name a reader gave this part where it was referenced, so it reads as more than its selector, and `statedBy` names the
 *  reading of a text that states the anchor. Both ids are content addresses of what the anchor states, its source's
 *  digest among it, so anchoring the same part of the same text again writes the same records, and anchoring it after an edit of
 *  the source writes a new anchor beside the stale one. Both records state `at` (an ISO time) as their `generatedAtTime`, and the level `stated` names, the level of the record that writes the anchor. */
export async function anchorPart(
	store: TAnchorStore,
	source: TAnchorSource,
	part: TPart,
	at: string,
	stated: { accessLevel: AccessLevel; label?: string; statedBy?: TRecordName },
): Promise<{ specificResourceId: string; selectorId: string; selectorLabel: string }> {
	const selector = selectorOf(part);
	// An anchor reads as the part it represents. Its id is a content address. Resolving the title through its selector is a hop through
	// a second proxy, and that hop ends at the id. A node without a label reads as that string.
	const anchor = {
		label: stated.label ?? selector.reads,
		[LinkRelations.HAS_SOURCE.rel]: referenceTo(BODY_LABEL, source.id),
		[SOURCE_DIGEST]: source.digest,
		...(stated.statedBy === undefined ? {} : { [LinkRelations.WAS_STATED_BY.rel]: referenceTo(stated.statedBy.label, stated.statedBy.id) }),
	};
	const specificResourceId = contentAddress(SPECIFIC_RESOURCE_LABEL, [anchor, selector.label, selector.fields]);
	const selectorId = contentAddress(selector.label, [specificResourceId, selector.fields]);
	await store.merge({
		"@type": SPECIFIC_RESOURCE_LABEL,
		id: specificResourceId,
		...anchor,
		[LEVEL]: stated.accessLevel,
		[LinkRelations.GENERATED_AT_TIME.rel]: at,
		[LinkRelations.HAS_SELECTOR.rel]: { "@type": selector.label, id: selectorId, ...selector.fields, [LEVEL]: stated.accessLevel, [LinkRelations.GENERATED_AT_TIME.rel]: at },
	});
	return { specificResourceId, selectorId, selectorLabel: selector.label };
}

/** The edge from a record to each passage of its source that quotes one of its values. */
export const EVIDENCE_EDGE = { rel: LinkRelations.CITES_AS_EVIDENCE.rel, range: SPECIFIC_RESOURCE_LABEL };

/** Anchors each passage of the Body `body` that quotes one of `values`, and returns the edge from a record to those passages, which
 *  it cites as evidence. A value is located in the Body's text, or else in the first of its representations that quotes it, and
 *  each of its occurrences there is anchored, up to `PASSAGES_OF_A_VALUE`, since a writer that quotes a value doesn't state which
 *  occurrence it read. Each anchor
 *  states what is around the passage, up to its length, so it resolves to its one occurrence, and names the step in progress as
 *  what generated it, the store's own provenance stamp, so each extracted passage names the call that extracted it. A value the
 *  Body doesn't quote isn't anchored. Each anchor states `at` (an ISO time) as its `generatedAtTime`, and `accessLevel`, the level of the record that cites the evidence. */
export async function quotedEvidence(store: TAnchorStore, body: TQuotedBody, values: readonly (string | undefined)[], at: string, accessLevel: AccessLevel) {
	const parts = values.flatMap((exact) => {
		const form = exact === undefined || exact === "" ? undefined : body.forms.find((text) => text.includes(exact));
		return exact === undefined || form === undefined ? [] : apart(quoteOccurrences(form, exact), PASSAGES_OF_A_VALUE).map((at) => ({ exact, ...surround(form, at) }));
	});
	const passages = await Promise.all(parts.map(async (part) => (await anchorPart(store, body, part, at, { accessLevel })).specificResourceId));
	return passages.length === 0 ? {} : { [EVIDENCE_EDGE.rel]: passages.map((id) => referenceTo(SPECIFIC_RESOURCE_LABEL, id)) };
}

/** The most passages a value's evidence anchors, so a short value a text repeats, which a sender or a model chose, anchors as many
 *  passages as a reader reads rather than one for each repetition. */
const PASSAGES_OF_A_VALUE = 8;

/** Returns the first `limit` of `occurrences`, each after the one before it ends. */
function apart(occurrences: readonly TTextRange[], limit: number): TTextRange[] {
	const kept: TTextRange[] = [];
	for (const at of occurrences) {
		if (kept.length === limit) break;
		if (kept.length === 0 || at.start >= itemAt(kept, kept.length - 1).end) kept.push(at);
	}
	return kept;
}

/** The text around a located passage, up to this length on each side, as the selector's prefix and suffix. */
const AROUND_LENGTH = 32;
const surround = (text: string, at: { start: number; end: number }): { prefix?: string; suffix?: string } => ({
	...(at.start > 0 ? { prefix: text.slice(Math.max(0, at.start - AROUND_LENGTH), at.start) } : {}),
	...(at.end < text.length ? { suffix: text.slice(at.end, at.end + AROUND_LENGTH) } : {}),
});

/** Rels that ground a Note in its subject: an oa:hasTarget subject or an attachment. Reply-family rels also ground
 *  it. They are inReplyTo and its sub-properties, such as narrate, and isReplyEdge checks them. */
const GROUNDING_RELS = new Set<string>([LinkRelations.TARGET.rel, LinkRelations.ATTACHMENT.rel]);

/** The refusal of a Note that references no subject, through a hasTarget, an attachment or a reply edge. */
export const ungroundedNoteRefusal = (noteId: string): string =>
	`Note "${noteId}" is not grounded: every note must reference its subject through hasTarget, attachment or a reply edge.`;

/** Throws unless a Note references its subject through an oa:hasTarget subject, an attachment, or the note it
 *  replies to in a thread. The note's edges are read from the Note type alone, so the read doesn't look for it in
 *  every type. A conversation root without a subject is a general question and its own origin, so callers
 *  skip the check there. */
export async function assertNoteGrounded(store: TDiscourseStore, noteId: string): Promise<void> {
	const quads = await store.query({ subject: noteId, namedGraph: NOTE_LABEL });
	const grounded = quads.some((q) => GROUNDING_RELS.has(q.predicate) || isReplyEdge(q.predicate));
	if (!grounded) throw new Error(ungroundedNoteRefusal(noteId));
}

/** Walks reply-family edges upward from an individual to its conversation root, so a note groups under the same root
 *  as its subject. Stops at the first individual without a reply parent, so a top-level subject is its own root. */
export async function conversationRoot(store: TDiscourseStore, id: string): Promise<string> {
	let root = id;
	for (let depth = 0; depth < 100; depth++) {
		const quads = await store.query({ subject: root });
		const parent = quads.find((q) => isReplyEdge(q.predicate));
		if (!parent) break;
		const parentId = String(parent.object);
		if (!parentId || parentId === root) break;
		root = parentId;
	}
	return root;
}
