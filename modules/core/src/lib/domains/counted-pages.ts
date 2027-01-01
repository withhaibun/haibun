/**
 * The members a view holds, the count a read states, and the paged reads a store bounds: a page's rows, the ceiling of a count, and
 * a read of several pages from an offset or after an id.
 */
import * as z from "zod";
import { itemAt } from "./item-at.js";

/**
 * The members a view holds, as the block a page carries states them.
 *
 * A view describes what a reader is looking at while they look at it. A store doesn't persist it, so it doesn't carry a vocabulary
 * type: a type states what a persisted resource is. It keeps its `@id`, since a reader of the block reads statements
 * about that subject, and every projection this system makes stays JSON-LD compatible. `items` holds the members, in the
 * order the view states for reading, and `totalItems` states how many the view holds.
 *
 * A collection built through `viewCollection` states its `name` and its count. A page's summary of a view states its
 * members under `items` and may state a name or a count. A page that carries none of them states the page terms.
 */
export const ViewCollectionSchema = z.looseObject({
	"@id": z.string().min(1),
	name: z.string().min(1).optional(),
	items: z.array(z.unknown()),
	totalItems: z.number().int().nonnegative().optional(),
});
export type TViewCollection = z.infer<typeof ViewCollectionSchema>;

/** The terms a page's summary of a view states beside its members. `typesHeld` states how many records of each type there are and how many the view draws, which a reader has where the members
 *  aren't carried, and `next` holds the call that reads them. */
export const PAGE_TERMS = { typesHeld: "typesHeld", next: "next" } as const;
/** How many records of a type a view draws, and how many there are, where the view counts them by type. */
export type TTypeHeld = { readonly type: string; readonly held?: number; readonly drawn: number };

/**
 * The fields that hold a read's count: how many records it found, and whether it stopped at a ceiling rather than
 * reaching the end.
 *
 * Counting every record of a type is work that grows with the records, so a read counts to a ceiling and stops. A total
 * that stopped there is a floor, and a total that reached the end is exact. Stating both apart lets a reader say "more
 * than this" and ask again another way, where a bare number reads as a count without a source.
 */
export const CountedFields = { total: z.number().int().nonnegative(), saturated: z.boolean() };
export const CountedSchema = z.object(CountedFields);
export type TCounted = z.infer<typeof CountedSchema>;

/** A count that reached the end of what it counted, so the total is exact. */
export const counted = (total: number): TCounted => ({ total, saturated: false });

/** A count read against the ceiling it was allowed. Reaching the ceiling states a floor rather than a total. */
export const countedTo = (total: number, ceiling: number): TCounted => ({ total, saturated: total >= ceiling });

/** A count as a reader is told it: "or more" where the count stopped at its ceiling, since a stopped count is a floor. */
export const statedTotal = ({ total, saturated }: TCounted): string => (saturated ? `${total} or more` : String(total));

/** The unit a count of records states, by how many it counts. */
export const RECORD_UNIT = { one: "record", many: "records" } as const;

/** A count of records as a reader is told it, in words with its unit: "1 record", "40 records", "200 or more records", and, where
 *  `shown` names fewer records than the count, how many of them a view shows: "3 of 40 records" (A9). */
export const statedRecords = (counted: TCounted, shown?: number): string => {
	const unit = counted.total === 1 && !counted.saturated ? RECORD_UNIT.one : RECORD_UNIT.many;
	const total = `${statedTotal(counted)} ${unit}`;
	return shown === undefined || (shown >= counted.total && !counted.saturated) ? total : `${shown} of ${total}`;
};

/** The most rows a store returns for one page read. A store reads each page in one statement. The largest page a client
 *  reads is a run's window of 10,000 records of one type. A client reads a longer span as several pages. */
export const MAX_PAGE_ROWS = 10_000;

/** The refusal of a read of `method` whose limit isn't a whole number of rows from 1 to `MAX_PAGE_ROWS`. */
export const pageLimitRefusal = (method: string, limit: number): string =>
	`${method} can't use a limit of ${limit} rows: a page has from 1 to ${MAX_PAGE_ROWS} rows. Read more rows as several pages.`;

