/**
 * The state of a draft that each page computes from the records it reads: the pages hold one text, in whatever order the updates reach
 * them and whatever another write or a save does to the text between, and hold it once.
 */
import * as Y from "yjs";
import { describe, expect, it } from "vitest";
import { textDigestOf } from "@haibun/core/lib/domains/body-digest.js";
import { draftChangeIn, draftClientOf } from "@haibun/core/lib/domains/draft-change.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { TEXT_DRAFT_UPDATE_CHANGES } from "@haibun/core/lib/domains/text-draft.js";
import { CLASHING_NONCES, statedChange } from "@haibun/core/lib/test/draft-changes.js";
import {
	carryInto,
	changeInto,
	COMPARED_CHARACTERS,
	DRAFT_CHANGES,
	draftDocument,
	draftText,
	holdsChangesOf,
	joinedChange,
	lacksChange,
	PAST_COMPUTED,
	sharedState,
	UNREAD_START,
	wordsOf,
	type TDraftUpdate,
	type THeldText,
	type TSharedState,
} from "./draft-state.js";
import { CHANGED_PARTS } from "./text-changes.js";

/** The time half a minute after `minute`, or at it: each text a case states is held from its place's minute until the next, so a record is written halfway. */
const at = (minute: number, seconds = 0): string => new Date(Date.UTC(2026, 11, 24, 8, minute, seconds)).toISOString();
/** The texts a record held in order. */
const heldTexts = (...contents: string[]): THeldText[] =>
	contents.map((content, place) => ({ digest: textDigestOf(content), content, ...(place < contents.length - 1 ? { replacedAt: at(place + 1) } : {}) }));
/** The record `id` written on the text `content` at `place`. */
const recordOn = (id: string, content: string, place: number) => ({ id, sourceDigest: textDigestOf(content), generatedAtTime: at(place, 30) });
/** The update `id` whose change is `octets`. Throws where the octets aren't one. */
function updateOf(id: string, octets: Uint8Array, content: string, place = 0): TDraftUpdate {
	const change = draftChangeIn(octets, draftClientOf(id), TEXT_DRAFT_UPDATE_CHANGES);
	if ("refused" in change) throw new Error(change.refused);
	return { ...recordOn(id, content, place), change };
}
/** The save `id` of `content` as `saved`, which states that the text holds the updates `holds`. */
const saveOf = (id: string, content: string, saved: string, holds: readonly string[], place = 0): TDraftUpdate => ({
	...recordOn(id, content, place),
	save: { digest: textDigestOf(saved), holds: new Set(holds) },
});

/** The state each page computes. Throws where it isn't computed. */
function shared(texts: readonly THeldText[], updates: readonly TDraftUpdate[]): TSharedState {
	const state = sharedState(texts, updates);
	if ("refused" in state) throw new Error(state.refused);
	return state;
}
const shownIn = (texts: readonly THeldText[], updates: readonly TDraftUpdate[]): string => wordsOf(shared(texts, updates).shown);
/** Returns the octets in which the client of the update `id` types `inserted` over the `removed` characters after `after`, in the document of `state`. */
function typed(id: string, { shown }: TSharedState, after: string, inserted: string, removed = 0): Uint8Array {
	const doc = draftDocument([Y.encodeStateAsUpdate(shown)]);
	const text = draftText(doc);
	const place = text.toString().indexOf(after);
	if (place < 0) throw new Error(`the draft's text ${JSON.stringify(text.toString())} doesn't hold ${JSON.stringify(after)}`);
	doc.clientID = draftClientOf(id);
	const changes: Uint8Array[] = [];
	doc.on("update", (change: Uint8Array) => void changes.push(change));
	doc.transact(() => {
		text.insert(place + after.length, inserted);
		text.delete(place + after.length + inserted.length, removed);
	});
	return itemAt(changes, 0);
}
/** Every order of `members`. */
const orders = <T>(members: readonly T[]): T[][] =>
	members.length === 0 ? [[]] : members.flatMap((member, place) => orders(members.filter((_, other) => other !== place)).map((rest) => [member, ...rest]));

