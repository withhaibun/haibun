/** A label cut to the width of the mark it stands on: it ends with an ellipsis, and keeps its first words whatever the width, so on a narrow mark it runs past the mark. */

/** The words of a name a label cut to its mark's width always keeps. */
export const LABEL_MIN_WORDS = 3;

/** The character a label that is cut to its mark's width ends with. */
export const LABEL_ELLIPSIS = "\u2026";

/** Returns how many characters of `text` its first `LABEL_MIN_WORDS` words end within: all of them where it holds no more words than that.
 *  A word holds a letter or a digit, so a mark before a name, such as a task's state, doesn't count as one. */
export const leastLength = (text: string): number => {
	const last = [...text.matchAll(/\S+/g)].filter(([word]) => /[\p{L}\p{N}]/u.test(word))[LABEL_MIN_WORDS - 1];
	return last === undefined ? text.length : last.index + last[0].length;
};

/** Returns the first `length` characters of `text`, without a trailing space or half of a surrogate pair, followed by the ellipsis. */
const cutAt = (text: string, length: number): string => `${text.slice(0, /[\uD800-\uDBFF]/.test(text.charAt(length - 1)) ? length - 1 : length).trimEnd()}${LABEL_ELLIPSIS}`;

/** Returns `text` where `widthOf` it is within `fit`, or as much of it as is with an ellipsis after it, and never less than its first words. */
export function cutToFit(text: string, fit: number, widthOf: (text: string) => number): string {
	let [low, high] = [leastLength(text), text.length - 1];
	if (low > high || widthOf(text) <= fit) return text;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (widthOf(cutAt(text, middle)) <= fit) low = middle;
		else high = middle - 1;
	}
	return cutAt(text, low);
}
