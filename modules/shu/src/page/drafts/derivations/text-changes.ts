/**
 * The changes between two versions of a text: the lines that differ, in them the words that differ, and in those, where a person typed the
 * change, the characters that differ. An edit of one word in a long line is then a change of that word, and what another person writes
 * elsewhere in the line at the same time stays where they wrote it.
 */
import { SEQUENCE_CELLS, sequenceChanges } from "@haibun/core/lib/derivations/sequence-changes.js";

/** One change of a text: the text `removed` at `at`, counted in UTF-16 code units as a string is, is replaced by `inserted`. */
export type TTextChange = { readonly at: number; readonly removed: string; readonly inserted: string };

/** A line with the line break that ends it. */
const LINE = /[^\n]*\n|[^\n]+/g;
/** A word, as a run of letters, marks, digits and underscores, or any other character whole. */
const WORD = /[\p{L}\p{M}\p{N}_]+|./gsu;
const CHARACTER = /./gsu;

/** The parts of a text that a change replaces whole, each found in what the one before it replaced. */
export const CHANGED_PARTS = {
	/** What a write replaces, such as a step's or a model's: whole words, so a word it writes is there whole where another person deleted the word it replaced. */
	written: [LINE, WORD],
	/** What a person types: characters, so two people who type in one word each add their own. */
	typed: [LINE, WORD, CHARACTER],
} as const;

const partsOf = (text: string, part: RegExp): string[] => [...text.matchAll(part)].map(([found]) => found);

/** Returns the changes that turn `before` into `after`, in order, each of the smallest of `parts` that differ. The changes of one kind of part share the bound of
 *  one comparison, so a text of many long lines is compared in a bounded time too, and a line past its share is replaced whole. */
export const textChanges = (before: string, after: string, parts: readonly RegExp[]): TTextChange[] =>
	parts.reduce<TTextChange[]>(
		(changes, part) =>
			changes.flatMap(({ at: start, removed, inserted }) => {
				const [was, is] = [partsOf(removed, part), partsOf(inserted, part)];
				return sequenceChanges(was, is, SEQUENCE_CELLS / changes.length).map(({ at, removed: count, from, added }) => ({
					at: start + was.slice(0, at).join("").length,
					removed: was.slice(at, at + count).join(""),
					inserted: is.slice(from, from + added).join(""),
				}));
			}),
		[{ at: 0, removed: before, inserted: after }],
	);

/** Returns the one change that turns `before` into `after`: the text from the first character that differs to the last. */
export function replacedPart(before: string, after: string): TTextChange {
	const [was, is] = [[...before], [...after]];
	const shorter = Math.min(was.length, is.length);
	let [first, last] = [0, 0];
	while (first < shorter && was[first] === is[first]) first++;
	while (last < shorter - first && was[was.length - 1 - last] === is[is.length - 1 - last]) last++;
	const between = (characters: readonly string[]) => characters.slice(first, characters.length - last).join("");
	return { at: was.slice(0, first).join("").length, removed: between(was), inserted: between(is) };
}
