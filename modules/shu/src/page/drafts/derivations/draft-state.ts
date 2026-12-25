/**
 * The state of a text that several people edit at the same time, as each page computes it from the records alone (collab-crdt.md). A state is
 * a Yjs document that holds one text. Two states that hold the same changes hold the same text, in whatever order each took them.
 *
 * Yjs names each change by the client that made it and by the client's count of changes, so two pages that write the same words as two
 * clients write them twice. The changes nobody typed are the first text of a draft, and the change that another write makes of the
 * text, such as a step's or a model's. Each page computes them itself, as a client that the digests of the texts name, so it computes the
 * same change as every other page and the change applies once.
 */
import * as Y from "yjs";
import { recordTimeMs } from "@haibun/core/lib/actuality/domains/record-time.js";
import { base64Octets } from "@haibun/core/lib/domains/base64.js";
import { canonicalJson, contentHash } from "@haibun/core/lib/domains/content-address.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TTextDraft, TTextDraftUpdate } from "@haibun/core/lib/domains/text-draft.js";
import { CHANGED_PARTS, textChanges } from "./text-changes.js";

/** A text a record holds or held: its digest, its content, and the time an edit replaced it, which the text the record holds now doesn't state. */
export type THeldText = { readonly digest: string; readonly content: string; readonly replacedAt?: string };

/** What a page reads of a draft and of its updates to compute the draft's state. */
export type TDraftRecords = {
	readonly draft: Pick<TTextDraft, "sourceDigest" | "generatedAtTime">;
	readonly updates: readonly Pick<TTextDraftUpdate, "id" | "sourceDigest" | "digest" | "update" | "generatedAtTime">[];
};

/** The name of the text in a draft's document. */
const TEXT = "text";
/** The state of a document that holds nothing. */
const EMPTY = Y.encodeStateAsUpdate(new Y.Doc());

// C-DECISION: a draft holds each line break as one line feed, whatever the text it starts from holds, since the editor counts one character for
// a line break and Yjs counts what the text holds. A save writes line feeds, and a text that differs in its line breaks alone isn't a change.
/** Returns `text` with each of its line breaks as one line feed. */
export const lineFeeds = (text: string): string => text.replace(/\r\n?/g, "\n");

/** Returns the document that holds the changes of `states`. Text that a change deleted isn't kept in it. */
export function draftDocument(states: readonly Uint8Array[]): Y.Doc {
	const doc = new Y.Doc();
	doc.transact(() => {
		for (const state of states) Y.applyUpdate(doc, state);
	});
	return doc;
}

/** Returns the text a draft's document holds, which the editor edits. */
export const draftText = (doc: Y.Doc): Y.Text => doc.getText(TEXT);

/** Returns the text that the changes of `states` make. */
export const textOf = (states: readonly Uint8Array[]): string => draftText(draftDocument(states)).toString();

/** Returns the changes of `states` as one state, without the text they deleted. */
export const collectedState = (states: readonly Uint8Array[]): Uint8Array => Y.encodeStateAsUpdate(draftDocument(states));

/** Whether a document holds a change it can't place, since it lacks a change that one was made on. */
export const lacksChange = (doc: Y.Doc): boolean => doc.store.pendingStructs !== null || doc.store.pendingDs !== null;

/** Whether a change of a document changes a draft's text alone: it writes characters into the text, or states characters that were deleted. */
function changesText(struct: Y.Item | Y.GC | Y.Skip): boolean {
	if (!(struct instanceof Y.Item)) return true;
	// A decoded change holds the name of the text it is made in, which Yjs's type of `parent` leaves out, or nothing where it states the characters beside it.
	const parent: unknown = struct.parent;
	return (parent === null || parent === TEXT) && struct.parentSub === null && (struct.content instanceof Y.ContentString || struct.content instanceof Y.ContentDeleted);
}

/** Returns the octets of an update's record, or undefined where they aren't a change of a draft's text, so a page leaves the update out and
 *  states which one it is. */
export function updateOctets({ update }: Pick<TTextDraftUpdate, "update">): Uint8Array | undefined {
	try {
		const octets = base64Octets(update);
		return Y.decodeUpdate(octets).structs.every(changesText) ? octets : undefined;
	} catch {
		return undefined;
	}
}

/** The client that makes a change each page computes itself, named by the digests of the texts the change is between. */
const clientOf = (digests: readonly string[]): number => new DataView(base64Octets(contentHash(canonicalJson(digests))).buffer).getUint32(0);

/** Returns a state after a client changes its text into `text`, and the change alone. Only the `parts` that differ are changed, so what another
 *  person writes elsewhere at the same time stays. A change that isn't given a client is made by one of its own. */
