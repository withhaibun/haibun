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
// @ts-expect-error, jsonld ships partial type declarations
import jsonld from "jsonld";

interface LoaderResult {
	contextUrl: null;
	documentUrl: string;
	document: unknown;
}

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

/** Returns the document `registeredDocument` returns for a URL. Rejects an unregistered URL. */
export function documentLoader(url: string): Promise<LoaderResult> {
	const held = registeredDocument(url);
	if (held === undefined) return Promise.reject(new Error(unregisteredDocumentRefusal(url)));
	return Promise.resolve(held);
}

/** The jsonld processor (expand, compact, toRDF, processContext). A caller passes documentLoader in its options to resolve external references. */
export { jsonld };
