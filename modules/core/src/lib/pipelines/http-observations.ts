/**
 * HTTP observation types and helpers.
 *
 * A stepper that tracks HTTP activity records it here. web-playwright's page observer records a page's requests through
 * `HttpObservations`, and `trackOutboundRequest` records a request the instance makes.
 */

import { runEngineWrite } from "../records/domains/engine-writes.js";
import { RPC_ROUTE, SSE_ROUTE } from "../transport/domains/rpc-wire.js";
import * as z from "zod";
import type { TWorld } from "../actuality/domains/world.js";
import { recordTime } from "../actuality/domains/record-time.js";
import {
	ENDPOINT_CLASS,
	ENDPOINT_LABEL,
	HTTP_CLIENT_LABEL,
	HTTP_HOST_LABEL,
	HTTP_REQUEST_BLIP,
	HTTP_REQUEST_LABEL,
	LinkRelations,
	SITE_NAME,
	Access,
	AccessQuery,
} from "../domains/resources.js";
import { activeSitePrincipal } from "../domains/host-id.js";
import { declareBlips } from "../domains/blips.js";
import { recordBlip } from "./record-blip.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { referenceTo } from "../records/domains/unit.js";

const CLIENT_ID = "client";
/** The blip for every observed request, a read included. The graph and the sequence read the persisted record of a request that
 *  isn't a read. A trace shows this blip in order, under the step that caused the request. `record` records it with each
 *  record it writes, `blip` records it alone for a read, and recordBlip returns early when the blip doesn't have a
 *  subscriber. */
declareBlips({
	name: HTTP_REQUEST_BLIP,
	instrument: "span-event",
	description: "An HTTP request completed. This instance or a client that the instance drives made the request.",
	unit: "ms",
	attributes: z.object({ method: z.string(), status: z.number(), endpointClass: z.string(), url: z.string() }),
	dimensions: ["method", "status", "endpointClass"],
	origin: true,
});

const SERVICE_PATH_PREFIXES = [SSE_ROUTE, RPC_ROUTE] as const;

/** True when a path is one of the app's service routes (/rpc, /sse) and not a page route. */
const isServicePath = (path: string): boolean => SERVICE_PATH_PREFIXES.some((p) => path === p || path.startsWith(p));

/** The request count a host record holds. A host that isn't recorded counts zero requests. */
const HostCountSchema = z.object({ requestCount: z.number().default(0) });

/** The party that made an observed request. `client` is the browser or user agent that the instance drives. `site` is this
 *  site, for a request it makes outbound. The origin selects the target of the request's `performedBy` edge. The
 *  sequence view draws that target as the message's source lifeline, so each message points from requester to
 *  destination. */
type THttpOrigin = "client" | "site";

/** Classifies the address of a request by the origins this site is reached at, `servedAt`, and its registered route paths. An address at another
 *  origin is external, whatever its path, since another host can serve a path this site serves too. An address of this site has the class of its
 *  path, and `endpoint` is the registered route the path matches, where one does. A registered route can hold parameters such as `:purpose`. */
export function classifyHttpUrl({ origin, pathname }: URL, servedAt: readonly string[], registeredPaths: Set<string>): { endpointClass: string; endpoint?: string } {
	if (!servedAt.includes(origin)) return { endpointClass: ENDPOINT_CLASS.external };
	const endpoint = registeredPaths.has(pathname) ? pathname : [...registeredPaths].find((route) => pathMatchesParameterized(route, pathname));
	return { endpointClass: isServicePath(pathname) ? ENDPOINT_CLASS.service : ENDPOINT_CLASS.route, endpoint };
}

/** True when a concrete path matches a parameterized route. For example, /status/revocation matches /status/:purpose. */
function pathMatchesParameterized(route: string, path: string): boolean {
	const routeParts = route.split("/");
	const pathParts = path.split("/");
	if (routeParts.length !== pathParts.length) return false;
	return routeParts.every((rp, i) => rp.startsWith(":") || rp === pathParts[i]);
}

/** Observation data for a single HTTP request. `durationMs` is optional, since an observer of a node fetch may not measure it. */
type THttpRequestObservation = { url: string; status: number; durationMs?: number; method: string };

/** Per-store memo so the per-response path skips work that cannot change: the singleton client node, an already-linked
 *  endpoint, and re-reading a host's requestCount. A scenario's fresh store starts a fresh entry. */
const trackCache = new WeakMap<object, { ensured: Set<string>; counts: Map<string, number> }>();

/** Records an outbound request the instance makes, with origin "site" and without a route table. Every outbound
 *  observer calls it, so one function sets that origin and the empty route table. */
export function trackOutboundRequest(world: TWorld, observation: THttpRequestObservation): Promise<void> {
	return new HttpObservations(world, NO_ROUTES).record(observation, "site");
}

const NO_ROUTES: Set<string> = new Set();

/** The HTTP requests observed against one table of registered routes, recorded in the world's store. */
export class HttpObservations {
	constructor(
		private readonly world: TWorld,
		private readonly registeredPaths: Set<string>,
	) {}

