/**
 * The addresses a page links to: a URL whose scheme is a web scheme, and the origin of one. An address of a file on one computer isn't
 * among them, since no other reader can open it.
 */

/** The URL schemes a link on a page may use. A `javascript:` URL runs script, so the set excludes it. */
const WEB_SCHEMES = new Set(["http:", "https:"]);

/** Returns whether a value is a URL whose scheme is in WEB_SCHEMES. */
export const isWebAddress = (value: string): boolean => URL.canParse(value) && WEB_SCHEMES.has(new URL(value).protocol);

/** The URL scheme of a file on the computer that reads it. */
const FILE_SCHEME = "file:";

/** Returns whether a value is a URL of a file on the computer that reads it. */
export const isLocalFileAddress = (value: string): boolean => URL.canParse(value) && new URL(value).protocol === FILE_SCHEME;

/** Returns the origin of a web address, or undefined for a value that isn't one, such as a record's id. */
export const webOriginOf = (value: string): string | undefined => (isWebAddress(value) ? new URL(value).origin : undefined);
