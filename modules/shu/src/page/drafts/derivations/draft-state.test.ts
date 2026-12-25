/**
 * The state of a draft that each page computes from the records it reads: the pages hold one text, in whatever order the updates reach
 * them and whatever another write does to the text between, and hold it once.
 */
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { base64url } from "@haibun/core/lib/domains/base64.js";
import { textDigestOf } from "@haibun/core/lib/domains/body-digest.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import {
	carriedChange,
	collectedState,
	draftDocument,
	draftText,
	holdsChangesOf,
	lacksChange,
	sharedState,
	textOf,
	updateOctets,
	type TDraftRecords,
	type THeldText,
} from "./draft-state.js";

/** The time half a minute after `minute`, or at it: each text a case states is held from its place's minute until the next, so a record is written halfway. */
const at = (minute: number, seconds = 0): string => new Date(Date.UTC(2026, 11, 24, 8, minute, seconds)).toISOString();
/** The texts a record held in order. */
const heldTexts = (...contents: string[]): THeldText[] =>
	contents.map((content, place) => ({ digest: textDigestOf(content), content, ...(place < contents.length - 1 ? { replacedAt: at(place + 1) } : {}) }));
/** A draft that starts from the text `content`, as the text at `place`. */
const startedFrom = (content: string, place = 0): TDraftRecords["draft"] => ({ sourceDigest: textDigestOf(content), generatedAtTime: at(place, 20) });
type TUpdate = TDraftRecords["updates"][number];
/** The record of an update written on the text `content` at `place`, which holds the state of the text `saved` where it states one. */
const updateOf = (update: Uint8Array, content: string, place = 0, saved?: string): TUpdate => ({
	id: textDigestOf(base64url(update)),
	sourceDigest: textDigestOf(content),
	update: base64url(update),
	generatedAtTime: at(place, 30),
	...(saved === undefined ? {} : { digest: textDigestOf(saved) }),
});

/** The state each page computes. Throws where it can't be computed. */
function shared(texts: readonly THeldText[], records: TDraftRecords): Uint8Array {
	const state = sharedState(texts, records);
	if (state === undefined) throw new Error("the texts don't hold the one the draft started from");
	return state;
}
/** Returns the change a page makes that holds `states` and types `inserted` over the `removed` characters after `after`. */
function typed(states: readonly Uint8Array[], after: string, inserted: string, removed = 0): Uint8Array {
	const doc = draftDocument(states);
	const [text, held] = [draftText(doc), Y.encodeStateVector(doc)];
	const place = text.toString().indexOf(after);
	if (place < 0) throw new Error(`the draft's text ${JSON.stringify(text.toString())} doesn't hold ${JSON.stringify(after)}`);
	doc.transact(() => {
		text.insert(place + after.length, inserted);
		text.delete(place + after.length + inserted.length, removed);
	});
	return Y.encodeStateAsUpdate(doc, held);
}
/** Every order of `members`. */
const orders = <T>(members: readonly T[]): T[][] =>
	members.length === 0 ? [[]] : members.flatMap((member, place) => orders(members.filter((_, other) => other !== place)).map((rest) => [member, ...rest]));

const RYE = "Rye is a grass.\nIt is hardy.\n";