const RYE = "Rye is a grass.\nIt is hardy.\n";
const start = shared(heldTexts(RYE), []);

describe("the state of a draft", () => {
	it("is one text in every order of the updates of two people who start apart", () => {
		const again = shared(heldTexts(RYE), []);
		const [cereal, bread] = [updateOf("cereal", typed("cereal", start, "is a ", "cereal "), RYE), updateOf("bread", typed("bread", again, "hardy", " and makes bread"), RYE)];
		const tall = updateOf("tall", typed("tall", shared(heldTexts(RYE), [cereal]), "a ", "tall "), RYE);
		const dark = updateOf("dark", typed("dark", shared(heldTexts(RYE), [bread]), "makes ", "dark "), RYE);
		for (const order of orders([cereal, tall, bread, dark])) expect(shownIn(heldTexts(RYE), order)).toBe("Rye is a tall cereal grass.\nIt is hardy and makes dark bread.\n");
	});

	it("starts alike on every page, so two pages that start apart don't hold the text twice", () => {
		const alone = new Y.Doc();
		draftText(alone).insert(0, RYE);
		expect(wordsOf(draftDocument([Y.encodeStateAsUpdate(start.shown), Y.encodeStateAsUpdate(alone)]))).toBe(RYE.repeat(2));
		expect(wordsOf(draftDocument([Y.encodeStateAsUpdate(start.shown), Y.encodeStateAsUpdate(shared(heldTexts(RYE), []).shown)]))).toBe(RYE);
	});

	it("holds the change another write makes of the text once, for a page that read the text between and for one that didn't", () => {
		const [between, last] = ["Rye is a cerel.\nIt is hardy.\n", "Rye is a cerel.\nIt is very hardy.\n"];
		const first = updateOf("first", typed("first", start, "Rye", " (Secale)"), RYE);
		// A page corrects a word that only the text between adds.
		const onBetween = shared(heldTexts(RYE, between), [first]);
		const second = updateOf("second", typed("second", onBetween, "a cere", "a"), between, 1);
		const joined = shared(heldTexts(RYE, between, last), [second, first]);
		expect(wordsOf(joined.shown)).toBe("Rye (Secale) is a cereal.\nIt is very hardy.\n");
		const octets = Y.encodeStateAsUpdate(joined.shown);
		expect(holdsChangesOf(octets, Y.encodeStateAsUpdate(onBetween.shown)), "the page that read the text between adds the last write to it").toBe(true);
		expect(wordsOf(draftDocument([Y.encodeStateAsUpdate(onBetween.shown), octets]))).toBe(wordsOf(joined.shown));
	});

	it("keeps what a person types beside a word that another write replaces on its side of the word", () => {
		const updates = [updateOf("before", typed("before", start, "a ", "tall "), RYE), updateOf("after", typed("after", start, "grass", " of the north"), RYE)];
		expect(shownIn(heldTexts(RYE, "Rye is a cereal.\nIt is hardy.\n"), updates)).toBe("Rye is a tall cereal of the north.\nIt is hardy.\n");
	});

	it("isn't computed where the texts don't hold one that an update was written on, as for a reader who may not read it", () => {
		expect(sharedState(heldTexts("Another text."), [updateOf("cereal", typed("cereal", start, "is a ", "cereal "), RYE)])).toEqual({ refused: UNREAD_START });
	});

	it("holds an update on the text it was written on, where the text returned to an earlier one", () => {
		const other = "Rye is a cerel.\nIt is hardy.\n";
		const first = updateOf("first", typed("first", start, "Rye", " (Secale)"), RYE);
		const corrected = updateOf("corrected", typed("corrected", shared(heldTexts(RYE, other), [first]), "a cere", "a"), other, 1);
		const { shown } = shared(heldTexts(RYE, other, RYE), [corrected, first]);
		expect(lacksChange(shown)).toBe(false);
		expect(wordsOf(shown)).toContain("Rye (Secale) is a ");
	});

	it.each([
		["later than the text was replaced", at(90)],
		["that isn't a time", "soon"],
	])("holds an update on the text its digest names, where its writer stated a time %s", (_stated, generatedAtTime) => {
		const update = { ...updateOf("typed", typed("typed", start, "Rye", " (Secale)"), RYE), generatedAtTime };
		expect(shownIn(heldTexts(RYE, `${RYE}It is sown in autumn.\n`), [update])).toBe("Rye (Secale) is a grass.\nIt is hardy.\nIt is sown in autumn.\n");
	});

	it("starts again from a text that another write states, where nobody has typed a word", () => {
		const other = "Rye is a cereal.\nIt is hardy.\n";
		const cleared = [updateOf("typed", typed("typed", start, "Rye", "!"), RYE)];
		const deleted = updateOf("deleted", typed("deleted", shared(heldTexts(RYE), cleared), "Rye", "", 1), RYE);
		expect(shared(heldTexts(RYE, other), [...cleared, deleted])).toMatchObject({ open: [], from: 1 });
	});

	it("holds each line break as one line feed and each character of two code units whole", () => {
		const bread = "One 🍞\r\nTwo\r\n";
		const held = shared(heldTexts(bread), []);
		expect(wordsOf(held.shown)).toBe("One 🍞\nTwo\n");
		expect(shownIn(heldTexts(bread, "One 🥖\nTwo\n"), [updateOf("more", typed("more", held, "Two", " 🍞"), bread)])).toBe("One 🥖\nTwo 🍞\n");
	});
});

