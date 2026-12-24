/**
 * The conduit of a page that carries a record of actuality. A site doesn't serve the page, so each call fails as a call to a
 * site that doesn't respond, and each read reads what the page carries.
 */
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import type { TConduit } from "../ports.js";

/** Why a call of a carried page fails. */
export const CARRIED_UNSERVED_SAID = "a page that carries a record of actuality isn't served by a site";

/** Returns the conduit of a page that carries a record of actuality. */
export function carriedConduit(): TConduit {
	const refuse = (method: string): Promise<never> => Promise.reject(new ServerUnreachable(method, new Error(CARRIED_UNSERVED_SAID)));
	const conduit: TConduit = {
		follow: (link) => refuse(link.method),
		followStream: (link) => refuse(link.method),
		group: () => refuse("a group of calls"),
		sign: (link) => refuse(link.method),
	};
	return conduit;
}
