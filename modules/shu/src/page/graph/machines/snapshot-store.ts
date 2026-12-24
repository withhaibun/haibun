/**
 * The page's graph snapshots, one per view scope. Scope "" is the shared main graph; a view that needs an independent source
 * (the class browser) declares its own scope, so its reads and chip choices never replace another scope's snapshot. The page root pins one store on the page, so the app and
 * an external view, each a bundle of its own, read the same snapshots.
 */
import type { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TGraphSnapshot, TReadSnapshot } from "../domains/snapshot.js";

/** A read of a scope's snapshot that has started, with the quads that arrived since, which the read may not have found, until it ends. */
export type TStartedRead = { received: TQuad[] | undefined };
/** What a scope holds, and its newest read: what it returns, and its record while it runs. */
type TScope = { held: QuadGraphModel | undefined; newest: { started: TStartedRead; result: Promise<TReadSnapshot> } | undefined };

/** A scope's snapshot before anything is read into it. */
const EMPTY: TGraphSnapshot = { quads: [], clusters: [] };

export class SnapshotStore {
	readonly #scopes = new Map<string, TScope>();

	/** A scope's snapshot, read without a read; empty before anything is read into it. */
	current(scope: string): TGraphSnapshot {
		const held = this.#scope(scope).held;
		return held === undefined ? EMPTY : held.snapshot;
	}

	/**
	 * Runs `read` as the scope's newest read, and returns what the scope's newest read returns once it ends: a read that a later one overtook
	 * returns the later one's snapshot, or its failure, whichever reply arrives first. The scope holds its snapshot while the read runs.
	 */
	reading(scope: string, read: (started: TStartedRead) => Promise<TReadSnapshot>): Promise<TReadSnapshot> {
		const st = this.#scope(scope);
		const started: TStartedRead = { received: [] };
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
	}

	/** Pin subjects into a scope so streamed data never evicts them, starting the scope with `fresh` where it lacks a snapshot. */
	pin(scope: string, subjects: Iterable<string>, fresh: () => QuadGraphModel): void {
		this.#heldOrFresh(scope, fresh).pin(subjects);
	}

	/** Merge observed quads into every scope that holds a snapshot, each bounded by its own limit. Streamed data can arrive
	 *  before a read, so the shared scope starts with `fresh` where it lacks a snapshot. */
	merge(quads: readonly TQuad[], fresh: () => QuadGraphModel): void {
		this.#heldOrFresh("", fresh);
		for (const st of this.#scopes.values()) {
			st.newest?.started.received?.push(...quads);
			st.held?.merge([...quads]);
		}
	}

	#heldOrFresh(scope: string, fresh: () => QuadGraphModel): QuadGraphModel {
		const st = this.#scope(scope);
		if (st.held === undefined) st.held = fresh();
		return st.held;
	}

	#scope(scope: string): TScope {
		const found = this.#scopes.get(scope);
		if (found !== undefined) return found;
		const created: TScope = { held: undefined, newest: undefined };
		this.#scopes.set(scope, created);
		return created;
	}
}
