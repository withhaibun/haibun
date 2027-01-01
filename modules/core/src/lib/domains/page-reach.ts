/**
 * What a document of an instance reaches: its own origin, the origins the deployment states, and no other. The web server states it for each
 * response it sends (`adapters/server-hono.ts` of the web server), whatever its route states beside it, and a report opened from a file states it
 * in its own markup. An instance's pages draw confidential records, and a request to another host states that a person reads one.
 */

import { MODULE_OPTION_PREFIX } from "./protocol.js";

/** The web server's option that states each other origin a page of the instance may read from, which a page's refusal names. */
export const PAGE_ORIGINS_OPTION = `${MODULE_OPTION_PREFIX}WEBSERVERSTEPPER_PAGE_ORIGINS`;

/** The header that carries a response's policy. */
export const POLICY_HEADER = "Content-Security-Policy";
/** A policy's source for the document's own origin. */
export const OWN_ORIGIN = "'self'";

/** What a document holds itself: an address that carries its content, and a file its own code made. */
const HELD_HERE = ["data:", "blob:"];
/** The code a document holds or builds, which another policy of the response admits or refuses. This policy states addresses alone. */
const CODE_HELD_HERE = ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'"];

// C-DECISION: every kind of request has one list, `default-src`, which also holds for the kinds a later browser adds.
// C-DECISION: a stated origin gives a page what it reads and shows, never a script, a worker or a form's destination, since a script it sent would run
// with the page's key.
/** The policy that holds a document to its own origin and `origins`. A response's policies are each enforced, so a request passes this one and any
 *  other the response states. `'strict-dynamic'` in a page's own script policy admits a script by what loads it, whatever its address, and this
 *  policy admits it by its address. */
export const reachPolicy = (origins: readonly string[]): string =>
	[
		["default-src", OWN_ORIGIN, ...HELD_HERE, ...CODE_HELD_HERE, ...origins],
		["script-src", OWN_ORIGIN, ...HELD_HERE, ...CODE_HELD_HERE],
		["base-uri", OWN_ORIGIN],
		["form-action", OWN_ORIGIN],
	]
		.map((directive) => directive.join(" "))
		.join("; ");

/** The referrer policy of a document: a request to another origin, such as a link a reader follows, doesn't state the page it was made from. */
export const REFERRER_POLICY = "same-origin";
