/**
 * The texts a test writes in the values an instance holds at one level, or as a secret, and that no other text of the instance states. A response that
 * holds one shows a value of that level, so a test of a surface reads the response for the marks its reader isn't returned.
 */
import { isReturned } from "../domains/actions.js";
import { ACCESS_BROADEST_FIRST } from "../domains/access-levels.js";
import type { AccessLevel } from "../domains/resources.js";

/** The mark of a value held at `level`. */
export const levelMark = (level: AccessLevel): string => `held-at-${level}-alone-zq7`;
/** The mark of a secret, which no reader is returned. */
export const SECRET_MARK = "held-as-a-secret-zq7";

/** Returns the marks `text` states that a reader at `reads` isn't returned (`isReturned`): the secret's, and that of each level the reader doesn't read. */
export const marksAbove = (text: string, reads: AccessLevel): string[] =>
	[SECRET_MARK, ...ACCESS_BROADEST_FIRST.filter((level) => !isReturned({ level }, reads, undefined)).map(levelMark)].filter((mark) => text.includes(mark));

/** The finding of a response that states a mark its reader isn't returned. */
export const aboveReaderFinding = (from: string, reads: AccessLevel, marks: readonly string[]): string => `${from} returned ${marks.join(", ")} to a caller that reads at ${reads}`;
