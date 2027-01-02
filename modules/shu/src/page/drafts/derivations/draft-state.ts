/**
 * The state of a text that several people edit at the same time, as each page computes it from the records alone (collab-crdt.md). A state is
 * a Yjs document that holds one text. Two states that hold the same changes hold the same text, in whatever order each took them.
 *
 * Yjs names each change by the client that made it and by the client's count of changes, so two pages that write the same words as two
 * clients write them twice. The changes nobody typed are the first text of a draft, the change that another write makes of the
 * text, such as a step's or a model's, and the words a save leaves out. Each page computes them itself, as a client that the texts and the records name, so it
 * computes the same change as every other page and the change applies once.
 */
import * as Y from "yjs";
import { recordTimeMs } from "@haibun/core/lib/actuality/domains/record-time.js";
import { canonicalJson, contentHash } from "@haibun/core/lib/domains/content-address.js";
import { DRAFT_TEXT, draftClientOf, type TDraftChange } from "@haibun/core/lib/domains/draft-change.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TTextDraftUpdate } from "@haibun/core/lib/domains/text-draft.js";
import { CHANGED_PARTS, replacedPart, textChanges } from "./text-changes.js";

/** The most changes of a draft that a page computes, each as often as it applies it. */
// C-DECISION: Yjs places each piece of text by a search past the pieces beside it, so a state takes a time that grows as the square of its changes.
// The slowest state of 1,600 changes takes 0.7 seconds on a desktop computer and 2,000 take 1.1, so a page computes a state
// of this many itself, and needs no worker with a time limit.
export const DRAFT_CHANGES = 1_600;
/** The most octets of a draft's updates that a page computes. */
export const DRAFT_OCTETS = 4_194_304;
/** The most characters of the texts that a page compares under a draft: those before and after each write that replaces the text, and the text that each save makes it compute again. */
export const COMPARED_CHARACTERS = 8_388_608;
/** The parts of the text that other writes replace, word by word, before each further write replaces the text from its first change to its last. */
const WRITTEN_PARTS = 200;
/** The most pieces and deletions that one replaced part of a text takes: its new text, and what is deleted before and after it. */
export const REPLACED_CHANGES = 3;

/** The refusal of a draft whose first text the caller may not read. */
export const UNREAD_START = "this draft starts from an earlier text that this browser's permissions don't allow reading, so it can't be shown";
/** The refusal of a draft that holds more than a page computes. */
export const PAST_COMPUTED = `this draft holds more than ${DRAFT_CHANGES} changes or ${DRAFT_OCTETS} bytes, or its text was replaced or saved so often that a page would compare more than ${COMPARED_CHARACTERS} characters, more than a page computes. Remove the draft, and start another from the text the record holds`;

/** A text a record holds or held: its digest, its content, and the time an edit replaced it, which the text the record holds now doesn't state. */
export type THeldText = { readonly digest: string; readonly content: string; readonly replacedAt?: string };

/** An update as a page reads it: the text it was written on and when, with its change, or with the digest of the text it saves and the updates
 *  whose words that text holds. An update that its type refuses has neither. */
export type TDraftUpdate = Pick<TTextDraftUpdate, "id" | "sourceDigest" | "generatedAtTime"> & {
	readonly change?: TDraftChange;
	readonly save?: { readonly digest: string; readonly holds: ReadonlySet<string> };
};
/** A change of a draft with the name a save states it by. */
export type TNamedChange = { readonly id: string; readonly change: TDraftChange };

/** A draft's state at the text its record holds. */
export type TSharedState = {
	/** The document that holds the text and every change of it that nobody saved. */
	readonly shown: Y.Doc;
	/** The changes of the document that no text of the record holds: those of updates, by their ids, and the words a save left out. */
	readonly open: readonly TNamedChange[];
	/** How many changes the page applied. */
	readonly changes: number;
	/** The ids of the updates left out, since another update states the same client. */
	readonly clashing: ReadonlySet<string>;
	/** The place of the first text whose words, and those typed since, the document holds. The text there holds each word typed before it. */
	readonly from: number;
};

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
export const draftText = (doc: Y.Doc): Y.Text => doc.getText(DRAFT_TEXT);

