/**
 * HTTP basic auth as haibun states it: the people a web server admits, named `user:password`, and the header with which a caller
 * signs in to it.
 */
import { base64 } from "./base64.js";
import { MODULE_OPTION_PREFIX } from "./protocol.js";

/** A person a server admits by HTTP basic auth. */
export type TBasicAuthUser = { username: string; password: string };

/** The web server's option naming the people its basic auth admits, which an instance a run launches inherits from it. */
export const BASIC_AUTH_OPTION = `${MODULE_OPTION_PREFIX}WEBSERVERSTEPPER_BASIC_AUTH`;

/** The refusal for a list entry, by its position, that isn't in the form user:password. */
export const malformedBasicAuthEntry = (position: number): string => `basic auth entry ${position} isn't in the form user:password`;

/** Each entry of a `user:password` list, comma-separated. An entry without a colon states a password alone. */
const listedUsers = (listed: string): TBasicAuthUser[] =>
	listed.split(",").map((entry) => {
		const colon = entry.indexOf(":");
		return { username: entry.slice(0, Math.max(colon, 0)).trim(), password: entry.slice(colon + 1) };
	});

/** The people a `user:password` list names. A malformed entry is refused, naming its position and not its text. */
export const basicAuthUsers = (listed: string): TBasicAuthUser[] =>
	listedUsers(listed).map((user, at) => {
		if (user.username.length === 0 || user.password.length === 0) throw new Error(malformedBasicAuthEntry(at + 1));
		return user;
	});

/** The passwords a `user:password` list states. */
export const basicAuthPasswords = (listed: string): string[] => listedUsers(listed).map(({ password }) => password);

/** The `Authorization` value that signs in to basic auth as `user`. */
export const basicAuthorization = ({ username, password }: TBasicAuthUser): string => `Basic ${base64(new TextEncoder().encode(`${username}:${password}`))}`;
