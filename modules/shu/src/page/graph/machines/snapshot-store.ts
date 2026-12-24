/**
 * The page's graph snapshots, one per view scope. Scope "" is the shared main graph; a view that needs an independent source
 * (the class browser) declares its own scope, so its reads and chip choices never replace another scope's snapshot. The page root pins one store on the page, so the app and
 * an external view, each a bundle of its own, read the same snapshots.
 */
import type { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { subjectKey, type TQuad } from "@haibun/core/lib/quad-types.js";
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
	 * returns the later one's snapshot, or its failure, whichever reply arrives first. The scope holds its snapshot while the read runs. C-DECISION: the reader's
	 * newest act decides what is drawn, so a query stated for a type ends the pins of the type's records revealed before it, and a record revealed since stays.
	 */
	reading(scope: string, queries: TNarrowedTypes, read: (started: TStartedRead) => Promise<TReadSnapshot>): Promise<TReadSnapshot> {
		const st = this.#scope(scope);
		const started: TStartedRead = { queries, received: [] };
		const before = st.newest === undefined ? st.queries : st.newest.started.queries;
		const stated = Object.keys(queries).filter((type) => queries[type] !== before[type]);
		st.held?.unpin([...st.held.pinnedSubjects].filter((key) => stated.some((type) => key.startsWith(subjectKey({ namedGraph: type, subject: "" })))));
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

	// C-DECISION: a revealed record the read's sample leaves out is kept as the scope holds it, and isn't read again with each read of the scope. What
	// changed of it while the stream was down is drawn once a reader selects it again.
	/** Holds the snapshot the read `started` returned for a scope, with the records the scope pins, where `named` states that the read's level returns
	 *  a record it names, and the quads that arrived during the read. A snapshot whose read a later one overtook isn't held. */
	adopt(scope: string, model: QuadGraphModel, started: TStartedRead, named: (quad: TQuad) => boolean): void {
		const st = this.#scope(scope);
		if (st.newest?.started !== started) return;
		if (st.held !== undefined) {
			const { pinnedSubjects, quads } = st.held;
			const sampled = new Set(model.quads.map(subjectKey));
			model.pin(pinnedSubjects);
			model.merge(quads.filter((quad) => pinnedSubjects.has(subjectKey(quad)) && !sampled.has(subjectKey(quad)) && named(quad)));
		}
		if (started.received !== undefined) model.merge(started.received);
		st.held = model;
		st.queries = started.queries;
	}

	/** Pins the records `keys` name (`subjectKey`) into a scope, so neither streamed data nor a read again leaves them out, starting the scope with
	 *  `fresh` where it lacks a snapshot. */
	pin(scope: string, keys: Iterable<string>, fresh: () => QuadGraphModel): void {
		this.#heldOrFresh(scope, fresh).pin(keys);
	}

	/** Ends every pin of a scope, since what the scope draws was stated anew. Returns whether it held one, so its next read leaves a record out. */
	release(scope: string): boolean {
		const held = this.#scope(scope).held;
		if (held === undefined || held.pinnedSubjects.size === 0) return false;
		held.unpin([...held.pinnedSubjects]);
		return true;
	}

	/** Merges observed quads into every scope that holds a snapshot, each bounded by its own limit, as `rule` states what each takes, and ends the pin of
	 *  a record that moved to a level the scope's read doesn't return. Returns the scopes left behind the store, which read again. Streamed data can
	 *  arrive before a read, so the shared scope starts with `fresh` where it lacks a snapshot. */
	merge(quads: readonly TQuad[], rule: TMergeRule, fresh: () => QuadGraphModel): ReadonlySet<string> {
		this.#heldOrFresh("", fresh);
		const behind = new Set<string>();
		for (const [scope, { held, queries, newest }] of this.#scopes) {
			const pinned = held === undefined ? NONE_PINNED : held.pinnedSubjects;
			const take = (into: readonly TQuad[], narrowedBy: TNarrowedTypes): ReturnType<TMergeRule> => {
				const merged = rule(into, quads, { queries: narrowedBy, pinned });
				if (merged.behind) behind.add(scope);
				return merged;
			};
			const started = newest?.started;
			if (started?.received !== undefined) started.received.push(...take(started.received, started.queries).taken);
			if (held === undefined) continue;
			const { taken, moved } = take(held.quads, queries);
			held.unpin(moved);
			held.merge(taken);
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