/** Returns the characters a draft's document holds. */
export const wordsOf = (doc: Y.Doc): string => draftText(doc).toString();

/** Whether a document holds a change it can't place, since it lacks a change that one was made on. */
export const lacksChange = (doc: Y.Doc): boolean => doc.store.pendingStructs !== null || doc.store.pendingDs !== null;

/** The client of a change each page computes itself, named by what the change is of. An update's id holds no quote, so it names no such client. */
const computedClient = (of: "text" | "written" | "carried" | "replaced", names: readonly string[]): number => draftClientOf(canonicalJson([of, ...names]));

/** Changes the text of `doc` into `text` as `client`, and returns the change and how many parts of the text it replaces. Only the `parts` that differ are
 *  changed, so what another person writes elsewhere at the same time stays. Where more than `most` differ, the text from the first to the last is replaced. */
export function changeInto(doc: Y.Doc, text: string, parts: readonly RegExp[], client: number, most: number): { readonly change: Uint8Array; readonly replaced: number } {
	const [held, before] = [draftText(doc), Y.encodeStateVector(doc)];
	doc.clientID = client;
	const words = held.toString();
	const found = most > 1 ? textChanges(words, text, parts) : [replacedPart(words, text)];
	const changes = found.length > most ? [replacedPart(words, text)] : found;
	doc.transact(() => {
		// The last change is made first, so each earlier one is still at the place it was compared at. The new text goes in after the first character
		// that it replaces, so what another person writes just before the replaced text, or just after it, stays on that side of the new text.
		for (const { at, removed, inserted } of [...changes].reverse()) {
			const first = [...removed].slice(0, 1).join("").length;
			held.insert(at + first, inserted);
			held.delete(at + first + inserted.length, removed.length - first);
			held.delete(at, first);
		}
	});
	return { change: Y.encodeStateAsUpdate(doc, before), replaced: changes.length };
}

/** Returns `typed`, changes that a person made one key at a time on `states`, as one change that holds the text between two moves of the cursor as one piece, or
 *  undefined where they leave the text as it was. */
export function joinedChange(states: readonly Uint8Array[], typed: readonly Uint8Array[]): Uint8Array | undefined {
	const doc = draftDocument(states);
	let joined: Uint8Array | undefined;
	doc.on("update", (change: Uint8Array) => {
		joined = change;
	});
	Y.applyUpdate(doc, Y.mergeUpdates([...typed]));
	return joined;
}

/** How many changes of each client a state holds. */
const changesOf = (state: Uint8Array): Map<number, number> => Y.decodeStateVector(Y.encodeStateVectorFromUpdate(state));

/** Whether `state` holds each change that `earlier` holds. */
export function holdsChangesOf(state: Uint8Array, earlier: Uint8Array): boolean {
	const held = changesOf(state);
	return [...changesOf(earlier)].every(([client, count]) => (held.get(client) ?? 0) >= count);
}

/** Changes `next` by the words that `state` adds to `base`, as `client`, in at most `most` parts of its text: the words
 *  as they stand once the text of `base` is replaced with the text of `next`. Returns the change and how many parts it replaces. */
export function carryInto(next: Y.Doc, { base, state }: { readonly base: Uint8Array; readonly state: Uint8Array }, client: number, most: number): ReturnType<typeof changeInto> {
	const replacing = computedClient("replaced", [String(client)]);
	const replaced = changeInto(draftDocument([base]), wordsOf(next), CHANGED_PARTS.written, replacing, WRITTEN_PARTS).change;
	return changeInto(next, wordsOf(draftDocument([state, replaced])), CHANGED_PARTS.typed, client, most);
}

