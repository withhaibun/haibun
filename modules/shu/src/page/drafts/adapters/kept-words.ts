/**
 * The words a page keeps on the device until the instance holds them (collab-crdt.md), in a database of their own. A
 * session keeps its own under a name it holds as a Web Lock, which the browser releases where the page is closed or fails, so a later
 * session of the same text finds the words of the sessions that have ended and none of one that is open.
 */
import { base64url } from "@haibun/core/lib/domains/base64.js";
import type { TDeviceDatabase, TDeviceReport } from "../../client-cache/ports.js";
import { done, type TDatabaseLayout } from "../../client-cache/adapters/device-store.js";
import type { TKeptWords, TKeptWordsPort } from "../ports.js";

// C-DECISION: the words are kept apart from the databases of the actualities a page read. An actuality's id names one process of the instance, and its database
// is a cache a person may delete, while the words belong to the site and exist nowhere else, so a restart of the instance leaves them to be found.
/** The name of the database that keeps the words, and its one store. */
export const KEPT_DATABASE = "shu-unsent-words";
const SESSIONS = "sessions";
export const KEPT_LAYOUT: TDatabaseLayout = { version: 1, create: (store) => void store(SESSIONS), opened: () => Promise.resolve() };

/** The words one session keeps: the text they change, and its own words with those it took from ended sessions. */
type TKeptRow = { readonly text: string; readonly words: readonly TKeptWords[] };

/** What the store of kept words uses of the browser: the database of kept words, the page's locks, and the report of a write that failed. */
export type TKeptWordsUses = { readonly database: TDeviceDatabase; readonly locks: Pick<LockManager, "request" | "query">; readonly report: TDeviceReport };

/** The report of words the device didn't keep. */
export const NOT_KEPT = "the words typed since the last update weren't kept on this device, so they are lost if this page closes before the instance holds them";

export class KeptWords implements TKeptWordsPort {
	readonly #session = `text-draft/${base64url(crypto.getRandomValues(new Uint8Array(16)))}`;
	#release: () => void = () => undefined;
	readonly #open: Promise<void>;

	/** `text` names the text and the level of its draft. */
	constructor(
		private readonly uses: TKeptWordsUses,
		private readonly text: string,
	) {
		this.#open = new Promise((opened) => {
			void uses.locks.request(this.#session, () => {
				opened();
				return new Promise<void>((resolve) => {
					this.#release = resolve;
				});
			});
		});
	}

	async keep(words: TKeptWords | undefined): Promise<void> {
		try {
			await this.#write((rows) => (words === undefined ? rows.delete(this.#session) : rows.put(this.#row([words]), this.#session)));
		} catch (err) {
			this.uses.report.failure(NOT_KEPT, err);
		}
	}

	async takeLeft(): Promise<readonly TKeptWords[]> {
		await this.#open;
		// Two sessions that open at the same time don't take the same words.
		return await this.uses.locks.request(`take ${this.text}`, async () => {
			const { held = [] } = await this.uses.locks.query();
			const open = new Set(held.map(({ name }) => name));
			const left = (await this.#rows()).filter(([session, { text }]) => text === this.text && !open.has(session));
			const words = left.flatMap(([, row]) => row.words);
			if (left.length > 0)
				await this.#write((rows) => {
					rows.put(this.#row(words), this.#session);
					for (const [session] of left) rows.delete(session);
				});
			return words;
		});
	}

	end(): void {
		this.#release();
	}

	#row(words: readonly TKeptWords[]): TKeptRow {
		return { text: this.text, words };
	}

	async #rows(): Promise<[string, TKeptRow][]> {
		const read = await this.uses.database.within("readonly", [SESSIONS], (tx) => {
			const rows = tx.objectStore(SESSIONS);
			return Promise.all([done(rows.getAllKeys()), done<TKeptRow[]>(rows.getAll())]);
		});
		if (read === undefined) return [];
		const [sessions, rows] = read;
		return rows.map((row, at) => [String(sessions[at]), row]);
	}

	#write(change: (rows: IDBObjectStore) => unknown): Promise<unknown> {
		return this.uses.database.within("readwrite", [SESSIONS], (tx) => void change(tx.objectStore(SESSIONS)));
	}
}
