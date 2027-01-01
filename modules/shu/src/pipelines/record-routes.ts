/**
 * The routes that serve a record at its address, `/records/<type in lower case>/<id>`, and the file a record holds at the `content` below
 * it. Each reads the record by the instance's own step, as the reader the request proves, so a route returns what that step returns to
 * the same reader and keeps no reading of its own. A record that isn't held and a record its reader may not read have one response, in
 * each format, so a request doesn't show which of them it named.
 */
import type { TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { SERVED_REL, linkHeader } from "../derivations/link-header.js";
import { contentCallOf, recordHtml } from "../derivations/record-html.js";
import { columnEntryOf } from "../page/derivations/pane-kinds.js";
import { hashWithColumns } from "../page/derivations/address.js";
import { assetResponse } from "./served-asset.js";
import {
	ADDRESS_VARIES,
	callAsReader,
	inAcceptedFormat,
	listsToEveryone,
	mountAddress,
	pageResponse,
	orFailure,
	refusalResponse,
	unreachedResponse,
	type TAddressRoutes,
	type TServedFormat,
} from "./address-reads.js";
import { isRead } from "@haibun/core/lib/domains/actions.js";
import { RECORD_REL } from "@haibun/core/lib/domains/call-links.js";
import { HAIBUN_PREFIX, RECORD_ROUTE, haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { iriIn, namespacesOfType } from "@haibun/core/lib/domains/context-terms.js";
import type { THypermediaTopology } from "@haibun/core/lib/domains/domain-topology.js";
import { getPersistedDomains, registeredDomain } from "@haibun/core/lib/domains/domains.js";
import { SentFileSchema, fileDataParts } from "@haibun/core/lib/domains/media-object.js";
import { MEDIA_TYPE, viewedInBrowser } from "@haibun/core/lib/domains/media-types.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { pathSegment } from "@haibun/core/lib/domains/web-address.js";
import { groupsOfRecords, recordsStated } from "@haibun/core/lib/records/derivations/cache-groups.js";
import { ConcernCatalogModel, RecordEntity } from "@haibun/core/lib/records/derivations/concern-type.js";
import { contentAddressOf, recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHAPE_SUFFIX } from "@haibun/core/lib/records/derivations/shapes.js";
import { FramedIndividualSchema, RECORD_READ, type TFramedIndividual } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { stepsByName } from "@haibun/core/lib/steps/derivations/step-names.js";
import type { TStepDescriptor } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { concernCatalogOf } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { Context, TKeeps } from "@haibun/web-server-hono/defs.js";
import { routeParameters } from "@haibun/web-server-hono/domains/transport.js";
import { PRESENTED_REQUEST_HEADERS } from "@haibun/web-server-hono/domains/web-server.js";

/** The route of a record, and of the file it holds. */
export const RECORD_CONTENT_ROUTE = `${RECORD_ROUTE}/${RECORD_REL.content}`;

/** What a response says of an address that serves its reader no record, whichever the reason. */
export const NO_RECORD_SAID = "This instance has no record at this address that this request may read.";
/** What a response says of a record its reader read, whose file this instance doesn't hold or its reader may not read. */
export const NO_CONTENT_SAID = "This instance has no file of this record that this request may read.";
/** The failure of an instance that serves records and loads no step that reads one. */
export const NO_RECORD_READ = `this instance serves records at their addresses and no stepper declares ${RECORD_READ}, the step that reads one. Load GraphSourceStepper, or a stepper that reads the instance's own store`;
/** The failure of a type whose content link names a step that isn't a read, which a GET may not run. */
export const contentNotReadRefusal = (label: string, method: string): string =>
	`${label} links its file through ${method}, which isn't a read, so a request for the file can't call it. Link a step whose contract writes nothing`;

/** The formats a record of the type `label` is served in, in the order a request that prefers none receives the first of. JSON-LD is served
 *  as plain JSON too, since it is JSON. */
function servedFormats({ formats = [] }: Pick<TStepDescriptor, "formats">, label: string | undefined): TServedFormat[] {
	const written = formats.filter(({ of }) => of === undefined || of === label).map(({ mediaType }) => ({ mediaType, as: mediaType }));
	const jsonld = written.filter(({ mediaType }) => mediaType === MEDIA_TYPE.jsonld);
	return [...jsonld, { mediaType: MEDIA_TYPE.html }, ...written.filter((format) => !jsonld.includes(format)), ...jsonld.map(({ as }) => ({ mediaType: MEDIA_TYPE.json, as }))];
}

/** Mounts the routes of the instance's records on its server. */
export function serveRecordRoutes(routes: TAddressRoutes): void {
	const mount = (route: string, description: string, respond: (c: Context, request: TRecordRequest) => Promise<Response>): void =>
		mountAddress(routes, route, description, (c, baseIri, keeps) => respond(c, { ...requestOf(routes, route, c, baseIri), keeps }));
	mount(RECORD_ROUTE, "A record at its address, in the format the request accepts", (c, request) => recordResponse(routes, c, request));
	mount(RECORD_CONTENT_ROUTE, "The file a record holds", (c, request) => contentResponse(routes, c, request));
}

/** What a request asks for: the record its path names, where it names a declared type, that type's topology, the origin it arrived on, and what states the
 *  fields of a response a cache may keep. */
type TRecordRequest = { named: (TRecordName & { topology: THypermediaTopology }) | undefined; baseIri: string | undefined; reads: TStepDescriptor; keeps: TKeeps };

function requestOf({ getWorld }: TAddressRoutes, route: string, c: Context, baseIri: string | undefined): Omit<TRecordRequest, "keeps"> {
	const world = getWorld();
	const reads = stepsByName(runRegistry(world).descriptors()).get(RECORD_READ);
	if (reads === undefined) throw new Error(NO_RECORD_READ);
	const { type, id } = routeParameters(route, new URL(c.req.url).pathname) ?? {};
	const topology = getPersistedDomains(world.domains).find(({ topology: { persistedAs } }) => persistedAs.toLowerCase() === type)?.topology;
	return { named: topology === undefined || id === undefined ? undefined : { label: topology.persistedAs, id, topology }, baseIri, reads };
}

/** Reads the record a request names, in the format `as` where one is named, or undefined where it names none its reader reaches. */
async function readNamed(routes: TAddressRoutes, { named, reads }: TRecordRequest, as?: string): Promise<TFramedIndividual | undefined> {
	if (named === undefined) return undefined;
	const { label, id } = named;
	const world = routes.getWorld();
	// An id the parameter's domain refuses names no record, and a call that states it isn't made.
	const idDomain = runRegistry(world).named(reads.method).paramDomainKeys.get("id");
	if (idDomain !== undefined && !registeredDomain(world.domains, idDomain, `${reads.method}: id`).schema.safeParse(id).success) return undefined;
	const products = await callAsReader(routes, reads.method, { label, id, ...(as === undefined ? {} : { format: as }) }, "id");
	return products === undefined ? undefined : FramedIndividualSchema.parse(products);
}

/** Returns the groups of a response made from what `read` states of the record `named`, or undefined where no groups cover it. */
function groupsOf({ getWorld }: TAddressRoutes, named: TRecordName, { edges }: TFramedIndividual): string[] | undefined {
	const store = getWorld().shared.getStore();
	return groupsOfRecords(recordsStated(named, edges), (label) => store.changesAnnounced?.(label), { of: named });
}

/** Returns the response of a record, in the format its request prefers. The format is chosen before anything is read, so a refusal of the
 *  request's formats states nothing of the record. */
async function recordResponse(routes: TAddressRoutes, c: Context, request: TRecordRequest): Promise<Response> {
	const { named, reads } = request;
	const formats = servedFormats(reads, named?.label);
	return await inAcceptedFormat(routes, c, formats, async (format) => {
		const read = await readNamed(routes, request, format.as);
		if (read === undefined || named === undefined) return noRecord(routes, c, request, format);
		c.header("Link", linkHeader(recordLinks(routes, request, named, read, formats, format)));
		const kept = request.keeps(groupsOf(routes, named, read));
		// C-DECISION: the page states the record as plain HTML beside its scripts, so a reader without a key, or without scripts, reads an unrestricted
		// record at its address.
		if (format.as === undefined) {
			const served = formats.map(({ mediaType }) => mediaType).filter((mediaType) => mediaType !== MEDIA_TYPE.html && mediaType !== MEDIA_TYPE.json);
			const catalog = new ConcernCatalogModel(concernCatalogOf(routes.getWorld()));
			const title = new RecordEntity(() => catalog.type(named.label), read.vertex).titled();
			const html = recordHtml(named, read, { title, type: typeIri(request, named.topology), formats: served, listed: listsToEveryone(routes.webserver) });
			return await pageResponse(c, routes, routes.page(c, recordHash(named), { title, html }), kept);
		}
		if (read.statements === undefined) throw new Error(`${reads.method} declares ${format.as} among its formats and returned no text in it`);
		return await assetResponse(c, routes.bundles.derived(read.statements), format.mediaType, { cached: kept, varies: ADDRESS_VARIES });
	});
}

/** The refusal of the content of a record that holds no file its reader is sent, the same whether it holds none or the reader isn't sent it. */
const NO_CONTENT: TRpcRefusal = { error: NO_CONTENT_SAID, remedy: instructed("open the record at its own address, which states what it holds"), verdict: VERDICT.refuted };

/** Returns the file a record holds, by the call its type links as its content. A browser shows a file it draws without running it, and
 *  saves another, since the file's sender chose its type. */
async function contentResponse(routes: TAddressRoutes, c: Context, request: TRecordRequest): Promise<Response> {
	c.header("Vary", PRESENTED_REQUEST_HEADERS.join(", "));
	return await orFailure(routes, c, async () => {
		const { named } = request;
		const read = await readNamed(routes, request);
		if (read === undefined || named === undefined) return noRecord(routes, c, request, { mediaType: MEDIA_TYPE.json, as: MEDIA_TYPE.json });
		const call = contentCallOf(read);
		if (call === undefined) return refusalResponse(c, 404, NO_CONTENT);
		if (!isRead(runRegistry(routes.getWorld()).named(call.method).descriptor)) throw new Error(contentNotReadRefusal(named.label, call.method));
		const sent = await callAsReader(routes, call.method, call.params ?? {}, "id");
		if (sent === undefined) return refusalResponse(c, 404, NO_CONTENT);
		const { name, file } = SentFileSchema.parse(sent);
		const { encodingFormat, base64 } = fileDataParts(file);
		const { etag } = routes.bundles.derived(file);
		c.header("ETag", etag);
		for (const [field, value] of Object.entries(request.keeps(groupsOf(routes, named, read)))) c.header(field, value);
		if (c.req.header("if-none-match") === etag) return c.body(null, 304);
		c.header("Content-Type", encodingFormat);
		c.header("Content-Disposition", `${viewedInBrowser(encodingFormat) ? "inline" : "attachment"}; filename*=UTF-8''${pathSegment(name)}`);
		return c.body(Uint8Array.from(Buffer.from(base64, "base64")));
	});
}

/** Returns the response of an address that serves its reader no record. */
const noRecord = (routes: TAddressRoutes, c: Context, { named, baseIri }: TRecordRequest, format: TServedFormat): Response =>
	unreachedResponse(routes, c, { said: NO_RECORD_SAID, opensAt: named === undefined ? undefined : recordHash(named), baseIri }, format);

/** The page's hash that opens the pane of a record. */
const recordHash = ({ label, id }: TRecordName): string => hashWithColumns([columnEntryOf({ paneType: "entity", persistedAs: label, id })]);

/** The IRI of a type under the namespace of the request's host, as the context that host serves expands its term. */
export const typeIri = ({ baseIri }: Pick<TRecordRequest, "baseIri">, topology: THypermediaTopology): string =>
	iriIn({ ...namespacesOfType(topology), [HAIBUN_PREFIX]: haibunNsForHost(baseIri) }, topology.type ?? topology.persistedAs);

/** The links of a served record: its canonical address, each other format its address serves, its type, the file it holds, and the shape its fields hold to. */
function recordLinks(
	{ getWorld }: TAddressRoutes,
	request: TRecordRequest,
	named: TRecordName & { topology: THypermediaTopology },
	read: TFramedIndividual,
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
		...(contentCallOf(read) === undefined ? [] : [{ href: contentAddressOf(canonical), rel: SERVED_REL.enclosure }]),
		{ href: `${haibunNsForHost(request.baseIri)}${label}${SHAPE_SUFFIX}`, rel: SERVED_REL.constrainedBy },
	];
}