/** Returns the names of the changes whose words the state's document holds and no text of the record does. A change that was made on one the page lacks isn't in it. */
export const unsavedIn = ({ shown, open }: TSharedState): string[] => open.filter(({ id, change }) => Y.getState(shown.store, change.client) >= change.written).map(({ id }) => id);

/** Returns the ids of the updates that state a client another of `updates` states. Yjs keeps the changes of one client that it reads first, so the text of
 *  two such updates would depend on the order a page reads them in. */
export function clashingIn(updates: Iterable<TDraftUpdate>): Set<string> {
	const [first, clashing] = [new Map<number, string>(), new Set<string>()];
	for (const { id, change } of updates) {
		if (change === undefined) continue;
		const other = first.get(change.client);
		if (other === undefined) first.set(change.client, id);
		else clashing.add(other).add(id);
	}
	return clashing;
}

/** Returns the place in `texts` of the text an update was written on, or -1 where `texts` doesn't hold one of the digest the update states. A store writes an
 *  update only on the text it holds (`anchorWrites`). Its writer can state its time, so the time only tells equal texts apart: the place is the first
 *  that wasn't replaced before that time, or the last of them where each was. */
function placeOf(texts: readonly THeldText[], { sourceDigest, generatedAtTime }: TDraftUpdate): number {
	const place = texts.findIndex(({ digest, replacedAt }) => digest === sourceDigest && (replacedAt === undefined || recordTimeMs(replacedAt) >= recordTimeMs(generatedAtTime)));
	return place < 0 ? texts.map(({ digest }) => digest).lastIndexOf(sourceDigest) : place;
}

/** More changes than a page computes. */
class PastComputed extends Error {}

/** A draft's document as each text its record held is written, from the first that a word was typed on. */
class DraftReplay {
	/** The document of the texts alone, without what people typed. */
	#base: Y.Doc;
	#shown: Y.Doc;
	/** The changes that no text of the record holds yet. */
	#open: TNamedChange[] = [];
	/** The digests of the texts the document was computed from, which name the clients of the changes between them. */
	#digests: string[];
	#changes = 0;
	#replaced = 0;
	#compared = 0;

