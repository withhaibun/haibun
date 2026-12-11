/**
 * Derives the filter clusters of every graph view that hosts a `<shu-graph-filter>`.
 *
 * The filter chips show one entry per node type with a count. The derivation has two cases:
 *
 *   - Without a time cursor: the server snapshot's `TCluster` records hold the counts. Each carries `totalCount`,
 *     `sampledCount` and `omittedCount`, so the legend can show `(sampled/total)` where the server truncated. A
 *     namedGraph that appears only in live (post-snapshot) quads gets a cluster with zero counts, so the legend
 *     matches what the diagram renders.
 *
 *   - With a time cursor pinned: the snapshot counts differ from what the view shows. The projection derives the
 *     clusters from `visibleQuads`, which `ShuElement.filterByTime` has filtered. It returns one cluster per
 *     `namedGraph` and counts the unique subjects seen at or before the cursor. A type without visible subjects at
 *     the cursor drops from the legend. `Note (7)` becomes `Note (3)` at one point in the timeline and leaves the
 *     legend before the first Note node arrives.
 *
 * Each host (graph-view and external viewers) holds its own `knownClusters` map and quads, and passes them to
 * `filterEl.setSource(...)`. The filter's render calls this pure function with them.
 */
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { TAccessEntry, TAccessScope } from "@haibun/core/lib/records/domains/access-ring.js";
import { ACCESS_RING_CAPACITY } from "@haibun/core/lib/records/domains/access-ring.js";
import { isSchemaType } from "../../../derivations/ontology-projection.js";
import { isEdgeQuad } from "../../../derivations/graph-model.js";
import type { TTypeGroup } from "@haibun/core/lib/domains/hypermedia.js";

/** Recency preset value that disables recency filtering and shows every record. */
export const RECENCY_ALL = "all";

/** Recency preset prefixes for time-window and last-N filters. */
const WINDOW_PREFIX = "window:";
const LAST_PREFIX = "last:";

/** Recency filter presets offered by `<shu-graph-filter>`: all, time windows, or last N reads/writes. */
export const RECENCY_PRESETS = [
	{ value: RECENCY_ALL, label: "All" },
	{ value: `${WINDOW_PREFIX}300000`, label: "Last 5m" },
	{ value: `${WINDOW_PREFIX}3600000`, label: "Last 1h" },
	{ value: `${WINDOW_PREFIX}86400000`, label: "Last 24h" },
	{ value: `${LAST_PREFIX}20`, label: "Last 20" },
	{ value: `${LAST_PREFIX}50`, label: "Last 50" },
	{ value: `${LAST_PREFIX}100`, label: "Last 100" },
] as const;

export type TRecencyFilter = { preset: string; scope: TAccessScope };

/** Parses a recency preset string into store query bounds, or `null` when `RECENCY_ALL` is active. */
export function parseRecencyPreset(preset: string, nowMs: number): { limit: number; since?: number } | null {
	if (preset === RECENCY_ALL) return null;
	if (preset.startsWith(WINDOW_PREFIX)) {
		const ms = Number(preset.slice(WINDOW_PREFIX.length));
		if (Number.isFinite(ms) && ms > 0) return { limit: ACCESS_RING_CAPACITY, since: Math.max(0, Math.floor(nowMs - ms)) };
	}
	if (preset.startsWith(LAST_PREFIX)) {
		const count = Number(preset.slice(LAST_PREFIX.length));
		if (Number.isInteger(count) && count > 0) return { limit: count };
	}
	return null;
}

/** Canonical key matching an access-ring entry `(label, id)` to a quad `(namedGraph, subject)`. */
export const accessSubjectKey = (label: string, id: string): string => `${label}\0${id}`;

/** Collects the active `(label, id)` keys from recent-access entries. */
export function accessKeysOf(entries: readonly TAccessEntry[]): Set<string> {
	return new Set(entries.map((entry) => accessSubjectKey(entry.label, entry.id)));
}

