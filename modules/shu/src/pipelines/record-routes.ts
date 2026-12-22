/**
 * The routes that serve a record at its address, `/records/<type in lower case>/<id>`, and the file a record holds at the `content` below
 * it. Each reads the record by the instance's own step, as the reader the request proves, so a route returns what that step returns to
 * the same reader and keeps no reading of its own. A record that isn't held and a record its reader may not read have one response, in
 * each format, so a request doesn't show which of them it named.
 */
import { SERVED_REL, linkHeader } from "../derivations/link-header.js";
import { noRecordHtml, recordHtml } from "../derivations/record-html.js";
import { columnEntryOf } from "../page/derivations/pane-kinds.js";
import { hashWithColumns } from "../page/derivations/address.js";
import { CACHED, assetResponse } from "./served-asset.js";
import { rootFrom } from "./served-page.js";
import type { TBundleFile } from "../ports.js";
import { isRead } from "@haibun/core/lib/domains/actions.js";
import { RECORD_REL, type TCallLinks } from "@haibun/core/lib/domains/call-links.js";
import { inCall } from "@haibun/core/lib/domains/capability-context.js";
import { HAIBUN_PREFIX, RECORDS_PATH, haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { iriIn, namespacesOfType } from "@haibun/core/lib/domains/context-terms.js";
import type { THypermediaTopology } from "@haibun/core/lib/domains/domain-topology.js";
import { getPersistedDomains, registeredDomain } from "@haibun/core/lib/domains/domains.js";
import { SentFileSchema, fileDataParts } from "@haibun/core/lib/domains/media-object.js";
import { MEDIA_TYPE, viewedInBrowser } from "@haibun/core/lib/domains/media-types.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { pathSegment } from "@haibun/core/lib/domains/web-address.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHAPE_SUFFIX } from "@haibun/core/lib/records/derivations/shapes.js";
import { FramedIndividualSchema, type TFramedIndividual } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { requestBaseIri, runWithRequestContext } from "@haibun/core/lib/request-context.js";
import { stepsByName } from "@haibun/core/lib/steps/derivations/step-names.js";
import type { TStepDescriptor } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { callStatedStepFrom } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { runSteppers, type TWorld } from "@haibun/core/lib/world.js";
import type { Context, IWebServer } from "@haibun/web-server-hono/defs.js";
import { negotiated } from "@haibun/web-server-hono/derivations/negotiation.js";
import { routeParameters } from "@haibun/web-server-hono/domains/transport.js";
import { PRESENTED_REQUEST_HEADERS, ROUTE, ROUTE_READS } from "@haibun/web-server-hono/domains/web-server.js";

/** The route of a record, and of the file it holds. */
export const RECORD_ROUTE = `${RECORDS_PATH}:type/:id`;
export const RECORD_CONTENT_ROUTE = `${RECORD_ROUTE}/${RECORD_REL.content}`;

/** The step that reads a record with its edges, by the name every stepper that reads one gives it. */
const RECORD_READ = "getIndividualWithEdges";

/** What a response says of an address that serves its reader no record, whichever the reason. */
export const NO_RECORD_SAID = "This instance has no record at this address that this request may read.";
/** What a response says of a record that holds no file. */
export const NO_CONTENT_SAID = "This record doesn't hold a file.";
/** What a response says of a record the server failed to read, whose reason it logs. */
export const READ_FAILED_SAID = "The server failed to read this record. Its log states why.";
/** The refusal of a request that accepts none of the formats a record is served in. */
export const notServedAsRefusal = (accept: string, formats: readonly string[]): string => `This record isn't served as ${accept}. Request it as ${formats.join(", ")}.`;
/** The failure of an instance that serves records and loads no step that reads one. */
export const NO_RECORD_READ = `this instance serves records at their addresses and no stepper declares ${RECORD_READ}, the step that reads one. Load GraphSourceStepper, or a stepper that reads the instance's own store`;
/** The failure of a type whose content link names a step that isn't a read, which a GET may not run. */
export const contentNotReadRefusal = (label: string, method: string): string =>
	`${label} links its file through ${method}, which isn't a read, so a request for the file can't call it. Link a step whose contract writes nothing`;