	constructor(
		private text: THeldText,
		/** The place of the text the document starts from. */
		private from: number,
		private readonly clashing: ReadonlySet<string>,
	) {
		[this.#base, this.#shown] = [this.#started(), this.#started()];
		this.#digests = [text.digest];
	}

	get state(): TSharedState {
		return { shown: this.#shown, open: this.#open, changes: this.#changes, clashing: this.clashing, from: this.from };
	}

	add(changes: readonly TNamedChange[]): void {
		this.#count(changes);
		this.#shown.transact(() => {
			for (const { change } of changes) Y.applyUpdate(this.#shown, change.octets);
		});
		this.#open.push(...changes);
	}

	/** Takes the write that replaced the text with `text`, the text at `place`. The draft starts again from a text that holds every word people typed, and
	 *  where nobody typed one. Of a text that a save of `saves` states, it starts again with the words the save leaves out. Another write is a change of the
	 *  draft, beside what people typed. */
	rewrite(text: THeldText, place: number, saves: readonly TDraftUpdate[]): void {
		const [before, after] = [lineFeeds(this.text.content), lineFeeds(text.content)];
		const [open, shown] = [this.#open, wordsOf(this.#shown)];
		this.text = text;
		this.#compared += before.length + after.length;
		this.#count([]);
		if (!lacksChange(this.#shown) && (shown === before || shown === after)) {
			this.#restart();
			this.from = place;
			return;
		}
		const held = this.#heldBy(saves, before, after);
		if (held === undefined) {
			this.#write(after);
			return;
		}
		const left = open.filter(({ id }) => !held.ids.has(id)).map(({ id }) => id);
		const states = { base: Y.encodeStateAsUpdate(held.doc), state: Y.encodeStateAsUpdate(this.#shown) };
		this.#restart();
		const names = [text.digest, ...left];
		const client = computedClient("carried", names);
		const { change, replaced } = carryInto(this.#started(), states, client, WRITTEN_PARTS);
		this.add([{ id: `carried:${contentHash(canonicalJson(names))}`, change: { octets: change, client, changes: replaced * REPLACED_CHANGES, written: 0 } }]);
	}

	/** Returns the changes of the text `before` that a save of `saves` states its text `after` holds, with the document they make, where they make that text. A writer states what a
	 *  save holds, so the page computes it, and each save that states the truth leaves the same words. */
	#heldBy(saves: readonly TDraftUpdate[], before: string, after: string): { readonly doc: Y.Doc; readonly ids: ReadonlySet<string> } | undefined {
		for (const { save } of saves) {
			const held = this.#open.filter(({ id }) => save?.holds.has(id) === true);
			this.#compared += before.length;
			this.#count(held);
			const doc = draftDocument([Y.encodeStateAsUpdate(this.#base), ...held.map(({ change }) => change.octets)]);
			if (!lacksChange(doc) && wordsOf(doc) === after) return { doc, ids: new Set(held.map(({ id }) => id)) };
		}
		return undefined;
	}

	#write(after: string): void {
		this.#digests.push(this.text.digest);
		const { change, replaced } = changeInto(this.#base, after, CHANGED_PARTS.written, computedClient("written", this.#digests), Math.max(1, WRITTEN_PARTS - this.#replaced));
		this.#replaced += replaced;
		this.#changes += replaced * REPLACED_CHANGES;
		Y.applyUpdate(this.#shown, change);
	}

	#restart(): void {
		[this.#base, this.#shown] = [this.#started(), this.#started()];
		this.#open = [];
		this.#digests = [this.text.digest];
	}

	#started(): Y.Doc {
		const doc = new Y.Doc();
		changeInto(doc, lineFeeds(this.text.content), CHANGED_PARTS.written, computedClient("text", [this.text.digest]), 1);
		return doc;
	}

	#count(changes: readonly TNamedChange[]): void {
		this.#changes += 1 + changes.reduce((sum, { change }) => sum + change.changes, 0);
		if (this.#changes > DRAFT_CHANGES || this.#compared > COMPARED_CHARACTERS) throw new PastComputed();
	}
}

/**
 * Returns the state every page computes of a draft at the last of `texts`, the texts its record held in order and the one it holds now, from `updates`, in whatever
 * order it read them, or why it isn't computed: `texts` doesn't hold a text that an update was written on, as for a reader who may not read an earlier
 * text, or the draft holds more than a page computes.
 */
export function sharedState(texts: readonly THeldText[], updates: readonly TDraftUpdate[]): TSharedState | { readonly refused: string } {
	const placed = updates.map((update) => ({ place: placeOf(texts, update), update }));
	if (placed.some(({ place }) => place < 0)) return { refused: UNREAD_START };
	if (updates.reduce((sum, { change }) => sum + (change === undefined ? 0 : change.octets.length), 0) > DRAFT_OCTETS) return { refused: PAST_COMPUTED };
	const at = (place: number): readonly TDraftUpdate[] => placed.flatMap((one) => (one.place === place ? [one.update] : [])).sort((a, b) => (a.id < b.id ? -1 : 1));
	try {
		const clashing = clashingIn(updates);
		// A draft starts again from each text that nobody typed on, so it starts at the first that somebody did.
		const first = placed.reduce((earliest, { place }) => Math.min(earliest, place), texts.length - 1);
		const replay = new DraftReplay(itemAt(texts, first), first, clashing);
		for (const [place, text] of texts.entries()) {
			if (place < first) continue;
			if (place > first)
				replay.rewrite(
					text,
					place,
					at(place - 1).filter(({ save }) => save?.digest === text.digest),
				);
			replay.add(at(place).flatMap(({ id, change }) => (change === undefined || clashing.has(id) ? [] : [{ id, change }])));
		}
		return replay.state;
	} catch (err) {
		if (err instanceof PastComputed) return { refused: PAST_COMPUTED };
		throw err;
	}
}
