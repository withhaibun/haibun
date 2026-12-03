/**
 * The keys that move a reader through a list of items, as a column's items and a graph's lines take them: a step down or up,
 * or to the first or the last.
 */

/** Each key that moves a reader, by the index it moves the reader at `at` to among `last + 1` items. */
const STEPS: Readonly<Record<string, (at: number, last: number) => number>> = {
	ArrowDown: (at, last) => Math.min(at + 1, last),
	ArrowUp: (at) => Math.max(at - 1, 0),
	Home: () => 0,
	End: (_at, last) => last,
};

/** The index `key` moves a reader at `at` to among `count` items, the first where `at` isn't an item's index; undefined for a key
 *  that doesn't move a reader, or an empty list. */
export function indexAfterKey(at: number, count: number, key: string): number | undefined {
	const step = STEPS[key];
	if (step === undefined || count === 0) return undefined;
	return at < 0 || at >= count ? 0 : step(at, count - 1);
}
