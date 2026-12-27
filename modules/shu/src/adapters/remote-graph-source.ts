/**
 * A federated peer's clustered graph, read over RPC. The handshake (`action.begin`) returns the peer's site principal, and
 * each clustered read stamps every sampled subject with the site that served it. The source doesn't route raw pattern
 * queries or writes to the peer; those require capability-gated federation.
 */
import { RemoteInstance } from "@haibun/core/lib/rpc-client.js";
import type { TRequestSigner } from "@haibun/core/lib/domains/authority-types.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { readCeiling } from "@haibun/core/lib/domains/capability-context.js";
import * as z from "zod";
import { ClusteredQuadsSchema, type TCluster, type TClusteredQuads, type TClusteredQuadsOpts } from "@haibun/core/lib/quad-types.js";
import type { TPeerCalls, TPeerGraphSource } from "../ports.js";
import { sampleSelecting } from "../domains/graph-view.js";

type TRemoteGraphSourceConfig = { url: string; sign: TRequestSigner; calls: TPeerCalls; fetchImpl: typeof fetch };

/** The principal a peer assigns this instance, as the step that names a connecting site returns it. */
const NamedSiteSchema = z.object({ site: z.string().min(1) });

export class RemoteGraphSource implements TPeerGraphSource {
	private remote: RemoteInstance;

	constructor(private config: TRemoteGraphSourceConfig) {
		this.remote = new RemoteInstance(config.url, config.sign, config.fetchImpl);
	}

	/** The handshake, which returns the peer's site principal. A read follows it. */
	connect(): Promise<string> {
		return this.remote.connect();
	}

	get site(): string {
		return this.remote.site;
	}

	/** The site principal the peer assigns this instance, under a delegation the peer gave this instance for naming it. */
	async requestName(): Promise<string> {
		const { method, action } = this.config.calls.nameSite;
		return (await this.remote.rpc.call(method, {}, NamedSiteSchema, undefined, { action })).site;
	}

	/** The peer's clustered sample, each sampled subject stamped with the site that served it. The read's scope is the
	 *  peer's own graph, never the graph it federates, so a federation cycle doesn't recurse, and each instance federates
	 *  the peers it reads directly. The peer selects the records of a queried type by the query itself, since the ids the query
	 *  selected here name this instance's records. */
	async getClusteredQuads(opts: TClusteredQuadsOpts): Promise<TClusteredQuads> {
		if (opts.records === "whole")
			throw new Error(
				`a peer serves the sample its own graph view draws, so it doesn't serve every field of each sampled record; read whole records from the site that holds them`,
			);
		const remote = this.site;
		const params: Record<string, unknown> = {
			perTypeLimit: opts.perTypeLimit,
			...(opts.offset === undefined ? {} : { offset: opts.offset }),
			scope: "own",
			...(opts.types ? { types: JSON.stringify(opts.types) } : {}),
			...sampleSelecting(opts.accessLevel, Object.fromEntries(Object.entries(opts.only ?? {}).map(([type, { expression }]) => [type, expression])), opts.window),
		};
		// The call's envelope states the limit its caller reads within, and the call is invoked as a read at that limit, under a delegation from the
		// peer that allows it.
		const r = await this.remote.rpc.call(this.config.calls.clustered, params, ClusteredQuadsSchema, undefined, { action: readAction(readCeiling()) });
		const servedBy = r.site ?? remote;
		// Every sampled subject is stamped, so merged into another instance's sample it keeps the site that served it, and a
		// peer that stamped its subjects keeps its stamps.
		const clusters: TCluster[] = r.clusters.map((c) => ({ ...c, sites: Object.fromEntries(c.sampledSubjects.map((s) => [s, c.sites?.[s] ?? servedBy])) }));
		return { quads: r.quads, clusters, site: remote };
	}
}
