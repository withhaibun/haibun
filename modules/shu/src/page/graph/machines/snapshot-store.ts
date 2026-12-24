/**
 * The page's graph snapshots, one per view scope. Scope "" is the shared main graph; a view that needs an independent source
 * (the class browser) declares its own scope, so its reads and chip choices never replace another scope's snapshot. The page root pins one store on the page, so the app and
 * an external view, each a bundle of its own, read the same snapshots.
 */
import type { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TGraphSnapshot, TMergeRule, TNarrowedTypes, TReadSnapshot } from "../domains/snapshot.js";

/** A read of a scope's snapshot that has started, with the query of each type it narrows and the quads that arrived since, which the read may not have
 *  found, until it ends. */
export type TStartedRead = { queries: TNarrowedTypes; received: TQuad[] | undefined };
/** What a scope holds with the query of each type its read narrowed, and its newest read: what it returns, and its record while it runs. */
type TScope = { held: QuadGraphModel | undefined; queries: TNarrowedTypes; newest: { started: TStartedRead; result: Promise<TReadSnapshot> } | undefined };

/** A scope's snapshot before anything is read into it. */
const EMPTY: TGraphSnapshot = { quads: [], clusters: [] };
/** The subjects a scope without a snapshot pins. */
const NONE_PINNED: ReadonlySet<string> = new Set();

export class SnapshotStore {
	readonly #scopes = new Map<string, TScope>();

	/** A scope's snapshot, read without a read; empty before anything is read into it. */
	current(scope: string): TGraphSnapshot {
		const held = this.#scope(scope).held;
		return held === undefined ? EMPTY : held.snapshot;
	}

	/**
	 * Runs `read`, which narrows each type of `queries`, as the scope's newest read, and returns what the scope's newest read returns once it ends: a read that a later one overtook
	 * returns the later one's snapshot, or its failure, whichever reply arrives first. The scope holds its snapshot while the read runs.
	 */
	reading(scope: string, queries: TNarrowedTypes, read: (started: TStartedRead) => Promise<TReadSnapshot>): Promise<TReadSnapshot> {
		const st = this.#scope(scope);
		const started: TStartedRead = { queries, received: [] };
		const newestResult = (own: () => TReadSnapshot): TReadSnapshot | Promise<TReadSnapshot> => {
			started.received = undefined;
			return st.newest === undefined || st.newest.started === started ? own() : st.newest.result;
		};
		const result = read(started).then(
			(snapshot) => newestResult(() => snapshot),
			(err: unknown) =>
				newestResult(() => {
					throw err;
				}),
		);
		st.newest = { started, result };
		return result;
	}

	/** Holds the snapshot the read `started` returned for a scope, with the subjects the scope pins and the quads that arrived during the read. A
	 *  snapshot whose read a later one overtook isn't held. */
	adopt(scope: string, model: QuadGraphModel, started: TStartedRead): void {
		const st = this.#scope(scope);
		if (st.newest?.started !== started) return;
		if (st.held !== undefined) model.pin(st.held.pinnedSubjects);
		if (started.received !== undefined) model.merge(started.received);
		st.held = model;
		st.queries = started.queries;
	}

	/** Pin subjects into a scope so streamed data never evicts them, starting the scope with `fresh` where it lacks a snapshot. */
	pin(scope: string, subjects: Iterable<string>, fresh: () => QuadGraphModel): void {
		this.#heldOrFresh(scope, fresh).pin(subjects);
	}

	/** Merges observed quads into every scope that holds a snapshot, each bounded by its own limit, as `rule` states what each
	 *  takes. Returns the scopes left behind the store, which read again. Streamed data can arrive before a read, so the shared scope starts
	 *  with `fresh` where it lacks a snapshot. */
	merge(quads: readonly TQuad[], rule: TMergeRule, fresh: () => QuadGraphModel): ReadonlySet<string> {
		this.#heldOrFresh("", fresh);
		const behind = new Set<string>();
		for (const [scope, { held, queries, newest }] of this.#scopes) {
			const pinned = held === undefined ? NONE_PINNED : held.pinnedSubjects;
			const take = (into: readonly TQuad[], narrowedBy: TNarrowedTypes): TQuad[] => {
				const merged = rule(into, quads, { queries: narrowedBy, pinned });
				if (merged.behind) behind.add(scope);
				return merged.taken;
			};
			const started = newest?.started;
			if (started?.received !== undefined) started.received.push(...take(started.received, started.queries));
			if (held !== undefined) held.merge(take(held.quads, queries));
		}
		return behind;
	}

	#heldOrFresh(scope: string, fresh: () => QuadGraphModel): QuadGraphModel {
		const st = this.#scope(scope);
		if (st.held === undefined) st.held = fresh();
		return st.held;
	}

	#scope(scope: string): TScope {
		const found = this.#scopes.get(scope);
		if (found !== undefined) return found;
		const created: TScope = { held: undefined, queries: {}, newest: undefined };
		this.#scopes.set(scope, created);
		return created;
	}
}
