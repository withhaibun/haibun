import { describe, expect, it } from "vitest";
import { SEQUENCE_CELLS, sequenceChanges, type TSequenceChange } from "./sequence-changes.js";

const words = (text: string): string[] => (text === "" ? [] : text.split(" "));

/** The sequence that `changes` make of `before`, with the members they add read from `after`. */
function changed(before: readonly string[], after: readonly string[], changes: readonly TSequenceChange[]): string[] {
	const kept = [...before];
	for (const { at, removed, from, added } of [...changes].reverse()) kept.splice(at, removed, ...after.slice(from, from + added));
	return kept;
}

/** Every sequence of `letters` of at most `length` members. */
const sequencesOf = (letters: readonly string[], length: number): string[][] =>
	length === 0 ? [[]] : [[], ...letters.flatMap((letter) => sequencesOf(letters, length - 1).map((rest) => [letter, ...rest]))];

/** The length of the longest common subsequence of two sequences, by its definition. */
const commonLength = ([a, ...restA]: readonly string[], [b, ...restB]: readonly string[]): number =>
	a === undefined || b === undefined ? 0 : a === b ? 1 + commonLength(restA, restB) : Math.max(commonLength(restA, [b, ...restB]), commonLength([a, ...restA], restB));

describe("the changes that turn one sequence into another", () => {
	it("states each run of members that is replaced, removed or added, and leaves the others", () => {
		expect(sequenceChanges(words("a b c d e"), words("a x c e f"))).toEqual([
			{ at: 1, removed: 1, from: 1, added: 1 },
			{ at: 3, removed: 1, from: 3, added: 0 },
			{ at: 5, removed: 0, from: 4, added: 1 },
		]);
		expect(sequenceChanges(words("a b"), words("a b"))).toEqual([]);
		expect(sequenceChanges([], words("a b"))).toEqual([{ at: 0, removed: 0, from: 0, added: 2 }]);
	});

	it("gives the second sequence from the first, and removes as few members as any changes do", () => {
		const sequences = sequencesOf(["a", "b", "c"], 4);
		for (const before of sequences)
			for (const after of sequences) {
				const changes = sequenceChanges(before, after);
				expect(changed(before, after, changes)).toEqual(after);
				expect(before.length - changes.reduce((sum, { removed }) => sum + removed, 0)).toBe(commonLength(before, after));
			}
	});

	it("replaces the part that differs whole where a comparison of its members would pass the bound", () => {
		const side = Math.ceil(Math.sqrt(SEQUENCE_CELLS));
		const numbered = (letter: string) => Array.from({ length: side }, (_, at) => `${letter}${at}`);
		const [before, after] = [
			["first", ...numbered("a"), "last"],
			["first", ...numbered("b"), "last"],
		];
		expect(sequenceChanges(before, after)).toEqual([{ at: 1, removed: side, from: 1, added: side }]);
	});
});
