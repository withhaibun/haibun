/**
 * HTTP basic auth as haibun states it: the people a web server admits, named `user:password`, and the header with which a caller
 * signs in to it.
 */
import { MODULE_OPTION_PREFIX } from "./protocol.js";

/** A person a server admits by HTTP basic auth. */
export type TBasicAuthUser = { username: string; password: string };

/** The web server's option naming the people its basic auth admits, which an instance a run launches inherits from it. */
export const BASIC_AUTH_OPTION = `${MODULE_OPTION_PREFIX}WEBSERVERSTEPPER_BASIC_AUTH`;

/** The refusal for a list entry, by its position, that isn't in the form user:password. */
export const malformedBasicAuthEntry = (position: number): string => `basic auth entry ${position} isn't in the form user:password`;

/** The people a `user:password` list names, comma-separated. A malformed entry is refused, naming its position and not its text. */
export function basicAuthUsers(listed: string): TBasicAuthUser[] {
	return listed.split(",").map((entry, at) => {
		const colon = entry.indexOf(":");
		const [username, password] = [entry.slice(0, colon).trim(), entry.slice(colon + 1)];
		if (colon < 1 || password.length === 0) throw new Error(malformedBasicAuthEntry(at + 1));
		return { username, password };
	});
}

/** The `Authorization` value that signs in to basic auth as `user`. */
export const basicAuthorization = ({ username, password }: TBasicAuthUser): string => `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${username}:${password}`)))}`;
