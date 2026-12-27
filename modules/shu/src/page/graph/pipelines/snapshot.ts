/**
 * The read of a scope's graph snapshot: the site's clustered sample of each type, with the true totals and an "+N more"
 * cluster per type, read in parts, held per scope and extended by the live stream. Where the site doesn't respond, or actuality's steps don't
 * hold the read, the graph the page holds returns the sample, its totals and its clusters as the site would have, narrowed by the
 * same queries and the same window of time.
 */
import type { TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import type { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import type { TClusteredQuads, TOnlyRecords } from "@haibun/core/lib/quad-types.js";
import { isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { readsNamed } from "../../derivations/access.js";
import { stepNamed } from "../../derivations/steps.js";
import { reads } from "../../domains/links.js";
import { sampleSelecting } from "../../../domains/graph-view.js";
import type { TStepList } from "../../machines/registry.js";
import type { TConduit } from "../../ports.js";
import type { TCachedGraph } from "../../client-cache/ports.js";
import type { SnapshotStore, TStartedRead } from "../machines/snapshot-store.js";
import { followingPart, joinedTaskStates } from "../derivations/snapshot-parts.js";
import {
	CLUSTERED_READ,
	CarriedSnapshotSchema,
	DEFAULT_PER_TYPE_LIMIT,
	ServedSnapshotSchema,
	type TDrawnPart,
	type TNarrowing,
	type TReadSnapshot,
	type TSnapshotPart,
} from "../domains/snapshot.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";

/** Actuality's steps don't hold the clustered read, so the page reads the graph it holds. */
class StepNotOffered extends Error {}

/** What a snapshot read reads: actuality's steps, the conduit, the products a report carries by a step's method, the graph the page
 *  reads where the site doesn't respond, a fresh model for a limit, the level whose records it samples, the window of time they are in, and the records a query selects in the
 *  graph the page reads. The page doesn't keep a sample the site returns: a sample states only the fields a view draws, and the graph
 *  the page holds states whole records, which a read without the site draws from. */
export type TSnapshotScope = {
	steps: () => Promise<TStepList>;
	conduit: () => TConduit;
	carried: (method: string) => unknown;
	held: () => TCachedGraph;
	model: (perTypeLimit: number) => QuadGraphModel;
	accessLevel: AccessQueryLevel;
	window: TTimeWindow | undefined;
	/** The ids of the records each type's query selects in the graph the page holds, or the refusal of a query it doesn't run. */
	heldSelected: (queries: Readonly<Record<string, string>>) => Promise<TOnlyRecords>;
};

/** What a view reads of a snapshot: its scope, the per-type limit, the types it shows, what it narrows them by, how it draws each part, and what ends the read. */
type TSnapshotAsk = { scope: string; perTypeLimit: number; types: readonly string[] | undefined; drawn: TDrawnPart; signal: AbortSignal } & TNarrowing;

/** A part of a sample, with the task states the site read with it, or that a report carries for the graph it holds. */
type TPartRead = TClusteredQuads & { taskStates?: TTaskStatesRead };
/** Reads one part of a sample from where its first part was read. */
type TPartReads = (part: TSnapshotPart) => Promise<TPartRead>;

/** Reads the snapshot `ask` names, in parts. The scope holds what it held until the first part returns. */
export function readSnapshot(scope: TSnapshotScope, store: SnapshotStore, ask: TSnapshotAsk): Promise<TReadSnapshot> {
	const narrowing = { queries: ask.queries, pageWindow: ask.pageWindow, accessLevel: scope.accessLevel };
	return store.reading(ask.scope, narrowing, ask.signal, (started) => read(scope, store, ask, started));
}

/** The site's read of parts of its clustered sample, by the step's method. Throws where actuality's steps don't hold the read. */
async function siteReads(scope: TSnapshotScope, { queries }: TSnapshotAsk): Promise<{ method: string; reads: TPartReads }> {
	const step = stepNamed(await scope.steps(), CLUSTERED_READ);
	if (step === undefined) throw new StepNotOffered(`actuality offers no step named "${CLUSTERED_READ}", so the graph's sample can't be read`);
	const { method } = step;
	const selecting = sampleSelecting(scope.accessLevel, queries, scope.window);
	const reading = ({ offset, types, perTypeLimit }: TSnapshotPart) => ({ perTypeLimit, types, ...(offset === 0 ? {} : { offset }), ...selecting });
	return { method, reads: (part) => scope.conduit().follow(reads(method, reading(part)), "the graph's clustered sample", ServedSnapshotSchema) };
}

/** Reads parts of the sample of the graph the page holds, which returns them as the site would have. The first states the task states a report carries. */
async function heldReads(scope: TSnapshotScope, { queries }: TSnapshotAsk, unread: unknown, method: string | undefined): Promise<TPartReads> {
	const carried = method === undefined ? undefined : scope.carried(method);
	const taskStates = carried === undefined ? {} : CarriedSnapshotSchema.parse(carried);
	// A page that holds records, as a report does, narrows each type to the records its query selects in what the page holds, as the site does in its store.
	const only = Object.keys(queries).length > 0 ? await scope.heldSelected(queries) : undefined;
	const held = ({ types, ...part }: TSnapshotPart, window: TTimeWindow | undefined) =>
		scope.held().getClusteredQuads({ ...part, types: types && [...types], accessLevel: scope.accessLevel, window, records: "drawn", only });
	return async (part) => {
		const sampled = await held(part, scope.window);
		if (part.offset > 0) return sampled;
		// A page that holds records of another time alone draws none of its window, and one that holds none at any time states why the site didn't serve them.
		if (sampled.quads.length === 0 && (scope.window === undefined || (await held(part, undefined)).quads.length === 0)) throw unread;
		return { ...sampled, ...taskStates };
	};
}

/** Reads the first part from the site, or from the graph the page holds where the site doesn't serve it, and returns it with the reads of the parts after it. */
async function opened(scope: TSnapshotScope, ask: TSnapshotAsk, first: TSnapshotPart): Promise<{ part: TPartRead; reads: TPartReads }> {
	let site: Awaited<ReturnType<typeof siteReads>> | undefined;
	try {
		site = await siteReads(scope, ask);
		return { part: await site.reads(first), reads: site.reads };
	} catch (err) {
		if (!(err instanceof StepNotOffered) && !isServerUnreachable(err)) throw err;
		const reads = await heldReads(scope, ask, err, site?.method);
		return { part: await reads(first), reads };
	}
}

/** Reads the sample part by part, and draws each while the next is read, so a page holds at most one part it hasn't drawn. A read that a later one overtook, or
 *  whose view left the page, reads no further part. */
async function read(scope: TSnapshotScope, store: SnapshotStore, ask: TSnapshotAsk, started: TStartedRead): Promise<TReadSnapshot> {
	const model = scope.model(ask.perTypeLimit);
	const named = readsNamed(scope.accessLevel);
	let at: TSnapshotPart = { perTypeLimit: Math.min(ask.perTypeLimit, DEFAULT_PER_TYPE_LIMIT), offset: 0, types: ask.types };
	let taskStates: TTaskStatesRead | undefined;
	// A view that left draws no part, so the read doesn't wait for it.
	const left = new Promise<void>((resolve) => ask.signal.addEventListener("abort", () => resolve(), { once: true }));
	let { part, reads } = await opened(scope, ask, at);
	for (;;) {
		model.extend(part);
		taskStates = joinedTaskStates(taskStates, part.taskStates);
		const next = followingPart(at, part.clusters, model.clusters, ask.perTypeLimit);
		const adopted = store.adopt(ask.scope, model, started, part, next === undefined, named);
		if (next === undefined || !adopted.newest || ask.signal.aborted) return taskStates === undefined ? model.snapshot : { ...model.snapshot, taskStates };
		at = next;
		[part] = await Promise.all([reads(next), adopted.grew ? Promise.race([ask.drawn(taskStates), left]) : undefined]);
	}
}