describe("a text a person saved", () => {
	const secret = updateOf("secret", typed("secret", start, "a grass", ", unlike my password"), RYE);
	const removed = updateOf("removed", typed("removed", shared(heldTexts(RYE), [secret]), "a grass", "", ", unlike my password".length), RYE);
	const bread = updateOf("bread", typed("bread", shared(heldTexts(RYE), [secret, removed]), "hardy", " and makes bread"), RYE);
	const late = updateOf("late", typed("late", shared(heldTexts(RYE), [secret, removed]), "a grass", " of the north"), RYE);
	const saved = "Rye is a grass.\nIt is hardy and makes bread.\n";
	const texts = heldTexts(RYE, saved);
	const held = ["secret", "removed", "bread"];

	it("starts the draft again, alike with its updates and once they are removed, and holds no text that a person deleted", () => {
		const { shown, open, from } = shared(texts, [secret, removed, bread, saveOf("save", RYE, saved, held)]);
		expect([wordsOf(shown), open, from]).toEqual([saved, [], 1]);
		const octets = Y.encodeStateAsUpdate(shown);
		expect(octets).toEqual(Y.encodeStateAsUpdate(shared(texts, []).shown));
		expect(new TextDecoder().decode(octets)).not.toContain("password");
	});

	it("adds the words of an update that the save left out, once, alike whichever of the saves that state the truth a page reads first", () => {
		const saves = [saveOf("one", RYE, saved, held), saveOf("two", RYE, saved, held)];
		const states = orders([secret, late, ...saves]).map((order) => shared(texts, [removed, bread, ...order]));
		const { shown, open } = itemAt(states, 0);
		expect(wordsOf(shown)).toBe("Rye is a grass of the north.\nIt is hardy and makes bread.\n");
		for (const other of states) expect(Y.encodeStateAsUpdate(other.shown)).toEqual(Y.encodeStateAsUpdate(shown));
		// A later save of those words names them as this state does, and leaves out what is typed meanwhile.
		const [next, after] = [updateOf("next", typed("next", itemAt(states, 0), "Rye", " (Secale)"), saved, 1), wordsOf(shown)];
		const again = saveOf(
			"again",
			saved,
			after,
			open.map(({ id }) => id),
			1,
		);
		expect(shownIn(heldTexts(RYE, saved, after), [secret, removed, bread, late, next, again, ...saves])).toBe(after.replace("Rye", "Rye (Secale)"));
	});

	it("isn't taken from a save whose updates don't make the text, so a writer can't leave out another's words", () => {
		const cereal = "Rye is a cereal.\nIt is hardy.\n";
		const claim = saveOf("claim", RYE, cereal, held);
		expect(shownIn(heldTexts(RYE, cereal), [secret, removed, bread, claim])).toBe("Rye is a cereal.\nIt is hardy and makes bread.\n");
		const without = shared(texts, [secret, removed, bread, late, claim]);
		expect(without.open.map(({ id }) => id).sort()).toEqual(["bread", "late", "removed", "secret"]);
	});

	it("is followed by the change of a later write", () => {
		const then = "Rye is a grass.\nIt is hardy, too, and makes bread.\n";
		const more = updateOf("more", typed("more", shared(texts, []), "Rye", " (Secale)"), saved, 1);
		expect(shownIn(heldTexts(RYE, saved, then), [secret, removed, bread, more])).toBe("Rye (Secale) is a grass.\nIt is hardy, too, and makes bread.\n");
	});
});

