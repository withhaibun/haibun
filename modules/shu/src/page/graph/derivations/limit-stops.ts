/** The numbers of records per class that the graph filter's limit control offers, on a scale that reaches what a page draws. */
import { GRAPH_RECORDS_MAX } from "@haibun/core/lib/domains/hypermedia.js";
import { DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";

/** The fewest records per class the control offers. */
const LEAST = 10;
/** The round numbers from `LEAST` to `GRAPH_RECORDS_MAX`: 1, 2 and 5 of each power of ten, so one step changes a sample of any size by about the same ratio. */
const ROUND = [10, 100, 1_000, 10_000].flatMap((power) => [power, 2 * power, 5 * power]).filter((n) => n >= LEAST && n <= GRAPH_RECORDS_MAX);

/** Returns the limits the control offers over classes of `counts` records, in order: each class's own count, which draws the class whole, the round numbers
 *  below the largest count, the default, and the limit in effect. */
export function limitStops(counts: readonly number[], limit: number): number[] {
	const whole = counts.map((count) => Math.min(count, GRAPH_RECORDS_MAX)).filter((count) => count > LEAST);
	const largest = Math.max(DEFAULT_PER_TYPE_LIMIT, ...whole);
	return [...new Set([...ROUND.filter((n) => n < largest), DEFAULT_PER_TYPE_LIMIT, ...whole, limit])].sort((a, b) => a - b);
}

/** Returns the stop that shows more of a sample than `limit` does: the first at twice `limit` or more, or the last. */
export const raisedLimit = (stops: readonly number[], limit: number): number => stops.find((stop) => stop >= 2 * limit) ?? stops.at(-1) ?? limit;
