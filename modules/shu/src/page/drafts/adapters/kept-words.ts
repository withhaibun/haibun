/**
 * The words a page keeps on the device until the instance holds them (collab-crdt.md), in a database of their own. A
 * session keeps its own under a name it holds as a Web Lock, which the browser releases where the page is closed or fails, so a later
 * session of the same text finds the words of the sessions that have ended and none of one that is open.
 */
import { type AccessLevel, moreRestricted } from "@haibun/core/lib/domains/access-levels.js";
import type { TDeviceDatabase, TDeviceReport } from "../../client-cache/ports.js";
import { done, type TDatabaseLayout } from "../../client-cache/adapters/device-store.js";
import type { TDraftedText } from "../domains/draft-session.js";
import type { TKeptWords, TKeptWordsPort } from "../ports.js";
import { newName } from "./random-name.js";

// C-DECISION: the words are kept apart from the databases of the actualities a page read. An actuality's id names one process of the instance, and its database
// is a cache a person may delete, while the words belong to the site and exist nowhere else, so a restart of the instance leaves them to be found.
/** The name of the database that keeps the words, and its one store. */
export const KEPT_DATABASE = "shu-unsent-words";
const SESSIONS = "sessions";
export const KEPT_LAYOUT: TDatabaseLayout = { version: 1, create: (store) => void store(SESSIONS), opened: () => Promise.resolve() };

/** The words one session keeps: the Body whose text they change, the level of its draft, and its own words with those it took from ended sessions. */
type TKeptRow = { readonly body: string; readonly accessLevel: AccessLevel; readonly words: readonly TKeptWords[] };

/** What the store of kept words uses of the browser: the database of kept words, the page's locks, and the report of a write that failed. */
export type TKeptWordsUses = { readonly database: TDeviceDatabase; readonly locks: Pick<LockManager, "request" | "query">; readonly report: TDeviceReport };

/** The report of words the device didn't keep. */
export const NOT_KEPT = "the words typed since the last update weren't kept on this device, so they are lost if this page closes before the instance holds them";

export class KeptWords implements TKeptWordsPort {
	readonly #session = `text-draft/${newName()}`;
	#release: () => void = () => undefined;
	readonly #open: Promise<void>;

	constructor(
		private readonly uses: TKeptWordsUses,
		private readonly text: Pick<TDraftedText, "body" | "accessLevel">,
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

	// C-DECISION: a session takes the words kept at its draft's level or at a wider one. A text that is restricted takes its drafts with it, so the words typed on one join it at the
	// narrower level, and words typed at a narrower level aren't sent where more readers read them.
	async takeLeft(): Promise<readonly TKeptWords[]> {
		await this.#open;
		const { body, accessLevel } = this.text;
		// Two sessions that open at the same time don't take the same words.
		return await this.uses.locks.request(`take ${body}`, async () => {
			const { held = [] } = await this.uses.locks.query();
			const open = new Set(held.map(({ name }) => name));
			const left = (await this.#rows()).filter(([session, kept]) => kept.body === body && moreRestricted(kept.accessLevel, accessLevel) === accessLevel && !open.has(session));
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
		const { body, accessLevel } = this.text;
		return { body, accessLevel, words };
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
