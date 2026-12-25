/** What a request to this instance states of the model's turn it is made in, where the request isn't a call whose envelope states it: a page that a turn
 *  acted on sends each request to this instance with the header, which the browser that drives the page adds. */
import { fromJsonText } from "../../domains/json-text.js";
import { ReaderLimitSchema, type TReaderLimit } from "../../domains/readable.js";

/** The header that states what the turn of a request opened at. */
// C-DECISION: the header isn't signed or checked, since it only narrows what its request does: a call whose envelope states a turn too
// runs in the one of the two that admits less (`narrowedTurn`). A sender that states it to this instance bounds itself.
export const TURN_HEADER = "haibun-turn";

/** Returns the value of TURN_HEADER for a turn that opened at `turn`, in the characters a header's value may hold. */
export const turnHeader = (turn: TReaderLimit): string => encodeURIComponent(JSON.stringify(turn));

/** Returns what the turn of a request opened at, from the value of its TURN_HEADER, or undefined where the request states none. */
export const turnOfHeader = (stated: string | null | undefined): TReaderLimit | undefined =>
	stated === null || stated === undefined ? undefined : fromJsonText(ReaderLimitSchema).parse(decodeURIComponent(stated));

/** The receiver a refusal names where a request of a turn asks a route of this instance whose handler acts outside the turn. */
export const unboundRoute = (method: string, path: string): string => `the route ${method.toUpperCase()} ${path} of this instance, which acts outside the turn`;