/** The headers a record's response depends on: the format the request accepts, and the proof of who asks. */
const RECORD_VARIES = ["Accept", ...PRESENTED_REQUEST_HEADERS];

/** A format a record is served in: its media type, and the format the read of the record writes, which HTML has none of. */
type TServedFormat = { mediaType: string; as?: string };

/** What the routes serve with: the instance's world, its server, the build's tagged texts, the page at a path that opens at a hash with a
 *  body before its scripts run, and the page that pairs a browser, where the deployment names one. */
type TRecordRoutes = {
	getWorld: () => TWorld;
	webserver: IWebServer;
	bundles: Pick<TBundleFile, "derived">;
	page: (c: Context, route: string, opensAt: string | undefined, body: string) => string;
	pairingPage: string | undefined;
};

/** The formats a record of the type `label` is served in, in the order a request that prefers none receives the first of. JSON-LD is served
 *  as plain JSON too, since it is JSON. */
function servedFormats({ formats = [] }: Pick<TStepDescriptor, "formats">, label: string | undefined): TServedFormat[] {
	const written = formats.filter(({ of }) => of === undefined || of === label).map(({ mediaType }) => ({ mediaType, as: mediaType }));
	const jsonld = written.filter(({ mediaType }) => mediaType === MEDIA_TYPE.jsonld);
	return [...jsonld, { mediaType: MEDIA_TYPE.html }, ...written.filter((format) => !jsonld.includes(format)), ...jsonld.map(({ as }) => ({ mediaType: MEDIA_TYPE.json, as }))];
}

/** Mounts the routes of the instance's records on its server. */
export function serveRecordRoutes(routes: TRecordRoutes): void {
	const { webserver } = routes;
	const mount = (route: string, description: string, respond: (c: Context, request: TRecordRequest) => Promise<Response>): void =>
		webserver.addRouteIfAbsent(ROUTE.get, route, { description, reads: ROUTE_READS.proved }, async (c) => {
			const baseIri = requestBaseIri(c.req.header(), webserver.origins);
			c.header("X-Content-Type-Options", "nosniff");
			return await runWithRequestContext({ baseIri }, () => respond(c, requestOf(routes, route, c, baseIri)));
		});
	mount(RECORD_ROUTE, "A record at its address, in the format the request accepts", (c, request) => recordResponse(routes, c, request));
	mount(RECORD_CONTENT_ROUTE, "The file a record holds", (c, request) => contentResponse(routes, c, request));
}

/** What a request asks for: the record its path names, where it names a declared type, that type's topology, and the origin it arrived on. */
type TRecordRequest = { named: (TRecordName & { topology: THypermediaTopology }) | undefined; baseIri: string | undefined; reads: TStepDescriptor };

function requestOf({ getWorld }: TRecordRoutes, route: string, c: Context, baseIri: string | undefined): TRecordRequest {
	const world = getWorld();
	const reads = stepsByName(runRegistry(world).descriptors()).get(RECORD_READ);
	if (reads === undefined) throw new Error(NO_RECORD_READ);
	const { type, id } = routeParameters(route, new URL(c.req.url).pathname) ?? {};
	const topology = getPersistedDomains(world.domains).find(({ topology: { persistedAs } }) => persistedAs.toLowerCase() === type)?.topology;
	return { named: topology === undefined || id === undefined ? undefined : { label: topology.persistedAs, id, topology }, baseIri, reads };
}

/** Whether a refused step states that its caller reaches no such record: the record isn't held to the caller, or the caller may not call
 *  the step that reads it. Another refusal is a failure of the read. */
const UNREACHED: readonly string[] = [REFUSAL_CAUSE.unheld, REFUSAL_CAUSE.lacksAction, REFUSAL_CAUSE.unproven];

/** Calls the step `method` as the request's reader. Returns its products, or undefined where the reader reaches no such record. Throws where
 *  the step fails for another reason. */
async function callAsReader({ getWorld }: TRecordRoutes, method: string, input: Record<string, unknown>): Promise<unknown> {
	const world = getWorld();
	const { result } = await callStatedStepFrom({ getWorld, steppers: runSteppers(world) }, method, input);
	if (result.ok) return result.products;
	const { refused } = result;
	if (refused !== undefined && (UNREACHED.includes(refused.cause) || (refused.cause === REFUSAL_CAUSE.invalid && refused.field === "id"))) return undefined;
	throw new Error(`${method}: ${result.errorMessage}`);
}