/** Filters `quads` to records whose `(namedGraph, subject)` appears in `activeKeys` (or returns `quads` when inactive). */
export function filterQuadsByAccess(quads: TQuad[], activeKeys: ReadonlySet<string> | null): TQuad[] {
	if (activeKeys === null) return quads;
	return quads.filter((q) => activeKeys.has(accessSubjectKey(q.namedGraph, q.subject)));
}

export function projectFilterClusters(opts: {
	knownClusters: Map<string, TCluster>;
	allQuads: TQuad[];
	visibleQuads: TQuad[];
	timeCursor: number | null;
	recencyActive?: boolean;
}): TCluster[] {
	if (opts.timeCursor === null && !opts.recencyActive) {
		const seen = new Set<string>();
		const merged: TCluster[] = [];
		for (const c of opts.knownClusters.values()) {
			merged.push(c);
			seen.add(c.type);
		}
		for (const q of opts.allQuads) {
			if (seen.has(q.namedGraph)) continue;
			seen.add(q.namedGraph);
			merged.push({ type: q.namedGraph, totalCount: 0, sampledCount: 0, omittedCount: 0, sampledSubjects: [], displayLabels: {} });
		}
		return merged;
	}
	const subjectsByType = new Map<string, Set<string>>();
	for (const q of opts.visibleQuads) {
		let subs = subjectsByType.get(q.namedGraph);
		if (!subs) {
			subs = new Set();
			subjectsByType.set(q.namedGraph, subs);
		}
		subs.add(q.subject);
	}
	const clusters: TCluster[] = [];
	for (const [type, subs] of subjectsByType) {
		const sampledSubjects = [...subs];
		// Copies the source cluster's labels for the subjects still visible.
		const sourceLabels = opts.knownClusters.get(type)?.displayLabels;
		const displayLabels: Record<string, string> = {};
		for (const s of sampledSubjects) {
			const label = sourceLabels?.[s];
			if (label !== undefined) displayLabels[s] = label;
		}
		clusters.push({ type, totalCount: sampledSubjects.length, sampledCount: sampledSubjects.length, omittedCount: 0, sampledSubjects, displayLabels });
	}
	return clusters;
}

/**
 * Returns the effective hidden-type set. A person's explicit override takes precedence. Without an override,
 * the types of the hidden groups (`grouped`: instrumentation and configuration, from the catalog's declarations) and the schema types
 * (`isSchemaType`) are hidden by default, and every other type is visible.
 * `overrides[type]`: true = shown, false = hidden, absent = the predicate determines it. This function is the one place
 * that combines the default with the overrides. The filter (chip state) and the host views (which graphs render) call it,
 * so a live page and an offline report hide the same types. The rule applies the same way to a type that arrives only
 * through the live stream. It doesn't keep a per-cluster flag, and reads a predicate over the type name instead. The
 * persisted overrides hold only a person's explicit choices and never a fixed default. A change to what counts as
 * instrumentation therefore applies on the next load.
 *
 * A domain type isn't hidden by default because its title is hard to compute. A type names the property or edge that
 * titles it (`topology.displayLabel`), so it draws with a title instead of its id.
 */
export function effectiveHiddenTypes(types: Iterable<string>, overrides: Record<string, boolean>, grouped: ReadonlySet<string>): string[] {
	const hidden = new Set<string>();
	for (const type of types) {
		const choice = overrides[type];
		if (choice === undefined ? grouped.has(type) || isSchemaType(type) : !choice) hidden.add(type);
	}
	// An explicit hide applies before its type appears in `types`, such as a control-product hide of a type without data.
	// An explicit show of an absent type doesn't change the view until the type arrives. The type shows then.
	for (const type of explicitlyHidden(overrides)) hidden.add(type);
	return [...hidden];
}

/** Returns the types that every group of `groups` holds, which a view hides until a reader shows their group. */
export const typesOfGroups = (groups: readonly Pick<TTypeGroup, "types">[]): ReadonlySet<string> => new Set(groups.flatMap(({ types }) => types));

