/** Counts a store's records in each group of a field, and in each division of a span of time where the read states one, over a store
 *  that holds its records in memory. */
import { bucketsOf, type TDensityQuery, type TDensityResult, type TDensitySpan, type TSearchCondition } from "../../steps/domains/quad-types.js";
import { bucketOf } from "../../steps/derivations/quad-sample.js";
import { itemAt } from "../../domains/item-at.js";
import { readUpTo, type TRecordReader } from "./record-reads.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import { positionFromFields } from "../derivations/spatial-cell.js";

/** The group a record counts under: how it turned out, truncated to `prefixLength` where stated, or the empty group where it
 *  doesn't state it, so a bucket's counts always add up to what it holds. */
const groupOf = (value: unknown, prefixLength: number | undefined): string => {
	if (value === undefined || value === null) return "";
	const text = String(value);
	return prefixLength === undefined || text.length === 0 ? text : text.slice(0, prefixLength);
};

/** The condition that keeps the records whose time is within the span. */
const spanOf = ({ timeField, from, to }: TDensitySpan): TSearchCondition => ({ predicate: timeField, operator: "between", value: from, value2: to });

/**
 * Counts the records the read's level shows in each group, and in each division of the read's span where it states one, over a store that holds its
 * records. An in-memory store and the store a page holds both count through this function, since counting is reading what each
 * already holds. A store with a query engine counts in the engine.
 */
export async function densityOverQuadStore(store: TRecordReader, query: TDensityQuery, rels: Readonly<Record<string, string>> | undefined): Promise<TDensityResult> {
	const { span } = query;
	const bucketOfRecord = span === undefined ? () => 0 : spanBuckets(span);
	const buckets: Record<string, number>[] = Array.from({ length: bucketsOf(query) }, () => ({}));
	const filters = [...(query.filters === undefined ? [] : query.filters), ...(span === undefined ? [] : [spanOf(span)])];
	for (const individual of await readUpTo(store, { accessLevel: query.accessLevel, label: query.label, filters, window: query.window }, MAX_PAGE_ROWS)) {
		const bucket = bucketOfRecord(individual);
		if (bucket < 0) continue;
		const raw = query.groupBy === SPATIAL_CELL_FIELD ? positionFromFields(individual, rels)?.cellKey : individual[query.groupBy];
		const group = groupOf(raw, query.prefixLength);
		const counts = itemAt(buckets, bucket);
		const counted = counts[group];
		counts[group] = counted === undefined ? 1 : counted + 1;
	}
	return { buckets };
}

/** Returns the division of `span` a record's instant falls in, or -1 where the record doesn't state an instant. Throws where the span
 *  doesn't name two instants in order. */
function spanBuckets(span: TDensitySpan): (individual: Readonly<Record<string, unknown>>) => number {
	const from = Date.parse(span.from);
	const to = Date.parse(span.to);
	if (Number.isNaN(from) || Number.isNaN(to))
		throw new Error(`a density read covers a span between two times, and ${span.from} or ${span.to} isn't a valid time. Give two valid times.`);
	if (to < from) throw new Error(`a density read's span must run forward in time, and this one runs from ${span.from} to ${span.to}. Put the earlier time first.`);
	return (individual) => {
		const stamp = individual[span.timeField];
		const at = typeof stamp === "string" || typeof stamp === "number" ? Date.parse(String(stamp)) : Number.NaN;
		return Number.isNaN(at) ? -1 : bucketOf(at, from, to, span.buckets);
	};
}
