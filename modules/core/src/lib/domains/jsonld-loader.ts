/**
 * JSON-LD document loader and processor for haibun core. This module exports a conformant JSON-LD processor (jsonld) and
 * a document loader. The loader resolves @context, DID and key documents from the documents this process registered. It
 * never fetches a document from the network. A document a caller presents names its own vocabulary, keys and
 * controllers. Fetching an address that document names would let the caller supply the documents that verify its own proof.
 * documentLoader rejects an unregistered URL.
 *
 * The module holds two registries. `contexts` holds long-lived vocabulary @context documents. `keyDocuments` holds the
 * DID and key documents of the keys this process holds, which stay bounded by its keyring, and clearKeyDocuments clears
 * them when a feature ends. documentLoader reads keyDocuments first, then contexts. A document that one operation
 * resolves, such as a delegation chain it verifies or a key a party publishes, isn't registered here: the operation
 * holds it in a loader of its own that falls back to documentLoader, so the document is dropped when the operation ends
 * and a concurrent operation doesn't resolve it.
 */
// @ts-expect-error jsonld doesn't publish types, so TJsonLdProcessor states the calls the packages make of it
import processor from "jsonld";
import type { MEDIA_TYPE } from "./media-types.js";

interface LoaderResult {
	contextUrl: null;
	documentUrl: string;
	document: unknown;
}

/** What a processor's call reads by: what resolves the documents a document names, the address its relative IRIs resolve against, and
 *  whether it rejects a term that no context defines, which it drops otherwise. */
type TProcessing = { documentLoader: (url: string) => Promise<unknown>; base?: string; safe?: boolean };
/** A term as the processor's `toRDF` states it. */
export type TProcessedTerm = { termType: string; value: string; datatype?: { value: string }; language?: string };
export type TProcessedQuad = { subject: TProcessedTerm; predicate: TProcessedTerm; object: TProcessedTerm };
/** A term's definition in a context the processor has processed. A term a context sets to null holds null. */
type TTermMapping = { "@id"?: string | null; "@type"?: string; "@context"?: unknown; _prefix?: boolean } | null;
/** A context the processor has processed: each term with its definition, and the vocabulary a bare name expands under. */
export type TActiveContext = { mappings: Map<string, TTermMapping>; "@vocab"?: string | null };

/** The calls the packages make of the jsonld processor. A caller passes `documentLoader` to resolve external references. */
type TJsonLdProcessor = {
	/** Returns each node of the document, by its properties' IRIs. */
	expand(document: unknown, options: TProcessing): Promise<Record<string, unknown>[]>;
	compact(document: unknown, context: unknown, options: TProcessing): Promise<Record<string, unknown>>;
	/** Returns the N-Quads text of the document's quads where `format` names it, or else the quads. */
	toRDF(document: unknown, options: TProcessing & { format: typeof MEDIA_TYPE.nQuads }): Promise<string>;
	toRDF(document: unknown, options: TProcessing): Promise<TProcessedQuad[]>;
	processContext(active: TActiveContext | null, local: unknown, options: TProcessing): Promise<TActiveContext>;
};
export const jsonld: TJsonLdProcessor = processor;

const contexts = new Map<string, unknown>();
const keyDocuments = new Map<string, unknown>();

/** Registers a long-lived @context or other vocabulary document. documentLoader resolves it by URL from memory. */
export function registerContext(url: string, document: unknown): void {
	contexts.set(url, document);
}

/** Registers the DID document or verification key of a key this process holds. documentLoader resolves it by URL from memory. */
export function registerKeyDocument(url: string, document: unknown): void {
	keyDocuments.set(url, document);
}

/** Clears the registered key documents. The long-lived contexts stay registered. */
export function clearKeyDocuments(): void {
	keyDocuments.clear();
}

/** Returns the key document registered for a URL, else the context registered for it, or undefined where neither is registered. */
export function registeredDocument(url: string): LoaderResult | undefined {
	const held = keyDocuments.get(url) ?? contexts.get(url);
	return held === undefined ? undefined : { contextUrl: null, documentUrl: url, document: held };
}

/** The refusal of a URL no document is registered for, which names how to register one. */
export const unregisteredDocumentRefusal = (url: string): string =>
	`a JSON-LD document for ${url} isn't registered. Register it with registerContext or registerKeyDocument before loading it`;

/** What a check reads, such as a context, a key's document or a revocation, that couldn't be read. A check that ends with it established nothing, so its verdict is unknown. */
export class UnreadEvidence extends Error {}

/** Returns the document `registeredDocument` returns for a URL. Rejects an unregistered URL with `UnreadEvidence`. */
export function documentLoader(url: string): Promise<LoaderResult> {
	const held = registeredDocument(url);
	if (held === undefined) return Promise.reject(new UnreadEvidence(unregisteredDocumentRefusal(url)));
	return Promise.resolve(held);
}