function changedInto(state: Uint8Array, text: string, parts: readonly RegExp[], client?: number): { readonly state: Uint8Array; readonly change: Uint8Array } {
	const doc = draftDocument([state]);
	const [held, before] = [draftText(doc), Y.encodeStateVector(doc)];
	if (client !== undefined) doc.clientID = client;
	doc.transact(() => {
		// The last change is made first, so each earlier one is still at the place it was compared at. The new text goes in after the first character
		// that it replaces, so what another person writes just before the replaced text, or just after it, stays on that side of the new text.
		for (const { at, removed, inserted } of textChanges(held.toString(), text, parts).reverse()) {
			const first = [...removed].slice(0, 1).join("").length;
			held.insert(at + first, inserted);
			held.delete(at + first + inserted.length, removed.length - first);
			held.delete(at, first);
		}
	});
	return { state: Y.encodeStateAsUpdate(doc), change: Y.encodeStateAsUpdate(doc, before) };
}

/** Returns the state after another write, which nobody typed in the draft, replaces the text whose digest is `before`, or no text, with `after`. */
const written = (state: Uint8Array, before: readonly string[], after: THeldText): Uint8Array =>
	changedInto(state, lineFeeds(after.content), CHANGED_PARTS.written, clientOf([...before, after.digest])).state;

/** How many changes of each client a state holds. */
const changesOf = (state: Uint8Array): Map<number, number> => Y.decodeStateVector(Y.encodeStateVectorFromUpdate(state));

/** Whether `state` holds each change that `earlier` holds. */
export function holdsChangesOf(state: Uint8Array, earlier: Uint8Array): boolean {
	const held = changesOf(state);
	return [...changesOf(earlier)].every(([client, count]) => (held.get(client) ?? 0) >= count);
}

/** Returns the change that carries what a page holds of one draft into another draft's state `next`: what the page's `state` changes of the shared
 *  state `base` it was typed on, as it stands once the text of `base` is replaced with the text of `next`. */
export function carriedChange({ base, state }: { readonly base: Uint8Array; readonly state: Uint8Array }, next: Uint8Array): Uint8Array {
	const replaced = changedInto(base, textOf([next]), CHANGED_PARTS.written).change;
	return changedInto(next, textOf([state, replaced]), CHANGED_PARTS.typed).change;
}

/** Returns the place in `texts` of the text a record was written on: the first that has the digest the record states and wasn't replaced before
 *  the record was written, or -1 where `texts` doesn't hold it. A store writes such a record only on the text it holds (`anchorWrites`). */
const placeOf = (texts: readonly THeldText[], { sourceDigest, generatedAtTime }: Pick<TTextDraftUpdate, "sourceDigest" | "generatedAtTime">): number =>
	texts.findIndex(({ digest, replacedAt }) => digest === sourceDigest && (replacedAt === undefined || recordTimeMs(replacedAt) >= recordTimeMs(generatedAtTime)));

/** Returns the latest state that a person saved as a text of `texts`, with the place of that text, or undefined where none is saved. A state is
 *  saved where the text after the one it was written on is its own: a save writes its state first and then the text, and a state whose
 *  text another write replaced first isn't saved. Two people who save the same text at the same time each write a state of it, and each page takes the earlier. */
function savedState(texts: readonly THeldText[], updates: TDraftRecords["updates"]): { readonly state: Uint8Array; readonly place: number } | undefined {
	const saved = updates.flatMap((update) => {
		const place = update.digest === undefined ? -1 : placeOf(texts, update) + 1;
		const text = place < 1 ? undefined : texts[place];
		const state = text === undefined || text.digest !== update.digest ? undefined : updateOctets(update);
		return text === undefined || state === undefined || textOf([state]) !== lineFeeds(text.content) ? [] : [{ update, state, place }];
	});
	return saved.sort((a, b) => b.place - a.place || recordTimeMs(a.update.generatedAtTime) - recordTimeMs(b.update.generatedAtTime) || (a.update.id < b.update.id ? -1 : 1))[0];
}

/**
 * Returns the state every page computes of a draft at the last of `texts`, the texts its record held in order and the one it holds now: the
 * latest saved state, or the text the draft started from, with the change that each later write made of the text. The words people typed
 * since are in the draft's updates, which a page adds in any order. Returns undefined where `texts` doesn't hold the text the draft started
 * from, as for a reader who may not read an earlier text.
 */
export function sharedState(texts: readonly THeldText[], { draft, updates }: TDraftRecords): Uint8Array | undefined {
	const saved = savedState(texts, updates);
	// A draft stated again after its text returned to an earlier one states a later time, so its start isn't later than its first update.
	const first = Math.min(...[draft, ...updates].map((record) => placeOf(texts, record)).filter((place) => place >= 0));
	const start = Number.isFinite(first) ? texts.map(({ digest }) => digest).lastIndexOf(draft.sourceDigest, first) : -1;
	if (saved === undefined && start < 0) return undefined;
	const from = saved === undefined ? { state: written(EMPTY, [], itemAt(texts, start)), place: start } : saved;
	return texts.slice(from.place + 1).reduce((state, text, later) => written(state, [itemAt(texts, from.place + later).digest], text), from.state);
}