describe("two updates that state one client", () => {
	it("make two texts in two orders, so a page reads an update by the client its id names alone", () => {
		const [ada, ben] = [statedChange(7, [{ text: "Ada's words " }], [], 0), statedChange(7, [{ text: "Ben's " }], [], 0)];
		expect(wordsOf(draftDocument([ada, ben]))).not.toBe(wordsOf(draftDocument([ben, ada])));
		for (const [id, octets] of [
			["ada", ada],
			["ben", ben],
		] as const)
			expect(draftChangeIn(octets, draftClientOf(id), TEXT_DRAFT_UPDATE_CHANGES)).toHaveProperty("refused");
	});

	it("are both left out where their ids name one client, as a writer can find two ids that do", () => {
		const [ada, ben] = CLASHING_NONCES;
		expect(draftClientOf(ada)).toBe(draftClientOf(ben));
		const texts = heldTexts("Rye");
		const updates = CLASHING_NONCES.map((id) => updateOf(id, statedChange(draftClientOf(id), [{ text: `${id} ` }], [], 0), "Rye"));
		for (const read of [updates, [...updates].reverse()]) {
			const state = shared(texts, read);
			expect(wordsOf(state.shown)).toBe("Rye");
			expect([...state.clashing].sort()).toEqual([ada, ben]);
		}
	});
});

