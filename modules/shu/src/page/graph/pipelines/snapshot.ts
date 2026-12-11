/**
 * The read of a scope's graph snapshot: the site's clustered sample of each type, with the true totals and an "+N more"
 * cluster per type, held per scope and extended by the live stream. Where the site doesn't respond, or actuality's steps don't
 * hold the read, the graph the page holds returns the sample, its totals and its clusters as the site would have.
 */
import type { QuadGraphModel } from "@haibun/core/lib/derivations/quad-graph-model.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import type { TClusteredQuads } from "@haibun/core/lib/quad-types.js";
import { isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { stepNamed } from "../../derivations/steps.js";
import { reads } from "../../domains/links.js";
import type { TStepList } from "../../machines/registry.js";
import type { TConduit } from "../../ports.js";
import type { TCachedGraph } from "../../client-cache/ports.js";
import type { SnapshotStore } from "../machines/snapshot-store.js";
import { CLUSTERED_READ, CarriedSnapshotSchema, ServedSnapshotSchema, type TReadSnapshot, type TSnapshotKey } from "../domains/snapshot.js";
import type * as z from "zod";

/** What a snapshot read reads: actuality's steps, the conduit, the products a report carries by a step's method, the graph the page
 *  serves from (which keeps what the site returns), the graph the page reads where the site doesn't respond, a fresh model for a limit,
 *  and the visibility ceiling. */
type TSnapshotScope = {
	steps: () => Promise<TStepList>;
	conduit: () => TConduit;
	carried: (method: string) => unknown;
	served: () => TCachedGraph;
	held: () => TCachedGraph;
	model: (perTypeLimit: number) => QuadGraphModel;
	accessLevel: AccessLevel;
	/** Reports in the page's log that the read differs from the request. */
	warn: (message: string) => void;
};

/** What a view reads of a snapshot: its scope, the per-type limit, the types it shows, and whether it reads again what it holds. */
type TSnapshotAsk = { scope: string; perTypeLimit: number; types: readonly string[] | undefined; queries: Readonly<Record<string, string>>; again: boolean };

/** The key a snapshot is held under: its limit, its types in one order, and its ceiling. */
export const snapshotKey = (ask: TSnapshotAsk, accessLevel: string): TSnapshotKey => ({
	perTypeLimit: ask.perTypeLimit,
	types: ask.types === undefined || ask.types.length === 0 ? "*" : [...ask.types].sort().join(","),
	accessLevel,
	queries: JSON.stringify(Object.entries(ask.queries).sort(([a], [b]) => a.localeCompare(b))),
});

/** Returns the snapshot `ask` names: the one its scope holds under the same key, unless the ask reads it again, else a new read. */
export function readSnapshot(scope: TSnapshotScope, store: SnapshotStore, ask: TSnapshotAsk): Promise<TReadSnapshot> {
	const key = snapshotKey(ask, scope.accessLevel);
	const held = store.heldUnder(ask.scope, key);
	if (!ask.again && held !== undefined) return Promise.resolve(held);
	store.forget(ask.scope);
	return read(scope, store, ask, key);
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
		if (step === undefined) return { unread: new Error(`actuality's steps don't hold a step named "${CLUSTERED_READ}"`) };
		method = step.method;
		const params = { perTypeLimit: ask.perTypeLimit, types, accessLevel: scope.accessLevel, ...(Object.keys(ask.queries).length === 0 ? {} : { queries: ask.queries }) };
		return await scope.conduit().follow(reads(step.method, params), "the graph's clustered sample", ServedSnapshotSchema);
	} catch (err) {
		if (!isServerUnreachable(err)) throw err;
		const carried = method === undefined ? undefined : scope.carried(method);
		return { unread: err, ...(carried === undefined ? {} : { carried: CarriedSnapshotSchema.parse(carried) }) };
	}
}

async function read(scope: TSnapshotScope, store: SnapshotStore, ask: TSnapshotAsk, key: TSnapshotKey): Promise<TReadSnapshot> {
	const priorPinned = store.pinned(ask.scope);
	const model = scope.model(ask.perTypeLimit);
	const types = ask.types === undefined ? undefined : [...ask.types];
	const site = await siteRead(scope, ask, types);
	// A page that holds records, as a report does, can't read the records a query selects, which the site's index selects: it draws what it holds.
	if ("unread" in site && Object.keys(ask.queries).length > 0)
		scope.warn(`the site can't be read, so the graph draws the records the page holds, without the queries of ${Object.keys(ask.queries).join(", ")}`);
	const clustered: TClusteredQuads = "unread" in site ? await scope.held().getClusteredQuads({ perTypeLimit: ask.perTypeLimit, types, accessLevel: scope.accessLevel }) : site;
	if ("unread" in site && clustered.quads.length === 0) throw site.unread;
	if (!("unread" in site)) void scope.served().setMany(clustered.quads); // the page keeps what the site returned, for a later read without the site
	model.seed({ quads: clustered.quads, clusters: clustered.clusters, site: clustered.site });
	if (priorPinned !== undefined) model.pin(priorPinned);
	store.adopt(ask.scope, model, key);
	const taskStates = "unread" in site ? site.carried?.taskStates : site.taskStates;
	return taskStates === undefined ? model.snapshot : { ...model.snapshot, taskStates };
}
