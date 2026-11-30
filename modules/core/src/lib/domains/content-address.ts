/**
 * A content hash and a record's content address. The hash is the SHA-256 of octets, or of a text's UTF-8 octets, in base64url (RFC 4648 §5)
 * without padding. A record's content address is the RFC 6920 named-information URI of the hash of the canonical JSON (RFC 8785)
 * of its type and the values its key's fields state, so two writes of one content name one record. Both compute synchronously,
 * so a write in a page derives the same id as a write in a store.
 */
import { sha256 } from "@noble/hashes/sha2.js";

/** The scheme and the hash algorithm of a content address (RFC 6920 §3). */
/** The prefix of a content address, a named information URI over SHA-256 (RFC 6920). */
export const NAMED_INFORMATION_SHA256 = "ni:///sha-256;";

/** Returns octets in unpadded base64url (RFC 4648 §5). */
export const base64url = (octets: Uint8Array): string =>
	btoa(String.fromCharCode(...octets))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");

/** Returns the SHA-256 of octets in unpadded base64url. */
export const octetsHash = (octets: Uint8Array): string => base64url(sha256(octets));

/** A hash of octets that arrive in parts, such as a download's chunks: each part updates it, and its digest is the `octetsHash` of
 *  the parts joined. */
export const octetsHasher = (): { update(octets: Uint8Array): void; digest(): string } => {
	const hash = sha256.create();
	return { update: (octets) => void hash.update(octets), digest: () => base64url(hash.digest()) };
};

/** Returns the SHA-256 of a text's UTF-8 octets in unpadded base64url. */
export const contentHash = (text: string): string => octetsHash(new TextEncoder().encode(text));

/** Returns whether a value states its JSON form through `toJSON`, as a Date does. */
const statesJson = (value: object): value is { toJSON: () => unknown } => typeof (value as { toJSON?: unknown }).toJSON === "function";

/** Returns a JSON value with each object's members in the order of their names' UTF-16 code units, and a value that states its
 *  JSON form, such as a Date, as that form. ECMAScript's JSON.stringify writes strings and numbers as RFC 8785 states them, so
 *  the JSON text of the sorted value is the canonical form. */
const sorted = (value: unknown): unknown =>
	Array.isArray(value)
		? value.map(sorted)
		: typeof value === "object" && value !== null && statesJson(value)
			? sorted(value.toJSON())
			: typeof value === "object" && value !== null
				? Object.fromEntries(
						Object.keys(value)
							.sort()
							.map((name) => [name, sorted((value as Record<string, unknown>)[name])]),
					)
				: value;

/** Returns the canonical JSON (RFC 8785) of a value. */
export const canonicalJson = (value: unknown): string => JSON.stringify(sorted(value));

/** Returns the content address of a `label` record whose key's fields state `values`, in the key's order. */
export const contentAddress = (label: string, values: readonly unknown[]): string => `${NAMED_INFORMATION_SHA256}${contentHash(canonicalJson([label, ...values]))}`;
