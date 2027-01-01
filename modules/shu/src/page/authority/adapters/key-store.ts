/**
 * The page's key store: an ECDSA P-256 key pair the browser keeps in IndexedDB, whose private half isn't readable, so the
 * key outlasts a reload and a delegation to it holds. The store keeps what the page keeps beside its key.
 */
import { PageRefused, type TPageRefusal } from "../../domains/refusal.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import * as z from "zod";
import type { TKeyPair, TKeyStore } from "../ports.js";
import { PAGE_KEY_DB } from "../../../domains/elements.js";
import { ownOrigin } from "../../adapters/browser-address.js";

const KEY_STORE = "keys";
const PAGE_KEY = "page";
/** Returns the schema of the key pair as IndexedDB gives it back: the browser's own keys, structured-cloned. A page outside a secure context has no `CryptoKey`, so the schema is made
 *  where a pair is read, and the module loads there and states why the page can't sign. */
const keyPairSchema = () => z.object({ publicKey: z.instanceof(CryptoKey), privateKey: z.instanceof(CryptoKey) }) satisfies z.ZodType<CryptoKeyPair>;

/** The refusal of a page that can't make its signing key outside a secure context, which names the origin it runs at. */
export const insecureContextRefusal = (origin: string | undefined): TPageRefusal => ({
	error: `this page can't make a signing key because it isn't in a secure context: it runs at ${origin === undefined ? "a context without a location" : origin}, and the browser provides its key store only over https or on localhost`,
	remedy: instructed("open the page over https, or on localhost on the computer that runs the instance"),
});

/** Returns the key store of the page, or of the browser extension's worker. Each call reads the context's `crypto.subtle`
 *  and `indexedDB`, which a browser holds in a secure context, and throws where the context doesn't hold either, and names
 *  the remedy. */
export function browserKeyStore(): TKeyStore {
	const held = (): { subtle: SubtleCrypto; indexedDB: IDBFactory } => {
		// The declarations don't state that a page outside a secure context lacks `crypto.subtle`, or that a context may lack IndexedDB.
		const subtle = "subtle" in globalThis.crypto ? globalThis.crypto.subtle : undefined;
		const indexedDB = "indexedDB" in globalThis ? globalThis.indexedDB : undefined;
		if (subtle === undefined) throw new PageRefused(insecureContextRefusal(ownOrigin()));
		if (indexedDB === undefined)
			throw new PageRefused({
				error: "this page can't store its signing key because the browser doesn't provide IndexedDB here",
				remedy: instructed("allow this site to store data in the browser's settings, and open the page outside a private window"),
			});
		return { subtle, indexedDB };
	};
	const request = <T>(asked: IDBRequest<T>): Promise<T> =>
		new Promise((resolve, reject) => {
			asked.onsuccess = () => resolve(asked.result);
			asked.onerror = () => reject(asked.error);
		});
	// The connection closes once used, since what it read is usable without it, and a connection the page holds open slows
	// each other store it reads.
	const withDb = async <T>(use: (db: IDBDatabase) => Promise<T>): Promise<T> => {
		const opening = held().indexedDB.open(PAGE_KEY_DB, 1);
		opening.onupgradeneeded = () => opening.result.createObjectStore(KEY_STORE);
		const db = await request(opening);
		try {
			return await use(db);
		} finally {
			db.close();
		}
	};
	const read = (name: string): Promise<unknown> => withDb((db) => request(db.transaction(KEY_STORE).objectStore(KEY_STORE).get(name)));
	const keep = async (name: string, value: unknown): Promise<void> => {
		await withDb((db) => request(db.transaction(KEY_STORE, "readwrite").objectStore(KEY_STORE).put(value, name)));
	};
	const keptPair = async (): Promise<CryptoKeyPair> => {
		const kept = await read(PAGE_KEY);
		if (kept !== undefined) return keyPairSchema().parse(kept);
		const made = await held().subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
		await keep(PAGE_KEY, made);
		return made;
	};
	return {
		keyPair: async (): Promise<TKeyPair> => {
			const pair = await keptPair();
			const { subtle } = held();
			return {
				publicJwk: await subtle.exportKey("jwk", pair.publicKey),
				sign: async (data) => new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, data)),
			};
		},
		read,
		keep,
	};
}
