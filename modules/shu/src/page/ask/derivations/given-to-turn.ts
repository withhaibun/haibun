/**
 * What a question gives its turn. The page states it beside the control that sends the question, and signs it as the question is sent where its agent isn't allowed it already, so what a reader reads and what the page signs come
 * from this one reading.
 */
import { Access, ceilingFor, narrowerAccess, type AccessQueryLevel, type Visibility } from "@haibun/core/lib/domains/access-levels.js";

/** What a turn reads of the instance and the actions it uses there, and whether it reads the confidential records of its conversation, which it reads nowhere else. */
export type TGivenToTurn = { readonly reads: Visibility; readonly uses: readonly string[]; readonly conversation: boolean };

/** What the page holds and the question states: the most the page reads, the level its views are read at, what the target's host is sent, and whether the page may give an action. */
export type TGiving = { ceiling: Visibility; readLevel: AccessQueryLevel; receives: Visibility; may: (action: string) => boolean };

// X-DECISION: a turn's questions and responses are stored confidential, so a page that reads confidential records gives each turn the read of its own conversation, at whatever level its views are read.
/** Returns what a turn is given of `actions`, those the instance names for a turn. It reads no more of the instance than its page, its question and its target's host each do. */
export const givenToTurn = ({ ceiling, readLevel, receives, may }: TGiving, actions: readonly string[]): TGivenToTurn => ({
	reads: narrowerAccess(narrowerAccess(ceiling, ceilingFor(readLevel)), receives),
	uses: [...new Set(actions)].filter(may).sort(),
	conversation: ceiling === Access.confidential,
});