/** A hidden group as the one chip that shows it: the group's key and label, the types of it the graph reads, and whether it shows them all. */
export type TGroupChip = { group: TTypeGroup["group"]; label: string; types: string[]; shown: boolean };

/** Returns the chip of each group that holds a type in `read`, with the types of it that `read` holds. `hidden` is the set of types the
 *  graph hides, and a group shows where it hides none of those types. */
export function groupChips(groups: readonly TTypeGroup[], read: ReadonlySet<string>, hidden: ReadonlySet<string>): TGroupChip[] {
	return groups.flatMap(({ group, label, types }) => {
		const held = types.filter((type) => read.has(type));
		return held.length === 0 ? [] : [{ group, label, types: held, shown: held.every((type) => !hidden.has(type)) }];
	});
}

/** What the filter offers of the types its read clusters hold: the one derivation the type chips, the group chips, the sub-searches and the drawn counts read. */
export type TOfferedTypes = {
	/** The types the graph hides: a reader's choice, else the default of a hidden group or the schema. */
	hidden: ReadonlySet<string>;
	/** The clusters a type chip stands for: the data types that no hidden group holds. */
	chips: TCluster[];
	/** The chip of each hidden group that holds a type the clusters read. */
	groups: TGroupChip[];
	/** The data types whose sub-searches and drawn count the filter offers: those the graph draws, whose type chip or group chip is shown, and so a type
	 *  that a reader's group hides offers none. A type draws where its sample holds a record, or a query states it. */
	drawn: string[];
};

/** Returns what the filter offers of `clusters`: `overrides` is a reader's choices, `groups` the hidden groups of types, and `queried` the types a
 *  query narrows, which stay offered where their query selects no record, so the reader can change it. */
export function offeredTypes(clusters: readonly TCluster[], overrides: Record<string, boolean>, groups: readonly TTypeGroup[], queried: ReadonlySet<string>): TOfferedTypes {
	const types = clusters.map((c) => c.type);
	const grouped = typesOfGroups(groups);
	const hidden = new Set(effectiveHiddenTypes(types, overrides, grouped));
	const data = clusters.filter((c) => !isSchemaType(c.type));
	return {
		hidden,
		chips: data.filter((c) => !grouped.has(c.type)),
		groups: groupChips(groups, new Set(types), hidden),
		drawn: data.filter((c) => !hidden.has(c.type) && (c.sampledCount > 0 || queried.has(c.type))).map((c) => c.type),
	};
}

/** Returns `overrides` with the choice that scopes a graph to the type an index states as its subject: the subject shows and every other
 *  type in `types` hides, except where a reader's own choice in `overrides` states otherwise. A graph without a subject keeps `overrides`. */
export function subjectScopedOverrides(types: Iterable<string>, subject: string | null, overrides: Record<string, boolean>): Record<string, boolean> {
	if (subject === null) return overrides;
	return { ...Object.fromEntries([...types].map((type) => [type, type === subject])), ...overrides };
}

/** Returns the edge predicates in `quads` in predicate order, with the number of edges each draws. The count applies
 *  the graph model's own edge rule (`isEdgeQuad`), so the property chips offer the predicates the graph draws. A chip
 *  doesn't offer a predicate whose unticking wouldn't change the graph. */
export function derivePredicates(quads: Iterable<TQuad>): Array<{ predicate: string; count: number }> {
	const counts = new Map<string, number>();
	for (const q of quads) {
		if (!isEdgeQuad(q)) continue;
		const counted = counts.get(q.predicate);
		counts.set(q.predicate, counted === undefined ? 1 : counted + 1);
	}
	return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([predicate, count]) => ({ predicate, count }));
}

/** Returns the facets a reader turned off. An override of false marks a facet as turned off. This function is the
 *  counterpart of `effectiveHiddenTypes` for facets without a declared default: a predicate shows unless a reader
 *  unticked it. */
export function explicitlyHidden(overrides: Record<string, boolean>): string[] {
	return Object.entries(overrides)
		.filter(([, shown]) => !shown)
		.map(([facet]) => facet);
}
