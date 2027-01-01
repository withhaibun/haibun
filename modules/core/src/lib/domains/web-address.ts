/**
 * The addresses a page links to and a record's id can be: a URL whose scheme is a web scheme, the origin of one, and the address of a
 * resource. An address of a file on one computer isn't among them, since no other reader can open it. A segment of an address's path holds
 * any text, percent-encoded.
 */
import { isIriText } from "./iri.js";

/** The characters encodeURIComponent leaves that RFC 3986 reserves as sub-delimiters. */
const SUB_DELIMITERS = /[!'()*]/g;

/** Returns text as one RFC 3986 path segment: its unreserved characters, and each other character percent-encoded. */
export const pathSegment = (text: string): string => encodeURIComponent(text).replace(SUB_DELIMITERS, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Returns the text a path segment encodes, which reverses `pathSegment`, or undefined where its escapes don't encode text in UTF-8, as an address
 *  that another party writes may not. */
export function segmentText(segment: string): string | undefined {
	try {
		return decodeURIComponent(segment);
	} catch (caught) {
		if (caught instanceof URIError) return undefined;
		throw caught;
	}
}

/** The URL schemes a link on a page may use. A `javascript:` URL runs script, so the set excludes it. */
const WEB_SCHEMES = new Set(["http:", "https:"]);

/** What follows the scheme of an address that names a host (RFC 3986, section 3.2). A term of a vocabulary whose prefix is spelled as a web scheme, as the W3C's `http:Request` is, names none. */
const NAMES_A_HOST = /^[a-z]+:\/\//i;

/** Returns whether a value is a URL of a host whose scheme is in WEB_SCHEMES. */
export const isWebAddress = (value: string): boolean => NAMES_A_HOST.test(value) && URL.canParse(value) && WEB_SCHEMES.has(new URL(value).protocol);

/** The URL scheme of a file on the computer that reads it. */
const FILE_SCHEME = "file:";

/** Returns whether a value is a URL of a file on the computer that reads it. */
export const isLocalFileAddress = (value: string): boolean => URL.canParse(value) && new URL(value).protocol === FILE_SCHEME;

/** The start of the address of a resource apart from any record of it: a web address, a DID (DID Core §3.1) or a UUID's URN (RFC 9562). */
const RESOURCE_ADDRESS = /^(?:https?:\/\/|did:[a-z0-9]+:|urn:uuid:)./;

/** Returns whether an id is itself the address of a resource, so a reader can match the record that has it with whatever else names that address. */
export const isResourceAddress = (id: string): boolean => RESOURCE_ADDRESS.test(id) && isIriText(id);

/** Returns the origin of a web address, or undefined for a value that isn't one, such as a record's id. */
export const webOriginOf = (value: string): string | undefined => (isWebAddress(value) ? new URL(value).origin : undefined);