	/** What an observed request reached: its address, the class of it, and the registered route it matches. An address without a host is this site's. */
	#reached(observation: THttpRequestObservation) {
		const { servedAt } = this.world.runtime;
		const url = new URL(observation.url, servedAt[0]);
		return { url, ...classifyHttpUrl(url, servedAt, this.registeredPaths) };
	}

	/** Records the blip of an observed request, without its record. A read from outside isn't recorded as actuality's activity, and its
	 *  blip, which actuality doesn't retain, still states how often a page reads, so a check counts a page that reads in a loop. */
	blip(observation: THttpRequestObservation): void {
		const { endpointClass } = this.#reached(observation);
		recordBlip(this.world, HTTP_REQUEST_BLIP, observation.durationMs, { method: observation.method, status: observation.status, endpointClass, url: observation.url });
	}

	/**
	 * Records an observed HTTP request in the shared store. It upserts one HttpRequest record per method and path of each site, whose id
	 * states the origin of another site, upserts the requester and destination records, and writes the edges between them. The http-trace
	 * observation sources and the polymorphic view's network sequence read these records. The requester is the browser (HttpClient), or the
	 * site for a request it makes outbound (origin="site"). The destination is the registered Endpoint the request reached, or its HttpHost:
	 * another host, or this site's own where no registered route matches the path. The web server persists each Endpoint vertex when it
	 * mounts the route. Every endpoint links `isPartOf` to the site's host node. The graph then connects the whole exchange:
	 * client → request → endpoint → site, or client/site → request → host. Each record is written at confidential, the one level its type declares.
	 */
	async record(observation: THttpRequestObservation, origin: THttpOrigin): Promise<void> {
		await runEngineWrite(() => this.#write(observation, origin));
	}

	async #write(observation: THttpRequestObservation, origin: THttpOrigin): Promise<void> {
		const { world } = this;
		const store = world.shared.getStore();
		let cache = trackCache.get(store);
		if (!cache) trackCache.set(store, (cache = { ensured: new Set(), counts: new Map() }));
		const memo = cache;
		const { url, endpointClass, endpoint } = this.#reached(observation);
		const external = endpointClass === ENDPOINT_CLASS.external;
		const site = activeSitePrincipal(world);
		const hostId = external ? url.hostname : site;
		const requestId = `${observation.method} ${external ? url.origin : ""}${url.pathname}`;

		const upsertHost = async (id: string, delta: number) => {
			let count = memo.counts.get(id);
			if (count === undefined) count = HostCountSchema.parse((await recordOf(store, HTTP_HOST_LABEL, id, AccessQuery.all)) ?? {}).requestCount;
			memo.counts.set(id, count + delta);
			await store.merge({
				"@type": HTTP_HOST_LABEL,
				id,
				name: id === site ? SITE_NAME : id,
				requestCount: count + delta,
				generatedAtTime: recordTime(world),
				accessLevel: Access.confidential,
			});
		};
		const once = async (key: string, write: () => Promise<unknown>) => {
			if (memo.ensured.has(key)) return;
			memo.ensured.add(key);
			await write();
		};

		// Writes the participants in parallel, then the request with its edges to them in one unit.
		await Promise.all([
			upsertHost(hostId, 1),
			origin === "client"
				? once(CLIENT_ID, () => store.merge({ "@type": HTTP_CLIENT_LABEL, id: CLIENT_ID, name: "Client", generatedAtTime: recordTime(world), accessLevel: Access.confidential }))
				: hostId === site
					? Promise.resolve()
					: once(`host:${site}`, () => upsertHost(site, 0)),
		]);
		this.blip(observation);
		const [sourceLabel, sourceId] = origin === "site" ? [HTTP_HOST_LABEL, site] : [HTTP_CLIENT_LABEL, CLIENT_ID];
		// The web server writes the endpoint's record when it mounts the route. The first request can arrive before that write. A
		// reference edge holds the observation until the record exists, so the request isn't lost.
		const [targetLabel, targetId] = endpoint === undefined ? [HTTP_HOST_LABEL, hostId] : [ENDPOINT_LABEL, endpoint];
		await store.merge({
			"@type": HTTP_REQUEST_LABEL,
			id: requestId,
			method: observation.method,
			status: observation.status,
			durationMs: observation.durationMs,
			url: observation.url,
			endpointClass,
			generatedAtTime: recordTime(world),
			accessLevel: Access.confidential,
			[LinkRelations.PERFORMED_BY.rel]: referenceTo(sourceLabel, sourceId),
			[LinkRelations.AS_TARGET.rel]: referenceTo(targetLabel, targetId),
		});
		if (endpoint !== undefined)
			await once(`endpoint:${endpoint}`, async () => {
				// An earlier scenario's carried quads may already hold the link, so the store is checked once per endpoint.
				const linked = await store.query({ subject: endpoint, predicate: LinkRelations.PART_OF.rel, namedGraph: ENDPOINT_LABEL });
				if (linked.length === 0)
					await store.merge({ "@type": ENDPOINT_LABEL, "@id": endpoint, accessLevel: Access.confidential, [LinkRelations.PART_OF.rel]: referenceTo(HTTP_HOST_LABEL, site) });
			});
	}
}