describe("the state of a draft", () => {
	it("is one text in every order of the updates of two people who start apart, and an update that arrives twice applies once", () => {
		const start = shared(heldTexts(RYE), { draft: startedFrom(RYE), updates: [] });
		const again = shared(heldTexts(RYE), { draft: startedFrom(RYE), updates: [] });
		const [cereal, bread] = [typed([start], "is a ", "cereal "), typed([again], "hardy", " and makes bread")];
		const [tall, dark] = [typed([start, cereal], "a ", "tall "), typed([again, bread], "makes ", "dark ")];
		for (const order of orders([cereal, tall, bread, dark]))
			expect(textOf([start, ...order, itemAt(order, 0)])).toBe("Rye is a tall cereal grass.\nIt is hardy and makes dark bread.\n");
	});

	it("holds its text twice where two pages write it as two clients, which the client named by the text's digest prevents", () => {
		const written = () => {
			const doc = new Y.Doc();
			draftText(doc).insert(0, RYE);
			return Y.encodeStateAsUpdate(doc);
		};
		expect(textOf([written(), written()])).toBe(RYE.repeat(2));
		const start = () => shared(heldTexts(RYE), { draft: startedFrom(RYE), updates: [] });
		expect(textOf([start(), start()])).toBe(RYE);
	});

	it("holds the change another write makes of the text once, whichever page computes it and whether or not the page read the text between", () => {
		const [between, last] = ["Rye is a cerel.\nIt is hardy.\n", "Rye is a cerel.\nIt is very hardy.\n"];
		const draft = startedFrom(RYE);
		const start = shared(heldTexts(RYE), { draft, updates: [] });
		const first = updateOf(typed([start], "Rye", " (Secale)"), RYE);
		// One page reads each text as it is written, and corrects a word that only the text between adds.
		const onBetween = shared(heldTexts(RYE, between), { draft, updates: [first] });
		const second = updateOf(typed([onBetween], "a cere", "a"), between, 1);
		const reads = [shared(heldTexts(RYE, between, last), { draft, updates: [first] }), shared(heldTexts(RYE, between, last), { draft, updates: [second, first] })];
		const updates = [first, second].map((update) => updateOctets(update)).filter((octets) => octets !== undefined);
		// Another page reads the last text alone, with the texts the record held before it.
		const [followed, joined] = [draftDocument([start, ...updates, onBetween, itemAt(reads, 0)]), draftDocument([itemAt(reads, 1), ...updates])];
		expect(draftText(followed).toString()).toBe("Rye (Secale) is a cereal.\nIt is very hardy.\n");
		expect(draftText(joined).toString()).toBe(draftText(followed).toString());
		// Without the text between, a page lacks the change that the correction was typed on.
		expect(lacksChange(draftDocument([shared(heldTexts(RYE, last), { draft, updates: [first] }), ...updates]))).toBe(true);
	});

	it("keeps what a person types beside a word that another write replaces on its side of the word", () => {
		const start = shared(heldTexts(RYE), { draft: startedFrom(RYE), updates: [] });
		const [before, after] = [typed([start], "a ", "tall "), typed([start], "grass", " of the north")];
		const written = shared(heldTexts(RYE, "Rye is a cereal.\nIt is hardy.\n"), { draft: startedFrom(RYE), updates: [] });
		expect(textOf([written, before, after])).toBe("Rye is a tall cereal of the north.\nIt is hardy.\n");
	});

	it("isn't computed where the texts don't hold the one the draft started from, as for a reader who may not read it", () => {
		expect(sharedState(heldTexts("Another text."), { draft: startedFrom(RYE), updates: [] })).toBeUndefined();
	});

	it("starts from the text its first update was written on, where the text returned to an earlier one and the draft was stated again", () => {
		const other = "Rye is a cerel.\nIt is hardy.\n";
		const corrected = typed([shared(heldTexts(RYE, other), { draft: startedFrom(RYE), updates: [] })], "a cere", "a");
		const state = shared(heldTexts(RYE, other, RYE), { draft: startedFrom(RYE, 2), updates: [updateOf(corrected, other, 1)] });
		expect(lacksChange(draftDocument([state, corrected]))).toBe(false);
		expect(lacksChange(draftDocument([shared(heldTexts(RYE, other, RYE), { draft: startedFrom(RYE, 2), updates: [] }), corrected]))).toBe(true);
	});

	it("holds each line break as one line feed and each character of two code units whole", () => {
		const start = shared(heldTexts("One 🍞\r\nTwo\r\n"), { draft: startedFrom("One 🍞\r\nTwo\r\n"), updates: [] });
		expect(textOf([start])).toBe("One 🍞\nTwo\n");
		const written = shared(heldTexts("One 🍞\r\nTwo\r\n", "One 🥖\nTwo\n"), { draft: startedFrom("One 🍞\r\nTwo\r\n"), updates: [] });
		expect(textOf([written, typed([start], "Two", " 🍞")])).toBe("One 🥖\nTwo 🍞\n");
	});
});