/** Reads the record a request names, in the format `as` where one is named, or undefined where it names none its reader reaches. */
async function readNamed(routes: TRecordRoutes, { named, reads }: TRecordRequest, as?: string): Promise<TFramedIndividual | undefined> {
	if (named === undefined) return undefined;
	const { label, id } = named;
	const world = routes.getWorld();
	// An id the parameter's domain refuses names no record, and a call that states it isn't made.
	const idDomain = runRegistry(world).named(reads.method).paramDomainKeys.get("id");
	if (idDomain !== undefined && !registeredDomain(world.domains, idDomain, `${reads.method}: id`).schema.safeParse(id).success) return undefined;
	const products = await callAsReader(routes, reads.method, { label, id, ...(as === undefined ? {} : { format: as }) });
	return products === undefined ? undefined : FramedIndividualSchema.parse(products);
}

/** Returns what a cache keeps of a record's response. A public record read without a proof is kept and revalidated. Another response is
 *  kept for no later request. */
// C-DECISION: the response to a signed request isn't kept, even of a public record, since its links and edges are those its signer may
// follow and read.
const cachedAs = ({ vertex }: TFramedIndividual) => (inCall()?.principal === undefined && vertex.accessLevel === Access.public ? CACHED.revalidated : CACHED.unkept);

/** Returns the response of a record, in the format its request prefers. The format is chosen before anything is read, so a refusal of the
 *  request's formats states nothing of the record. */
async function recordResponse(routes: TRecordRoutes, c: Context, request: TRecordRequest): Promise<Response> {
	const { named, reads } = request;
	const formats = servedFormats(reads, named?.label);
	const accept = c.req.header("accept");
	const format = negotiated(accept, formats);
	c.header("Vary", RECORD_VARIES.join(", "));
	if (format === undefined) {
		const served = formats.map(({ mediaType }) => mediaType);
		return c.json({ error: notServedAsRefusal(String(accept), served), formats: served }, 406);
	}
	return await orFailure(routes, c, async () => {
		const read = await readNamed(routes, request, format.as);
		if (read === undefined || named === undefined) return noRecord(routes, c, request, RECORD_ROUTE, format);
		c.header("Link", linkHeader(recordLinks(routes, request, named, formats, format)));
		// C-DECISION: the page states the record as plain HTML beside its scripts, so a reader without a key, or without scripts, reads a public
		// record at its address.
		if (format.as === undefined) {
			const served = formats.map(({ mediaType }) => mediaType).filter((mediaType) => mediaType !== MEDIA_TYPE.html && mediaType !== MEDIA_TYPE.json);
			return c.html(routes.page(c, RECORD_ROUTE, recordHash(named), recordHtml(named, read, typeIri(request, named.topology), served)), 200);
		}
		if (read.statements === undefined) throw new Error(`${reads.method} declares ${format.as} among its formats and returned no text in it`);
		return await assetResponse(c, routes.bundles.derived(read.statements), format.mediaType, { cached: cachedAs(read), varies: RECORD_VARIES });
	});
}

/** Returns the file a record holds, by the call its type links as its content. A browser shows a file it draws without running it, and
 *  saves another, since the file's sender chose its type. */
