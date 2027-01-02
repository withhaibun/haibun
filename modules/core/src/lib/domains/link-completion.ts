/**
 * Completion of a typed link's target: the reads a writer's surface (an editor through the language server, or shu) runs for the
 * words of a link it types, over every type the store searches, and the records it offers. A surface reads the running instance's store
 * through its own signed call, and states why it offers nothing where it reads none.
 */
import type { AccessQueryLevel } from "./access-levels.js";
import { LinkRelations } from "./link-relations.js";
import { pageBound, type TGraphQueryResult, type TRecordQuery } from "../steps/domains/quad-types.js";
import type { TLinkDraft, TLinkHit, TLinkVocabulary } from "../mdld/domains/typed-links.js";

/** How many records a search for a link's target reads, and offers. */
export const LINK_HITS = 20;
/** What a writer reads where more records than `LINK_HITS` start with the id a draft types. */
export const TYPE_MORE = "type more of the id";

/** What a search for a link's target reads: the records it offers, `matched`, how many records hold the draft's words, with `more` where more
 *  start with the id the draft types than it offers, or why it read none, as where no instance responds or nothing signs the call. */
export type TLinkTargets = { readonly hits: readonly TLinkHit[]; readonly matched: number; readonly more?: true } | { readonly unread: string };

/** The port a writer's surface searches a link's targets through. */
export type TSearchLinkTargets = (draft: TLinkDraft) => Promise<TLinkTargets>;

/** One read of a surface's store, which returns the page or why the store refused it. */
export type TLinkRead = (query: TRecordQuery) => Promise<TGraphQueryResult | { readonly refused: string }>;

/** The reads of a draft's targets, each at `accessLevel`, the level the writer's surface reads records at, of every type apart from one whose records record actuality itself
 *  (`instrumentation`) unless a word of the draft names that type, or of the types the draft names: the records that hold each of its words, and, for a draft of one word,
 *  the records whose id starts with it, in one read across the types, shortest id first. */
export function linkReads(draft: TLinkDraft, vocab: TLinkVocabulary, accessLevel: AccessQueryLevel): TRecordQuery[] {
	const words = draft.words.split(/\s+/);
	const named = new Set(words.map((word) => word.toLowerCase()));
	const types = draft.types === undefined ? vocab.types().filter((type) => vocab.typeOf(type)?.instrumentation !== true || named.has(type.toLowerCase())) : [...draft.types];
	const text = { textQuery: draft.words, types, accessLevel, bound: pageBound(LINK_HITS) };
	return words.length === 1 ? [text, { idPrefix: draft.words, types, accessLevel, bound: pageBound(LINK_HITS), countTo: LINK_HITS + 1 }] : [text];
}

/** Searches for a draft's targets at `accessLevel` through `read`: the records whose id the draft starts, in the order the store ranks them, each marked
 *  with the part it typed, and then the other records that hold its words, the first `LINK_HITS` of them. Where a read is refused, it
 *  reads none and states why. */
export async function searchedLinkTargets(draft: TLinkDraft, vocab: TLinkVocabulary, accessLevel: AccessQueryLevel, read: TLinkRead): Promise<TLinkTargets> {
	const pages = await Promise.all(linkReads(draft, vocab, accessLevel).map((query) => read(query)));
	const refused = pages.find((page) => "refused" in page);
	if (refused !== undefined && "refused" in refused) return { unread: `the store refused link completion's search: ${refused.refused}` };
	const [text, byId] = pages.flatMap((page) => ("refused" in page ? [] : [page]));
	const ids = linkHitsOf(byId?.vertices ?? [], vocab).map((hit) => ({ ...hit, typed: draft.words }));
	const named = new Set(ids.map(({ persistedAs, id }) => `${persistedAs}:${id}`));
	const words = linkHitsOf(text?.vertices ?? [], vocab).filter(({ persistedAs, id }) => !named.has(`${persistedAs}:${id}`));
	const more = byId !== undefined && byId.total > byId.vertices.length;
	return { hits: [...ids, ...words].slice(0, LINK_HITS), matched: text?.total ?? 0, ...(more ? { more: true } : {}) };
}

/** The records a search's rows hold, each of a type the vocabulary declares, by the id field its type declares, titled by its name, or by
 *  its id where its type maps no name, with the path or the web address that names it, where its type declares one. A row of another type, or without an id, isn't a target. */
export function linkHitsOf(rows: readonly Record<string, unknown>[], vocab: TLinkVocabulary): TLinkHit[] {
	return rows.flatMap((row) => {
		const persistedAs = row["@type"];
		const type = typeof persistedAs === "string" ? vocab.typeOf(persistedAs) : undefined;
		const id = type === undefined ? undefined : row[type.id];
		if (typeof persistedAs !== "string" || type === undefined || (typeof id !== "string" && typeof id !== "number")) return [];
		const nameField = type.fieldOf(LinkRelations.NAME.rel);
		const name = nameField === undefined ? undefined : row[nameField];
		const url = type.locatedBy === undefined ? undefined : row[type.locatedBy];
		return [{ persistedAs, id: String(id), title: typeof name === "string" && name !== "" ? name : String(id), ...(typeof url === "string" && url !== "" ? { url } : {}) }];
	});
}
