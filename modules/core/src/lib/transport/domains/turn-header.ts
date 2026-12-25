/** What a request to this instance states of the model's turn it is made in, where the request isn't a call whose envelope states it: a page that a turn
 *  acted on sends each request to this instance with the header, which the browser that drives the page adds. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { fromJsonText } from "../../domains/json-text.js";
import { TurnSchema, type TTurn } from "../../domains/turn.js";

/** The header that states the model's turn of a request, signed by the process that opened the turn. */
export const TURN_HEADER = "haibun-turn";

// C-DECISION: the header is signed under a key that this process makes as it starts and holds alone, since a page's own proof can't cover a header the browser adds after the
// page signs, and the header names the agents of what the request writes. A held page's requests reach this process alone, so no other one reads the header.
const SIGNING_KEY = randomBytes(32);
const signatureOf = (stated: string): string => createHmac("sha256", SIGNING_KEY).update(stated).digest("hex");
/** What stands between the turn a header states and its signature. */
const BEFORE_SIGNATURE = ".";

/** The refusal of a header that this process didn't sign. */
export const UNSIGNED_TURN =
	"this instance didn't sign the turn it states. Send the request without the header, since this instance adds it to the requests of a page its turns act on";

/** Returns the value of TURN_HEADER for `turn`, in the characters a header's value may hold, with the signature of this process. */
export function turnHeader(turn: TTurn): string {
	const stated = encodeURIComponent(JSON.stringify(turn));
	return `${stated}${BEFORE_SIGNATURE}${signatureOf(stated)}`;
}

/** Returns the turn of a request from the value of its TURN_HEADER, or undefined where the request states none. Throws where this process didn't sign it. */
export function turnOfHeader(header: string | null | undefined): TTurn | undefined {
	if (header === null || header === undefined) return undefined;
	const end = header.lastIndexOf(BEFORE_SIGNATURE);
	const [stated, signature] = [header.slice(0, Math.max(end, 0)), Buffer.from(header.slice(end + 1))];
	const expected = Buffer.from(signatureOf(stated));
	if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new Error(UNSIGNED_TURN);
	return fromJsonText(TurnSchema).parse(decodeURIComponent(stated));
}

/** The receiver a refusal names where a request of a turn asks a route of this instance whose handler acts outside the turn. */
export const unboundRoute = (method: string, path: string): string => `the route ${method.toUpperCase()} ${path} of this instance, which acts outside the turn`;
