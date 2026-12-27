/**
 * The page's graph snapshots, one per view scope. Scope "" is the shared main graph; a view that needs an independent source
 * (the class browser) declares its own scope, so its reads and chip choices never replace another scope's snapshot. The page root pins one store on the page, so the app and
 * an external view, each a bundle of its own, read the same snapshots.
 */
import type { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import { AccessQuery, type AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { subjectKey, type TClusteredQuads, type TQuad } from "@haibun/core/lib/quad-types.js";
import type { TGraphSnapshot, TMergeRule, TNarrowing, TReadSnapshot } from "../domains/snapshot.js";

/** What a read selects a scope's records by: what narrows them, and the level it reads at. */
type TReadNarrowing = TNarrowing & { accessLevel: AccessQueryLevel };
/** A read of a scope's snapshot that has started, with what it narrows the records by, what ends it as its view leaves, and the quads that arrived since, which the
 *  read may not have found, until it ends. */
export type TStartedRead = { narrowing: TReadNarrowing; signal: AbortSignal; received: TQuad[] | undefined };
/** What a scope holds with what its read narrowed the records by, and its newest read: what it returns, and its record while it runs. */
type TScope = { held: QuadGraphModel | undefined; narrowing: TReadNarrowing; newest: { started: TStartedRead; result: Promise<TReadSnapshot> } | undefined };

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
	 * Runs `read`, which narrows the records by `narrowing`, as the scope's newest read, and returns what the scope's newest read returns once it ends: a read that a later one overtook
	 * returns the later one's snapshot, or its failure, whichever reply arrives first, and reads again where the view of the later one left, which ends that read before its last part. The scope holds its snapshot while the read runs. C-DECISION: the reader's
	 * newest act decides what is drawn, so a query stated for a type ends the pins of the type's records revealed before it, a window of time ends every pin, and a record revealed since stays.
	 */
	reading(scope: string, narrowing: TReadNarrowing, signal: AbortSignal, read: (started: TStartedRead) => Promise<TReadSnapshot>): Promise<TReadSnapshot> {
		const st = this.#scope(scope);
		const started: TStartedRead = { narrowing, signal, received: [] };
		const before = st.newest === undefined ? st.narrowing : st.newest.started.narrowing;
		const { queries, pageWindow } = narrowing;
		if (JSON.stringify(pageWindow) !== JSON.stringify(before.pageWindow)) this.release(scope);
		const stated = Object.keys(queries).filter((type) => queries[type] !== before.queries[type]);
		st.held?.unpin([...st.held.pinnedSubjects].filter((key) => stated.some((type) => key.startsWith(subjectKey({ namedGraph: type, subject: "" })))));
		const newestResult = async (own: () => TReadSnapshot): Promise<TReadSnapshot> => {
			started.received = undefined;
			const { newest } = st;
			if (newest === undefined || newest.started === started) return own();
			await Promise.allSettled([newest.result]);
			return newest.started.signal.aborted && !signal.aborted ? this.reading(scope, narrowing, signal, read) : newest.result;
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
	/** Holds the part that the read `started` returned for a scope, which `model` holds with the parts before it. A read of what the scope's snapshot was read by
	 *  extends that snapshot until its last part, so a graph read again, or read further, doesn't shrink to the read's first part. Any other read's
	 *  first part replaces it. The snapshot that takes its place holds the records the scope pins, where `named` states that the read's level
	 *  returns a record it names, and the quads that arrived during the read. Returns whether the read is the scope's newest, since a part of a read
	 *  that a later one overtook isn't held, and whether the scope's snapshot grew. */
	adopt(scope: string, model: QuadGraphModel, started: TStartedRead, part: TClusteredQuads, last: boolean, named: (quad: TQuad) => boolean): { newest: boolean; grew: boolean } {
		const st = this.#scope(scope);
		if (st.newest?.started !== started) return { newest: false, grew: false };
		if (st.held === model || (!last && st.held !== undefined && JSON.stringify(st.narrowing) === JSON.stringify(started.narrowing))) {
			const grew = st.held === model || st.held.extend(part, model.clusters);
			if (started.received !== undefined) st.held.merge(started.received);
			return { newest: true, grew };
		}
		if (st.held !== undefined) {
			const { pinnedSubjects, quads } = st.held;
			const sampled = new Set(model.quads.map(subjectKey));
			model.pin(pinnedSubjects);
			model.merge(quads.filter((quad) => pinnedSubjects.has(subjectKey(quad)) && !sampled.has(subjectKey(quad)) && named(quad)));
		}
		if (started.received !== undefined) model.merge(started.received);
		st.held = model;
		st.narrowing = started.narrowing;
		return { newest: true, grew: true };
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
		for (const [scope, { held, narrowing, newest }] of this.#scopes) {
			const pinned = held === undefined ? NONE_PINNED : held.pinnedSubjects;
			const take = (into: readonly TQuad[], narrowedBy: TNarrowing): ReturnType<TMergeRule> => {
				const merged = rule(into, quads, { ...narrowedBy, pinned });
				if (merged.behind) behind.add(scope);
				return merged;
			};
			const started = newest?.started;
			if (started?.received !== undefined) started.received.push(...take(started.received, started.narrowing).taken);
			if (held === undefined) continue;
			const { taken, moved } = take(held.quads, narrowing);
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
		const created: TScope = { held: undefined, narrowing: { queries: {}, pageWindow: undefined, accessLevel: AccessQuery.all }, newest: undefined };
		this.#scopes.set(scope, created);
		return created;
	}
}
