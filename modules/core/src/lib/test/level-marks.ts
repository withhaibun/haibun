/**
 * The texts a test writes in the values an instance holds at one level, or as a secret, and that no other text of the instance states. Each one names the value it stands in, such as a type and its
 * field, before the mark of its level. A response that holds one shows that value, so a test of a surface reads the response for the marks its reader isn't returned.
 */
import { isReturned } from "../domains/actions.js";
import { ACCESS_BROADEST_FIRST, type Visibility } from "../domains/access-levels.js";
import type { AccessLevel } from "../domains/resources.js";

/** What a reader reads: the level of its read, or undefined where it holds no permission. */
export type TReads = Visibility | undefined;

/** The mark of a value held at `level`. */
export const levelMark = (level: AccessLevel): string => `held-at-${level}-alone-zq7`;
/** The mark of a secret, which no reader is returned. */
export const SECRET_MARK = "held-as-a-secret-zq7";
/** The text of the value `named`, with `mark`. */
export const markedText = (named: string, mark: string): string => `${named}-${mark}`;

/** Whether a reader that reads at `reads` is returned a value at `level`. A reader without a permission is returned none. */
export const readsLevel = (reads: TReads, level: AccessLevel): boolean => reads !== undefined && isReturned({ level }, reads, undefined);
/** Returns the words that name what a reader reads. */
export const readerSaid = (reads: TReads): string => (reads === undefined ? "a caller without a permission" : `a caller that reads at ${reads}`);

/** Returns each text with a mark that `text` states and that a reader at `reads` isn't returned (`isReturned`): a secret's, and one of each level the reader doesn't read. */
export const marksAbove = (text: string, reads: TReads): string[] => {
	const marks = [SECRET_MARK, ...ACCESS_BROADEST_FIRST.filter((level) => !readsLevel(reads, level)).map(levelMark)];
	return [...new Set(marks.flatMap((mark) => (text.includes(mark) ? (text.match(new RegExp(`[\\w-]*${mark}`, "g")) ?? []) : [])))];
};

/** The finding of a response that states texts its reader isn't returned. */
export const aboveReaderFinding = (from: string, reads: TReads, texts: readonly string[]): string => `${from} returned ${texts.join(", ")} to ${readerSaid(reads)}`;