// Each case computes the slowest state its bound admits, which takes about half a second on an idle machine.
describe("the changes of a draft", { timeout: 30_000 }, () => {
	const text = "a".repeat(DRAFT_CHANGES * 2);
	const first = shared(heldTexts(text), []);
	const [client] = [...Y.decodeStateVector(Y.encodeStateVector(first.shown)).keys()];
	/** Updates of `count` one-character inserts, each beside a character before the one the last was beside, which Yjs searches past all of those. */
	const slowest = (count: number): TDraftUpdate[] =>
		Array.from({ length: Math.ceil(count / TEXT_DRAFT_UPDATE_CHANGES) }, (_, part) => {
			const pieces = Array.from({ length: Math.min(TEXT_DRAFT_UPDATE_CHANGES, count - part * TEXT_DRAFT_UPDATE_CHANGES) }, (_, piece) => ({
				text: "x",
				before: [Number(client), count - part * TEXT_DRAFT_UPDATE_CHANGES - piece] as const,
			}));
			return updateOf(`u${part}`, statedChange(draftClientOf(`u${part}`), pieces, [], 0), text);
		});

	it("are computed up to a bound, past which each page states why the draft isn't shown", () => {
		expect(shared(heldTexts(text), slowest(DRAFT_CHANGES - 1)).changes).toBe(DRAFT_CHANGES);
		expect(sharedState(heldTexts(text), slowest(DRAFT_CHANGES))).toEqual({ refused: PAST_COMPUTED });
	});

	it("are computed up to a count of the characters that other writes replace under them", () => {
		const [line, writes] = ["Rye is a grass.\n".repeat(10_000), Math.ceil(COMPARED_CHARACTERS / 160_000 / 2) + 1];
		const texts = heldTexts(...Array.from({ length: writes + 1 }, (_, write) => `${write}\n${line}`));
		const note = updateOf("note", statedChange(draftClientOf("note"), [{ text: "x" }], [], 0), itemAt(texts, 0).content);
		expect(sharedState(texts, [note])).toEqual({ refused: PAST_COMPUTED });
		expect(sharedState(texts, []), "a text that nobody typed on").toHaveProperty("from", writes);
	});

	it("count the text that each save makes a page compute again", () => {
		const [long, short] = ["Rye is a grass.\n".repeat(10_000), "Rye"];
		const saves = (count: number) => [
			updateOf("note", statedChange(draftClientOf("note"), [{ text: "x" }], [], 0), long),
			...Array.from({ length: count }, (_, at) => saveOf(`s${at}`, long, short, [])),
		];
		const most = Math.floor((COMPARED_CHARACTERS - long.length - short.length) / long.length);
		expect(shared(heldTexts(long, short), saves(most)).from).toBe(0);
		expect(sharedState(heldTexts(long, short), saves(most + 1))).toEqual({ refused: PAST_COMPUTED });
	});

	it("count the updates that each save makes a page compute again", () => {
		const updates = slowest(DRAFT_CHANGES / 4);
		const saves = Array.from({ length: 4 }, (_, at) =>
			saveOf(
				`s${at}`,
				text,
				"another text",
				updates.map(({ id }) => id),
			),
		);
		expect(sharedState(heldTexts(text, "another text"), [...updates, ...saves])).toEqual({ refused: PAST_COMPUTED });
	});
});

describe("what a person typed", () => {
	it("is one change of few pieces, however many keys they pressed", () => {
		const doc = draftDocument([Y.encodeStateAsUpdate(start.shown)]);
		doc.clientID = draftClientOf("keys");
		const keys: Uint8Array[] = [];
		doc.on("update", (change: Uint8Array) => void keys.push(change));
		for (const [place, key] of [..." and tall"].entries()) draftText(doc).insert(RYE.indexOf(".") + place, key);
		draftText(doc).delete(0, 1);
		const joined = joinedChange([Y.encodeStateAsUpdate(start.shown)], keys);
		expect(updateOf("keys", joined ?? new Uint8Array(), RYE).change?.changes, "the words, and the deletion").toBe(2);
		expect(joinedChange([Y.encodeStateAsUpdate(doc)], keys), "words the draft holds").toBeUndefined();
	});

	it("is carried into another draft as they typed it, and as one part of the text where it changes many", () => {
		const other = "Rye is a cereal.\nIt is hardy.\n";
		const base = Y.encodeStateAsUpdate(start.shown);
		const state = Y.mergeUpdates([base, typed("one", start, "is a ", "tall "), typed("two", start, "hardy", " and dark")]);
		const carried = (most: number) => {
			const next = draftDocument([Y.encodeStateAsUpdate(shared(heldTexts(other), []).shown)]);
			const { replaced } = carryInto(next, { base, state }, draftClientOf("carried"), most);
			return [wordsOf(next), replaced];
		};
		expect(carried(10)).toEqual(["Rye is a tall cereal.\nIt is hardy and dark.\n", 2]);
		expect(carried(1)).toEqual(["Rye is a tall cereal.\nIt is hardy and dark.\n", 1]);
	});

	it("changes a text only where it differs", () => {
		const doc = draftDocument([Y.encodeStateAsUpdate(start.shown)]);
		expect(changeInto(doc, RYE, CHANGED_PARTS.typed, 7, 10).replaced).toBe(0);
	});
});