/** Returns `limit` where it is a whole number from 1 to `MAX_PAGE_ROWS`. Throws an error that names `method` otherwise, so
 *  a store doesn't return a shorter page than its caller requested. */
export function pageLimit(method: string, limit: number): number {
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_ROWS) throw new Error(pageLimitRefusal(method, limit));
	return limit;
}

/** The refusal of a read of `method` whose offset isn't a whole number of rows from 0 to `GRAPH_RECORDS_MAX`. */
export const pageOffsetRefusal = (method: string, offset: number): string =>
	`${method} can't read after ${offset} rows: a part of a sample follows from 0 to ${GRAPH_RECORDS_MAX} rows. State how many rows the parts before it hold.`;

/** Returns `offset`, 0 where a read doesn't state it, where it is a whole number from 0 to `GRAPH_RECORDS_MAX`. Throws an error that names `method` otherwise. */
export function pageOffset(method: string, offset = 0): number {
	if (!Number.isInteger(offset) || offset < 0 || offset > GRAPH_RECORDS_MAX) throw new Error(pageOffsetRefusal(method, offset));
	return offset;
}

/** The most records a count reaches. A count that reaches it states a floor and `saturated`. Every store counts to this
 *  ceiling, so a page states one count whichever store returns it. */
export const COUNT_CEILING = 1_000;

// C-DECISION: a sample counts past `COUNT_CEILING`, since its reader sets how many records of a type a graph draws by the type's count. No other read's count changes.
/** The most records a graph draws, and the most records of a type its clustered sample counts. */
export const GRAPH_RECORDS_MAX = 50_000;

/** A page of records with the count of the read that returned it. */
export type TCountedPage<T> = { vertices: readonly T[] } & TCounted;

/** Where a paged read starts: at an offset, or after an id of one type in the order of its ids, ascending. A keyset start reads
 *  each later page after the id `cursorOf` returns for the last record of the page before. The empty id starts at the first record. */
export type TPageStart<T> = { offset: number } | { after: string; cursorOf: (row: T) => string };

/** The refusal of a `readInPages` read whose count is not a whole number of 0 or more. */
export const readInPagesCountRefusal = (count: number): string => `readInPages needs the number of records to read as a whole number of 0 or more, and it was given ${count}`;

/** Reads `count` records from `start` in pages of at most `size` records, in order: `readPage` reads `limit` records from where
 *  each page starts. Stops at the first page shorter than its limit, which is the end of the data. Throws where `count` isn't a
 *  whole number of records, so no read pages without a bound. Returns the records with the last page's count. A keyset read states the same order on every page, so a record written or removed between two pages
 *  doesn't move another past the read. */
export async function readInPages<T, S extends { offset: number } | { after: string }>(
	readPage: (at: S, limit: number) => Promise<TCountedPage<T>>,
	start: S & TPageStart<T>,
	count: number,
	size: number,
): Promise<{ vertices: T[] } & TCounted> {
	pageLimit("readInPages", size);
	if (!Number.isSafeInteger(count) || count < 0) throw new Error(readInPagesCountRefusal(count));
	const vertices: T[] = [];
	let last = counted(0);
	let at = start;
	while (vertices.length < count) {
		const limit = Math.min(size, count - vertices.length);
		const page = await readPage(at, limit);
		vertices.push(...page.vertices);
		last = { total: page.total, saturated: page.saturated };
		if (page.vertices.length < limit) break;
		at = "cursorOf" in at ? { ...at, after: at.cursorOf(itemAt(page.vertices, page.vertices.length - 1)) } : { ...at, offset: at.offset + limit };
	}
	return { vertices, ...last };
}

/** A view's members, validated as the block is built, so every view states them the one way. `totalItems` counts the
 *  members given, unless the view states that it holds more. */
export function viewCollection(states: { id: string; name: string; items: ReadonlyArray<unknown>; totalItems?: number; stated?: Record<string, unknown> }): TViewCollection {
	const { id, name, items, totalItems, stated } = states;
	return ViewCollectionSchema.parse({ ...stated, "@id": id, name, items: [...items], totalItems: totalItems ?? items.length });
}
