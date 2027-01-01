/**
 * The titles of records that a view names and doesn't show, such as the party a link opens or the worker a graph heads a lane with. The page reads each once, the records of a type together,
 * and reads it again once a write of it is announced, so every view that names a record titles it alike (`readerTitles`).
 */
import { ceilingFor, statedLevel, withinAccess } from "@haibun/core/lib/domains/access-levels.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { AccessQuery, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { MAX_REACHING_RECORDS, pageBound } from "@haibun/core/lib/quad-types.js";
import { EDGES_FIELD, type TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { recordKey, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { pagePinned, recordTitles } from "../root.js";
import { readsByTitle } from "../derivations/reader-titles.js";
import { onReaderAuthorityChanged, pageReadsSome, titlesForReader } from "./authority-controller.js";
import { catalog, hasCatalog } from "./catalog-controller.js";
import { reportToRun } from "./client-log-controller.js";
import { hasEventStream, subscribeBatchedEvents } from "./event-stream-controller.js";
import { queryRead } from "./read-controller.js";
import { linkedTitleOf, recordOf } from "./record-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

const SOURCE = "record-titles";
const LOG_WARN = "warn";
const TITLES_KEY = "__SHU_RECORD_TITLES__";

declare global {
	interface TShuPageValues {
		[TITLES_KEY]: TitleReads;
	}
}

class TitleReads {
	/** The records the page asked the titles of, by their keys. */
	readonly #asked = new Map<string, TRecordName>();
	/** The records to read next, which the views that render together name. */
	#waiting: TRecordName[] = [];
	readonly #ends: (() => void)[];

	constructor() {
		const again = (): void => this.#read([...this.#asked.values()]);
		const authorityChanged = (): void => {
			// Each view that renders a title renders again, since the reader may know another key now, or may read a type of record they couldn't.
			recordTitles.set({ ...recordTitles.get() });
			again();
		};
		const written = (events: Record<string, unknown>[]): void => {
			const keys = new Set(extractQuadsFromEvents(events).map(({ namedGraph, subject }) => recordKey({ label: namedGraph, id: subject })));
			this.#read([...this.#asked].flatMap(([key, name]) => (keys.has(key) ? [name] : [])));
		};
		this.#ends = [onReaderAuthorityChanged(authorityChanged), ...(hasEventStream() ? [subscribeBatchedEvents({ onBatch: written, onReconnect: again })] : [])];
	}

	/** Reads the title of `name` where the page didn't ask for it, of a type the catalog declares whose records the page may read at one of its levels. */
	ask(name: TRecordName): void {
		const key = recordKey(name);
		const type = this.#asked.has(key) || !hasCatalog() ? undefined : catalog().type(name.label);
		if (type === undefined || !pageReadsSome(type)) return;
		this.#asked.set(key, name);
		this.#read([name]);
	}

	end(): void {
		for (const end of this.#ends) end();
		recordTitles.set({});
	}

	#read(names: readonly TRecordName[]): void {
		if (names.length === 0) return;
		if (this.#waiting.length === 0) queueMicrotask(() => this.#readWaiting());
		this.#waiting.push(...names);
	}

	#readWaiting(): void {
		const waiting = this.#waiting;
		this.#waiting = [];
		for (const [label, named] of Map.groupBy(waiting, (name) => name.label)) {
			const ids = [...new Set(named.map(({ id }) => id))];
			for (let at = 0; at < ids.length; at += MAX_REACHING_RECORDS) void this.#readNamed(label, ids.slice(at, at + MAX_REACHING_RECORDS));
		}
	}

	async #readNamed(label: string, ids: string[]): Promise<void> {
		const through = catalog().type(label)?.titledBy?.through === true;
		const read = await queryRead({ label, named: ids, bound: pageBound(ids.length), accessLevel: AccessQuery.all, skipCount: true, ...(through ? { withEdges: ids.length } : {}) });
		if (!read.ok) return reportToRun(LOG_WARN, SOURCE, `the titles of the ${label} records that the page names could not be read: ${read.refusal.error}`);
		const held = recordTitles.get();
		const titles = new Map(Object.entries(held));
		for (const id of ids) titles.delete(recordKey({ label, id }));
		for (const vertex of read.value.vertices) {
			const record = recordOf(vertex, label);
			const stated = record.statedTitle(linkedTitleOf((vertex[EDGES_FIELD] ?? []) as TIndividualWithEdges["edges"]));
			titles.set(recordKey({ label, id: record.id }), { stated, level: statedLevel(vertex[LinkRelations.ACCESS_LEVEL.rel]) });
		}
		const same = titles.size === Object.keys(held).length && [...titles].every(([key, { stated, level }]) => held[key]?.stated === stated && held[key].level === level);
		if (!same) recordTitles.set(Object.fromEntries(titles));
	}
}

const titleReads = (): TitleReads =>
	pagePinned(
		TITLES_KEY,
		() => new TitleReads(),
		(reads) => reads.end(),
	);

// C-DECISION: the page holds a title with its record's level and states it only within the level a reader chose, so a choice of a level hides a title without a read.
/** Returns the title the page's reader knows the record `name` by, which the page reads where it doesn't hold it: its id until then, and where the reader may not read the record. A view that
 *  renders this renders again once the title is read. */
export function titleOfRecord(name: TRecordName): string {
	titleReads().ask(name);
	const held = recordTitles.get()[recordKey(name)];
	return titlesForReader()(name, held !== undefined && withinAccess(held.level, ceilingFor(appAccessLevel())) ? held.stated : name.id);
}

/** Returns what a link to the record at `address` reads as, where `text` is the words its view gives it: the record's title where those tell a reader nothing (`readsByTitle`). */
export const linkTextOf = (address: TIndividualAddress, text: string): string =>
	readsByTitle(address, text) ? titleOfRecord({ label: address.persistedAs, id: address.id }) : text;

/** The titles of the records a view that isn't an element draws, which it follows until it ends. */
export class FollowedTitles {
	#names: readonly TRecordName[] = [];
	#titles: ReadonlyMap<string, string> = new Map();
	readonly #unfollow: () => void;

	/** `changed` runs once a read changed a title of the records the view draws. */
	constructor(changed: () => void) {
		this.#unfollow = recordTitles.subscribe(() => {
			if (this.#take()) changed();
		});
	}

	/** The title of each record, by its id. */
	get titles(): ReadonlyMap<string, string> {
		return this.#titles;
	}

	/** Names the records the view draws. */
	follow(names: readonly TRecordName[]): void {
		this.#names = names;
		this.#take();
	}

	end(): void {
		this.#unfollow();
	}

	/** Takes the titles as the page holds them, and returns whether one changed. */
	#take(): boolean {
		const before = this.#titles;
		this.#titles = new Map(this.#names.map((name) => [name.id, titleOfRecord(name)]));
		return [...this.#titles].some(([id, title]) => before.get(id) !== title);
	}
}
