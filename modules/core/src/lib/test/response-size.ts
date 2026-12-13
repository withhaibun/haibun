/**
 * What one response surface sends: the bytes of its serialized payload, and each shared document the payload states.
 * `docs/hypermedia-design.md`, "What a response carries": a response carries its own resource and refers to each document it
 * shares with other responses by that document's address, so a client reads the document once and revalidates it, and each
 * surface states a bound on its size in its test. A test reads the numbers below against the bound it declares, so a payload
 * that grows, or embeds another copy of a document its reader can read at that address for itself, fails.
 */
import { STANDARD_NAMESPACES } from "../domains/context-terms.js";
import { HAIBUN_NS } from "../domains/resource-identity.js";

/** The two credential `@context` documents `@digitalbazaar/credentials-context` bundles: a type declares them as its
 *  `standardContexts`, so the served context carries each one's terms inside the type's own term scope. */
export const CREDENTIAL_CONTEXT_DOCUMENTS = ["https://www.w3.org/2018/credentials/v1", "https://www.w3.org/ns/credentials/v2"] as const;

/** Each document a response may share with other responses: every standard vocabulary the served `@context` binds, haibun's own
 *  vocabulary, and the credential contexts a type declares. A payload that states one of these addresses holds a copy of what
 *  its reader can read at that address for itself. A deployment that declares its records under another namespace passes that namespace
 *  among the `documents` of `measureResponse`. */
export const SHARED_DOCUMENTS: readonly string[] = [...new Set([...Object.values(STANDARD_NAMESPACES), HAIBUN_NS, ...CREDENTIAL_CONTEXT_DOCUMENTS])];

/** How a surface's test counts a shared document: `addresses` counts each address stated as a value or a key of its own, which is
 *  what a JSON-LD payload states once per embedded copy of a document; `text` counts every occurrence in the payload's text,
 *  which reaches a document carried inside a value the payload holds whole, such as a report's bundle. */
export type TCountShared = "addresses" | "text";

/** What to measure, and how. */
export type TMeasureAsk = { documents?: readonly string[]; count?: TCountShared };

/** A surface's declared bound: the bytes it may send, and how many times one shared document may appear in it. */
export type TResponseBound = { bytes: number; repeats: number };

/** A shared document a payload states, and how many times it states it. */
export type TStatedDocument = { address: string; count: number };

/** What one payload sends. */
export type TResponseSize = {
	/** The bytes of the payload's JSON. */
	bytes: number;
	/** How the counts were taken. */
	count: TCountShared;
	/** Each shared document the payload states, with how many times it states it. */
	documents: ReadonlyMap<string, number>;
	/** The document the payload states most often; `count` is 0 where it states none. */
	mostRepeated: TStatedDocument;
	/** The same numbers as one line, for the message of an assertion. */
	stated: string;
};

/** What a surface's two bound assertions read: the bytes it sent, how many times it stated one shared document, and the message
 *  that states both numbers beside the bound they are compared with. */
export type TStatedResponse = { bytes: number; repeats: number; message: string };

/** Every string a payload states: each value, and each key, since the served context binds a vocabulary under a term key and
 *  states an address under its `@context` and `@id` keys. */
function statedStrings(value: unknown, out: string[]): string[] {
	if (typeof value === "string") out.push(value);
	else if (Array.isArray(value)) for (const entry of value) statedStrings(entry, out);
	else if (value !== null && typeof value === "object")
		for (const [key, child] of Object.entries(value)) {
			out.push(key);
			statedStrings(child, out);
		}
	return out;
}

/** Returns how many times `text` holds `address`. */
const inText = (text: string, address: string): number => text.split(address).length - 1;

/**
 * Returns the bytes of `payload` as JSON, and how many times it states the address of each shared document. A payload that holds a
 *  shared document once states each of its addresses once; a payload that embeds the document beside every record states it once
 *  per record. Pass a string `payload` to measure text a surface sends as it stands, such as a report's decompressed payload.
 */
export function measureResponse(payload: unknown, ask: TMeasureAsk = {}): TResponseSize {
	const { documents = SHARED_DOCUMENTS, count = "addresses" } = ask;
	const json = typeof payload === "string" ? payload : JSON.stringify(payload);
	const stated = count === "text" || typeof payload === "string" ? null : statedStrings(payload, []);
	const held = new Map<string, number>();
	for (const address of documents) {
		const times = stated === null ? inText(json, address) : stated.reduce((seen, leaf) => (leaf === address ? seen + 1 : seen), 0);
		if (times > 0) held.set(address, times);
	}
	const mostRepeated = [...held.entries()].reduce<TStatedDocument>((worst, [address, times]) => (times > worst.count ? { address, count: times } : worst), {
		address: "",
		count: 0,
	});
	const bytes = Buffer.byteLength(json, "utf8");
	const listed = [...held]
		.sort(([, a], [, b]) => b - a)
		.map(([address, times]) => `${address} x${times}`)
		.join(", ");
	return { bytes, count, documents: held, mostRepeated, stated: `${bytes} bytes, ${held.size} shared documents (${count}): ${listed || "none"}` };
}

/** Returns the numbers a surface's test reads against its `bound`, with a message that states them, the document the payload
 *  repeats most, and what the bound allows, so a failure shows what the surface sent, not only which number moved. */
export function statedAgainst(surface: string, size: TResponseSize, bound: TResponseBound): TStatedResponse {
	const repeated = size.mostRepeated.count === 0 ? "states no shared document" : `repeats ${size.mostRepeated.address} ${size.mostRepeated.count} times`;
	return {
		bytes: size.bytes,
		repeats: size.mostRepeated.count,
		message: `${surface} sends ${size.stated}, and ${repeated}; its bound is ${bound.bytes} bytes and ${bound.repeats} states of one shared document`,
	};
}
