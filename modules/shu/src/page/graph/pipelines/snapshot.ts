/**
 * The read of a scope's graph snapshot: the site's clustered sample of each type, with the true totals and an "+N more"
 * cluster per type, held per scope and extended by the live stream. Where the site doesn't respond, or actuality's steps don't
 * hold the read, the graph the page holds returns the sample, its totals and its clusters as the site would have, narrowed by the
 * same queries.
 */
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
import { CLUSTERED_READ, CarriedSnapshotSchema, ServedSnapshotSchema, type TReadSnapshot } from "../domains/snapshot.js";
import type * as z from "zod";

/** What a snapshot read reads: actuality's steps, the conduit, the products a report carries by a step's method, the graph the page
 *  reads where the site doesn't respond, a fresh model for a limit, the level whose records it samples, and the records a query selects in the
 *  graph the page reads. The page doesn't keep a sample the site returns: a sample states only the fields a view draws, and the graph
 *  the page holds states whole records, which a read without the site draws from. */
export type TSnapshotScope = {
	steps: () => Promise<TStepList>;
	conduit: () => TConduit;
	carried: (method: string) => unknown;
	held: () => TCachedGraph;
	model: (perTypeLimit: number) => QuadGraphModel;
	accessLevel: AccessQueryLevel;
	/** The ids of the records each type's query selects in the graph the page holds, or the refusal of a query it doesn't run. */
	heldSelected: (queries: Readonly<Record<string, string>>) => Promise<TOnlyRecords>;
};

/** What a view reads of a snapshot: its scope, the per-type limit, the types it shows, and the query of each type it narrows. */
type TSnapshotAsk = { scope: string; perTypeLimit: number; types: readonly string[] | undefined; queries: Readonly<Record<string, string>> };

/** Reads the snapshot `ask` names. The scope holds what it held until the read returns. */
export function readSnapshot(scope: TSnapshotScope, store: SnapshotStore, ask: TSnapshotAsk): Promise<TReadSnapshot> {
	return store.reading(ask.scope, ask.queries, (started) => read(scope, store, ask, started));
}

/** The site's read of its clustered sample, or why the site doesn't serve it: actuality's steps don't hold the read, or the site
 *  doesn't respond. Where the site doesn't respond, the task states a report carries for its graph. Any other failure is thrown. */
async function siteRead(
	scope: TSnapshotScope,
	ask: TSnapshotAsk,
	types: string[] | undefined,
): Promise<z.infer<typeof ServedSnapshotSchema> | { unread: unknown; carried?: z.infer<typeof CarriedSnapshotSchema> }> {
	let method: string | undefined;
	try {
		const step = stepNamed(await scope.steps(), CLUSTERED_READ);
		if (step === undefined) return { unread: new Error(`actuality offers no step named "${CLUSTERED_READ}", so the graph's sample can't be read`) };
		method = step.method;
		const params = { perTypeLimit: ask.perTypeLimit, types, ...sampleSelecting(scope.accessLevel, ask.queries) };
		return await scope.conduit().follow(reads(step.method, params), "the graph's clustered sample", ServedSnapshotSchema);
	} catch (err) {
		if (!isServerUnreachable(err)) throw err;
		const carried = method === undefined ? undefined : scope.carried(method);
		return { unread: err, ...(carried === undefined ? {} : { carried: CarriedSnapshotSchema.parse(carried) }) };
	}
}

async function read(scope: TSnapshotScope, store: SnapshotStore, ask: TSnapshotAsk, started: TStartedRead): Promise<TReadSnapshot> {
	const model = scope.model(ask.perTypeLimit);
	const types = ask.types === undefined ? undefined : [...ask.types];
	const site = await siteRead(scope, ask, types);
	// A page that holds records, as a report does, narrows each type to the records its query selects in what the page holds, as the site does in its store.
	const only = "unread" in site && Object.keys(ask.queries).length > 0 ? await scope.heldSelected(ask.queries) : undefined;
	const held = (): Promise<TClusteredQuads> => scope.held().getClusteredQuads({ perTypeLimit: ask.perTypeLimit, types, accessLevel: scope.accessLevel, records: "drawn", only });
	const clustered: TClusteredQuads = "unread" in site ? await held() : site;
	if ("unread" in site && clustered.quads.length === 0) throw site.unread;
	model.seed({ quads: clustered.quads, clusters: clustered.clusters, site: clustered.site });
	store.adopt(ask.scope, model, started, readsNamed(scope.accessLevel));
	const taskStates = "unread" in site ? site.carried?.taskStates : site.taskStates;
	return taskStates === undefined ? model.snapshot : { ...model.snapshot, taskStates };
}