describe("a state a person saved as the text", () => {
	const draft = startedFrom(RYE);
	const start = shared(heldTexts(RYE), { draft, updates: [] });
	const secret = typed([start], "a grass", ", unlike my password");
	const removed = typed([start, secret], "a grass", "", ", unlike my password".length);
	const saved = "Rye is a grass.\nIt is hardy and makes bread.\n";
	const bread = typed([start, secret, removed], "hardy", " and makes bread");

	it("holds no text that a person deleted, which the updates it takes the place of hold", () => {
		const held = (state: Uint8Array) => new TextDecoder().decode(state).includes("password");
		expect(held(Y.mergeUpdates([start, secret, removed, bread]))).toBe(true);
		expect(held(collectedState([start, secret, removed, bread]))).toBe(false);
		expect(textOf([collectedState([start, secret, removed, bread])])).toBe(saved);
	});

	it("takes an update that a person typed before the save and sends after it, which the text the save wrote doesn't", () => {
		const late = typed([start, secret, removed], "a grass", " of the north");
		const state = updateOf(collectedState([start, secret, removed, bread]), RYE, 0, saved);
		const next = shared(heldTexts(RYE, saved), { draft, updates: [state] });
		expect(textOf([next, late])).toBe("Rye is a grass of the north.\nIt is hardy and makes bread.\n");
		// A draft that starts again from the saved text, or that only loses its updates, has nowhere to put the words.
		for (const updates of [[], [updateOf(bread, RYE)]]) {
			const without = shared(heldTexts(RYE, saved), { draft: updates.length === 0 ? startedFrom(saved, 1) : draft, updates });
			expect(lacksChange(draftDocument([without, late])), "the change the words were typed after isn't held").toBe(true);
		}
	});

	it("is the state only where its text is the one the record held next", () => {
		const state = updateOf(collectedState([start, bread]), RYE, 0, saved);
		const [other, then] = ["Rye is a cereal.\nIt is hardy.\n", "Rye is a cereal.\nIt is hardy, too.\n"];
		// Another write replaced the text first, so the save was refused and its state is one more update.
		const unsaved = shared(heldTexts(RYE, other), { draft, updates: [state] });
		expect(textOf([unsaved])).toBe(other);
		expect(textOf([unsaved, updateOctets(state) ?? unsaved])).toBe("Rye is a cereal.\nIt is hardy and makes bread.\n");
		// A write after the save changes the saved state.
		const later = shared(heldTexts(RYE, saved, then), { draft, updates: [state] });
		expect(textOf([later])).toBe(then);
		expect(holdsChangesOf(later, updateOctets(state) ?? later)).toBe(true);
	});

	it("is the earlier of two that two people saved with one text", () => {
		const [one, two] = [
			updateOf(collectedState([start, bread]), RYE, 0, saved),
			{ ...updateOf(collectedState([start, secret, removed, bread]), RYE, 0, saved), generatedAtTime: at(0, 40) },
		];
		for (const updates of orders([one, two])) expect(shared(heldTexts(RYE, saved), { draft, updates })).toEqual(updateOctets(one));
	});
});

describe("an update's octets", () => {
	it("are left out where they aren't a change of the draft's text", () => {
		const change = (make: (doc: Y.Doc) => void) => {
			const doc = new Y.Doc();
			make(doc);
			return { update: base64url(Y.encodeStateAsUpdate(doc)) };
		};
		expect(updateOctets(change((doc) => draftText(doc).insert(0, "words")))).toBeDefined();
		const refused = [
			{ update: "not octets!" },
			{ update: base64url(new Uint8Array([9, 9, 9])) },
			change((doc) => draftText(doc).insert(0, "words", { bold: true })),
			change((doc) => draftText(doc).insertEmbed(0, { image: "x" })),
			change((doc) => draftText(doc).setAttribute("lang", "en")),
			change((doc) => doc.getText("another text").insert(0, "words")),
		];
		for (const update of refused) expect(updateOctets(update), JSON.stringify(update)).toBeUndefined();
	});
});

describe("what a person typed in one draft, carried into another", () => {
	it("is added to the other draft's words as they typed it", () => {
		const other = "Rye is a cereal.\nIt is hardy.\n";
		const base = shared(heldTexts(RYE), { draft: startedFrom(RYE), updates: [] });
		const state = collectedState([base, typed([base], "is a ", "tall "), typed([base], "hardy", " and dark")]);
		const next = shared(heldTexts(other), { draft: startedFrom(other), updates: [] });
		expect(holdsChangesOf(next, base)).toBe(false);
		const theirs = typed([next], "hardy", " in the north");
		const text = textOf([next, theirs, carriedChange({ base, state }, next)]);
		expect(text).toMatch(/^Rye is a tall cereal\.\nIt is hardy( and dark in the north| in the north and dark)\.\n$/);
	});
});
