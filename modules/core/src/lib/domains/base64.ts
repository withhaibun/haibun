/**
 * The base64 and the base64url form of octets (RFC 4648), written and read the same way in a page and in an instance. Each octet is
 * converted on its own, so octets of any length are, where a call that takes one argument for each octet fails past some 100,000 of them.
 */

/** Returns octets in base64 (RFC 4648 §4). */
export const base64 = (octets: Uint8Array): string => btoa(Array.from(octets, (octet) => String.fromCharCode(octet)).join(""));

/** Returns octets in unpadded base64url (RFC 4648 §5). */
export const base64url = (octets: Uint8Array): string => base64(octets).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Returns the octets a text states in base64 or in base64url. Throws where the text is in neither. */
export const base64Octets = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

/** Returns the octets a percent-encoded text states (RFC 3986 §2.1), each as the character of its number, as `btoa` takes them. A character outside ASCII states its octets in UTF-8. */
export const octetText = (text: string): string =>
	text.replace(/[^\p{ASCII}]+/gu, encodeURIComponent).replace(/%([0-9A-Fa-f]{2})/g, (_, octet: string) => String.fromCharCode(Number.parseInt(octet, 16)));
