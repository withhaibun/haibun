/**
 * Time→depth (z) math: maps each node's age (now − recorded time) onto [0, zMax] on an adaptive sqrt scale normalized
 * to the data's own min..max age, so the axis fills the full range whatever the span (minutes or years) AND a long gap
 * reads clearly deeper than a short one, sqrt keeps a big elapsed gap visibly bigger than a small one (a plain log
 * flattens the old end; a plain linear packs dense recent clusters). Older = deeper. The consuming paint owns when
 * "now" advances (a coarse global tick); this owns the deterministic mapping.
 */
import type { TQuad } from "@haibun/core/lib/quad-types.js";

export type TimeZScale = { base: number; range: number; zMax: number };

/** The time a record is ordered by: the time it was made, and, for a record without one, after every record that has one. */
export const orderTimeOf = (t: number | undefined): number => (typeof t === "number" && Number.isFinite(t) ? t : Number.POSITIVE_INFINITY);

/** A subject's time and the FIELD it came from: the one record every consumer (depth, hover label) reads, so the
 *  fallback decision can never be re-derived differently elsewhere. */
type TSubjectTime = { ms: number; field: string };

/**
 * Each subject's valid time, from the field its type declares (the hypermedia catalog's validTimeField, where the
 * term is defined). A subject whose declared field is absent from its quads falls back to its generatedAtTime
 * (indexed-time) quad, so an individual always places by its own time and only by indexing time when it doesn't carry
 * another time. The field lookup is memoized per type, so the resolver runs O(types), not O(quads).
 */
export function subjectValidTimes(quads: TQuad[], validTimeFieldFor: (type: string) => string | undefined, indexedTimeField: string): TSubjectTimes {
	const fieldByType = new Map<string, string | undefined>();
	const times = new Map<string, TSubjectTime>();
	const fallback = new Map<string, TSubjectTime>();
	for (const q of quads) {
		if (typeof q.object !== "string") continue;
		// A name the catalog doesn't declare as a type, such as a domain the domain chain draws, doesn't name a valid time,
		// so its subjects place by their indexed time alone.
		if (!fieldByType.has(q.namedGraph)) fieldByType.set(q.namedGraph, validTimeFieldFor(q.namedGraph));
		const field = fieldByType.get(q.namedGraph);
		// A quad can be both a subject's valid time and its written-down time, since a type without a valid field of its own
		// declares generatedAtTime as its valid time.
		if (q.predicate !== field && q.predicate !== indexedTimeField) continue;
		const t = Date.parse(q.object);
		if (Number.isNaN(t)) continue;
		if (q.predicate === field) times.set(q.subject, { ms: t, field: q.predicate });
		if (q.predicate === indexedTimeField) fallback.set(q.subject, { ms: t, field: q.predicate });
	}
	for (const [subject, entry] of fallback) if (!times.has(subject)) times.set(subject, entry);
	return times;
}

/** Each subject's time, by its id. */
export type TSubjectTimes = Map<string, TSubjectTime>;

/** Compute the sqrt-age scale for one reference `now` over all record times: the raw-value scale over each age
 *  (now − time). Pure; same inputs → same scale. The sqrt-normalize itself is written once, in spanZScale/spanZ. */
export function timeZScale(times: Iterable<number>, nowMs: number, zMax: number): TimeZScale {
	return spanZScale(ages(times, nowMs), zMax);
}

/** Map one record time to its z depth under a scale + reference `now`: the raw-value mapping of its age. Pure. */
export function timeZ(recordedMs: number, nowMs: number, scale: TimeZScale): number {
	return spanZ(Math.max(0, nowMs - recordedMs), scale);
}

function* ages(times: Iterable<number>, nowMs: number): Iterable<number> {
	for (const t of times) yield Math.max(0, nowMs - t);
}

/** A sqrt scale over raw values (an age, a node degree), normalized to their own min..max → [0, zMax]; the ONE place
 *  the sqrt-normalize shape is written. The time bases feed it ages; the connections basis feeds it degree counts. */
export function spanZScale(values: Iterable<number>, zMax: number): TimeZScale {
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (const v of values) {
		if (v < min) min = v;
		if (v > max) max = v;
	}
	if (!Number.isFinite(min)) {
		min = 0;
		max = 0;
	}
	const base = Math.sqrt(Math.max(0, min));
	return { base, range: Math.sqrt(Math.max(0, max)) - base, zMax };
}

/** Map one raw value to z under a spanZScale (bigger value = bigger z). Pure. */
export function spanZ(value: number, scale: TimeZScale): number {
	return scale.range > 0 ? Math.max(0, (Math.sqrt(Math.max(0, value)) - scale.base) / scale.range) * scale.zMax : 0;
}