async function contentResponse(routes: TRecordRoutes, c: Context, request: TRecordRequest): Promise<Response> {
	c.header("Vary", PRESENTED_REQUEST_HEADERS.join(", "));
	return await orFailure(routes, c, async () => {
		const { named } = request;
		const read = await readNamed(routes, request);
		if (read === undefined || named === undefined) return noRecord(routes, c, request, RECORD_CONTENT_ROUTE, { mediaType: MEDIA_TYPE.json, as: MEDIA_TYPE.json });
		const call = (read.vertex._links as TCallLinks | undefined)?.[RECORD_REL.content];
		if (call === undefined) return refusalResponse(c, 404, { error: NO_CONTENT_SAID, verdict: VERDICT.refuted });
		if (!isRead(runRegistry(routes.getWorld()).named(call.method).descriptor)) throw new Error(contentNotReadRefusal(named.label, call.method));
		const sent = await callAsReader(routes, call.method, call.params ?? {});
		if (sent === undefined) return noRecord(routes, c, request, RECORD_CONTENT_ROUTE, { mediaType: MEDIA_TYPE.json, as: MEDIA_TYPE.json });
		const { name, file } = SentFileSchema.parse(sent);
		const { encodingFormat, base64 } = fileDataParts(file);
		const { etag } = routes.bundles.derived(file);
		c.header("ETag", etag);
		c.header("Cache-Control", cachedAs(read));
		if (c.req.header("if-none-match") === etag) return c.body(null, 304);
		c.header("Content-Type", encodingFormat);
		c.header("Content-Disposition", `${viewedInBrowser(encodingFormat) ? "inline" : "attachment"}; filename*=UTF-8''${pathSegment(name)}`);
		return c.body(Uint8Array.from(Buffer.from(base64, "base64")));
	});
}

/** Returns the response `respond` makes, or the statement that the server failed, whose reason is logged rather than sent. */
async function orFailure({ getWorld }: TRecordRoutes, c: Context, respond: () => Promise<Response>): Promise<Response> {
	try {
		return await respond();
	} catch (err) {
		getWorld().eventLogger.error(`${new URL(c.req.url).pathname}: ${errorDetail(err)}`);
		return refusalResponse(c, 500, { error: READ_FAILED_SAID, verdict: VERDICT.unknown });
	}
}

/** Returns a refusal in the shape a call's refusal has, which no cache keeps. */
function refusalResponse(c: Context, status: 404 | 500, refusal: TRpcRefusal): Response {
	c.header("Cache-Control", CACHED.unkept);
	return c.json(refusal, status);
}

/** Returns the response of an address that serves its reader no record: in HTML the page, which reads the record with the key the reader's
 *  browser holds, since a browser doesn't sign the load of a page, and in another format the refusal. */
function noRecord(routes: TRecordRoutes, c: Context, { named, baseIri }: TRecordRequest, route: string, format: TServedFormat): Response {
	const { pairingPage } = routes;
	if (format.as === undefined) {
		const pairing = pairingPage === undefined ? undefined : `${rootFrom(route)}${pairingPage.slice(1)}`;
		return c.html(routes.page(c, route, named === undefined ? undefined : recordHash(named), noRecordHtml(NO_RECORD_SAID, pairing)), 404);
	}
	const remedy = pairingPage === undefined || baseIri === undefined ? {} : { remedy: { do: "sign-in" as const, at: `${baseIri}${pairingPage}` } };
	return refusalResponse(c, 404, { error: NO_RECORD_SAID, verdict: VERDICT.refuted, ...remedy });
}

/** The page's hash that opens the pane of a record. */
const recordHash = ({ label, id }: TRecordName): string => hashWithColumns([columnEntryOf({ paneType: "entity", persistedAs: label, id })]);

/** The IRI of a type under the namespace of the request's host, as the context that host serves expands its term. */
const typeIri = ({ baseIri }: TRecordRequest, topology: THypermediaTopology): string =>
	iriIn({ ...namespacesOfType(topology), [HAIBUN_PREFIX]: haibunNsForHost(baseIri) }, topology.type ?? topology.persistedAs);

/** The links of a served record: its canonical address, each other format its address serves, its type, and the shape its fields hold to. */
function recordLinks(
	{ getWorld }: TRecordRoutes,
	request: TRecordRequest,
	named: TRecordName & { topology: THypermediaTopology },
	formats: readonly TServedFormat[],
	chosen: TServedFormat,
) {
	const { records } = getWorld().runtime;
	const { label, id, topology } = named;
	const canonical = recordAddress(records, label, id);
	return [
		{ href: canonical, rel: SERVED_REL.canonical },
		...formats.filter((format) => format !== chosen).map(({ mediaType }) => ({ href: canonical, rel: SERVED_REL.alternate, type: mediaType })),
		{ href: typeIri(request, topology), rel: SERVED_REL.type },
		{ href: `${haibunNsForHost(request.baseIri)}${label}${SHAPE_SUFFIX}`, rel: SERVED_REL.constrainedBy },
	];
}
