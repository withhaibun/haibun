/**
 * The routes that list an instance's records, so that a reader without scripts, or a crawler, reaches each record it may read from the
 * first page: the types at `/records`, the records of one at `/records/<type in lower case>`, and a sitemap of them. Each reads by the
 * instance's own step as the caller the request states (`ROUTE_READS.called`), so an instance lists its unrestricted records to a visitor
 * only where its deployment allows that read without a delegation.
 *
 *   the app's page ──► /records ──► /records/<type>?page=n ──► /records/<type>/<id>
 *   /robots.txt ──► /sitemap.xml ──► /sitemap.xml?type=<type> ──────▲
 */
import * as z from "zod";
import { COUNT_CEILING } from "@haibun/core/lib/domains/counted-pages.js";
import type { THypermediaTopology } from "@haibun/core/lib/domains/domain-topology.js";
import { getPersistedDomains } from "@haibun/core/lib/domains/domains.js";
import { validTimeOf } from "@haibun/core/lib/domains/hypermedia.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { RECORD_LIST_ROUTE, RECORD_TYPES_ROUTE } from "@haibun/core/lib/domains/resource-identity.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { groupsOfRecords, MOST_GROUPS, TYPES_GROUP } from "@haibun/core/lib/records/derivations/cache-groups.js";
import { ConcernCatalogModel, persistedTypeOf, RecordEntity } from "@haibun/core/lib/records/derivations/concern-type.js";
import { recordAddress, recordListAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { RECORDS_READ, SAMPLE_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { TIME_BASIS, TimeWindowSchema, WINDOW_BY, type TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { stepsByName } from "@haibun/core/lib/steps/derivations/step-names.js";
import { GraphQueryResultSchema, pageBound, type TGraphQueryResult, type TRecordQuery } from "@haibun/core/lib/steps/domains/quad-types.js";
import { concernCatalogOf } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { Context, IWebServer, TKeeps } from "@haibun/web-server-hono/defs.js";
import { routeParameters } from "@haibun/web-server-hono/domains/transport.js";
import { ROUTE_READS } from "@haibun/web-server-hono/domains/web-server.js";
import { linkHeader, SERVED_REL } from "../derivations/link-header.js";
import { PHRASE } from "../domains/guide.js";
import type { TServedContent } from "../domains/served-content.js";
import { LIST_PARAM, LIST_SAID, listDocument, listHtml, listQuery, startHtml, typesHtml, type TListedRecord, type TListPage, type TNarrowed } from "../derivations/record-list.js";
import { ROBOTS_ROUTE, robotsText, sitemap, sitemapIndex, SITEMAP_ROUTE, SITEMAP_TYPE } from "../derivations/sitemap.js";
import { routeHash } from "../page/derivations/address.js";
import { windowBetween } from "../page/domains/page-window.js";
import {
	ADDRESS_VARIES,
	callAsReader,
	inAcceptedFormat,
	listsToEveryone,
	mountAddress,
	mountPublic,
	pageResponse,
	refusalResponse,
	unreachedResponse,
	type TAddressRoutes,
	type TServedFormat,
} from "./address-reads.js";
import { typeIri } from "./record-routes.js";
import { assetResponse } from "./served-asset.js";
import { rootFrom } from "./served-page.js";

/** How many records a page of a list states, so that a response names the group of each beside that of their type. */
export const LISTED_ON_A_PAGE = MOST_GROUPS - 1;
/** How many records of a type a sitemap names, the latest first. The lists of a type link the others. */
const IN_A_SITEMAP = COUNT_CEILING;

/** Returns what the page an app opens at states before its scripts run. */
export const startContent = (c: Context, webserver: Pick<IWebServer, "allowedWithoutDelegation">): TServedContent => ({
	html: startHtml(rootFrom(c.req.url), listsToEveryone(webserver)),
});

/** What a response says of an address that lists its reader nothing, whichever the reason. */
export const NO_LIST_SAID = "This instance has no list at this address that this request may read.";
/** The failure of an instance that serves lists and loads no step named `read`. */
export const noListReadRefusal = (read: string): string =>
	`this instance lists its records and no stepper declares ${read}, a step that reads them. Load GraphSourceStepper, or a stepper that reads the instance's own store`;
/** What a response says of a search of records whose text the instance doesn't index. */
export const notSearchedSaid = (label: string | undefined): string =>
	`this instance doesn't search the text of ${label === undefined ? "its records" : `${label} records`}, so leave ${LIST_PARAM.search} out`;
/** What a response says of an address whose query isn't one of a list. */
export const malformedListSaid = (issues: string): string => `This address doesn't state a list: ${issues}`;

/** Each format a list is served in: an ActivityStreams document, as its own media type, as JSON-LD and as JSON, and HTML. */
const LIST_FORMATS: readonly TServedFormat[] = [
	...[MEDIA_TYPE.activity, MEDIA_TYPE.jsonld].map((mediaType) => ({ mediaType, as: mediaType })),
	{ mediaType: MEDIA_TYPE.html },
	{ mediaType: MEDIA_TYPE.json, as: MEDIA_TYPE.json },
];

/** The time by which a record is in the window an address states: when what it records happened. */
const LISTED_BY = TIME_BASIS.valid;
/** A day, or an instant in any offset. A day states its first instant or its last, in UTC. */
const timeOf = (ending: string) => z.union([z.iso.date().transform((day) => `${day}T${ending}Z`), z.iso.datetime({ offset: true })]).optional();
/** The query of a list's address. A field that a form sends empty states nothing, and so does a parameter that isn't a list's. */
const ListQuerySchema = z
	.object({
		[LIST_PARAM.search]: z.string().optional(),
		[LIST_PARAM.from]: timeOf("00:00:00.000"),
		[LIST_PARAM.to]: timeOf("23:59:59.999"),
		[LIST_PARAM.page]: z.coerce
			.number()
			.int()
			.min(1)
			.max(Math.floor(Number.MAX_SAFE_INTEGER / LISTED_ON_A_PAGE))
			.optional(),
	})
	.transform(({ page, ...narrowed }, context): { page: number | undefined; narrowed: TNarrowed; window: TTimeWindow | undefined } => {
		const { from, to } = narrowed;
		if (from === undefined && to === undefined) return { page, narrowed, window: undefined };
		const window = TimeWindowSchema.safeParse({ by: WINDOW_BY.written, basis: LISTED_BY, from, to });
		if (window.success) return { page, narrowed, window: window.data };
		context.addIssue({ code: "custom", message: window.error.issues.map(({ message }) => message).join("; ") });
		return z.NEVER;
	});
type TListQuery = z.output<typeof ListQuerySchema>;
/** What a list of types reads of a sample: how many records of each type its reader reads. */
const TypesSampledSchema = z.object({ clusters: z.array(z.object({ type: z.string(), totalCount: z.number() })) });

/** The lists of an instance's records, as the routes of its server respond with them. */
class RecordLists {
	constructor(private readonly routes: TAddressRoutes) {}

	mount(): void {
		const mount = (route: string, description: string, respond: (c: Context, request: TListRequest) => Promise<Response>): void =>
			mountAddress(this.routes, route, description, (c, baseIri, keeps) => respond(c, { baseIri, keeps }), ROUTE_READS.called);
		mount(RECORD_TYPES_ROUTE, "The types of the records a reader may read, and a search of them", (c, request) => this.#types(c, request));
		mount(RECORD_LIST_ROUTE, "The records of a type, in pages", (c, request) => this.#records(c, request));
		mount(SITEMAP_ROUTE, "The addresses of the records a reader may read, for a crawler", (c, request) => this.#sitemap(c, request));
		if (!listsToEveryone(this.routes.webserver)) return;
		mountPublic(this.routes, ROBOTS_ROUTE, "Where a crawler finds the sitemap", (c, cached) =>
			assetResponse(c, this.routes.bundles.derived(robotsText(this.#address(SITEMAP_ROUTE))), `${MEDIA_TYPE.plain}; charset=utf-8`, { cached }),
		);
	}

	get #world() {
		return this.routes.getWorld();
	}

	/** Returns the address of `path` at the instance, as its records' addresses state the instance. */
	#address(path: string): string {
		return new URL(path, this.#world.runtime.records.namespace).href;
	}

	/** Calls the step named `read` as the request's reader. Returns what it read, or undefined where the reader may not read a list. */
	async #called<S extends z.ZodType>(read: string, input: Record<string, unknown>, products: S): Promise<z.output<S> | undefined> {
		const step = stepsByName(runRegistry(this.#world).descriptors()).get(read);
		if (step === undefined) throw new Error(noListReadRefusal(read));
		const returned = await callAsReader(this.routes, step.method, input, "query");
		return returned === undefined ? undefined : products.parse(returned);
	}

	#read(query: TRecordQuery): Promise<TGraphQueryResult | undefined> {
		return this.#called(RECORDS_READ, { query }, GraphQueryResultSchema);
	}

	/** Returns the types whose text the instance's store indexes. */
	#searched(): readonly string[] {
		return this.#world.shared.getStore().searchedTypes?.() ?? [];
	}

	/** Returns the topology of the type that `segment`, the segment of a list's address, names, or undefined where the instance declares none. */
	#typeAt(segment: string | undefined): THypermediaTopology | undefined {
		return getPersistedDomains(this.#world.domains).find(({ topology: { persistedAs } }) => persistedAs.toLowerCase() === segment)?.topology;
	}

	/** Reads the page that `stated` names of the records of `label`, or of every type. */
	async #page({ baseIri }: TListRequest, label: string | undefined, { page = 1, narrowed, window }: TListQuery): Promise<TListPage | undefined> {
		const startsAt = (page - 1) * LISTED_ON_A_PAGE;
		const of = {
			...(label === undefined ? {} : { label }),
			...(narrowed.search === undefined ? {} : { textQuery: narrowed.search, ...(label === undefined ? { types: [...this.#searched()] } : {}) }),
			...(window === undefined ? {} : { window }),
		};
		const read = await this.#read({ ...of, accessLevel: AccessQuery.all, offset: startsAt, bound: pageBound(LISTED_ON_A_PAGE + 1) });
		if (read === undefined) return undefined;
		const catalog = new ConcernCatalogModel(concernCatalogOf(this.#world));
		const topologies = new Map(getPersistedDomains(this.#world.domains).map(({ topology }) => [topology.persistedAs, topology]));
		const records = read.vertices.slice(0, LISTED_ON_A_PAGE).flatMap((vertex): TListedRecord[] => {
			const record = new RecordEntity(() => catalog.type(persistedTypeOf(vertex) ?? label ?? ""), vertex);
			const topology = record.type === undefined ? undefined : topologies.get(record.type.label);
			if (record.type === undefined || topology === undefined) return [];
			return [{ label: record.type.label, id: record.id, title: record.titled(), type: typeIri({ baseIri }, topology), at: validTimeOf(vertex, record.type.validTimeField) }];
		});
		return { label, narrowed, page, startsAt, records, total: read.saturated ? undefined : read.total, follows: read.vertices.length > LISTED_ON_A_PAGE };
	}

	/** Returns the response of a list, in the format its request prefers, kept in `groups`. */
	async #listed(c: Context, request: TListRequest, label: string | undefined, format: TServedFormat): Promise<Response> {
		const { searchParams } = new URL(c.req.url);
		const query = ListQuerySchema.safeParse(Object.fromEntries([...searchParams].filter(([, value]) => value !== "")));
		const searched = this.#searched();
		const searches = label === undefined ? searched.length > 0 : searched.includes(label);
		const unread = query.success ? query.data.narrowed.search !== undefined && !searches : false;
		if (!query.success || unread) {
			const error = malformedListSaid(query.success ? notSearchedSaid(label) : query.error.issues.map(({ path, message }) => [...path, message].join(": ")).join("; "));
			return refusalResponse(c, 400, { error, remedy: instructed(`state ${Object.values(LIST_PARAM).join(", ")} or none of them`), verdict: VERDICT.refuted });
		}
		const { window, page } = query.data;
		const list = await this.#page(request, label, query.data);
		// A page past the last one is no page of the list.
		if (list === undefined || (list.page > 1 && list.records.length === 0)) return this.#unreached(c, request, format);
		const { records } = this.#world.runtime;
		const address = label === undefined ? this.#address(RECORD_TYPES_ROUTE) : recordListAddress(records, label);
		const canonical = `${address}${listQuery(list.narrowed, page)}`;
		c.header(
			"Link",
			linkHeader([
				{ href: canonical, rel: SERVED_REL.canonical },
				...LIST_FORMATS.filter((other) => other !== format).map(({ mediaType }) => ({ href: canonical, rel: SERVED_REL.alternate, type: mediaType })),
			]),
		);
		const store = this.#world.shared.getStore();
		// A search of every type changes with a record of any of them, which no few groups name.
		const groups = label === undefined ? undefined : groupsOfRecords(list.records, (of) => store.changesAnnounced?.(of), { listed: label });
		if (format.as === undefined)
			return await this.#html(
				c,
				request,
				{ title: label ?? LIST_SAID.search, html: listHtml(list, searches) },
				groups,
				routeHash({
					label: label ?? null,
					q: list.narrowed.search ?? null,
					...(window === undefined ? {} : windowBetween({ ...list.narrowed, basis: LISTED_BY }, new Date(this.#world.clock.now()))),
				}),
			);
		const text = JSON.stringify(listDocument(records, address, list, page !== undefined));
		return await assetResponse(c, this.routes.bundles.derived(text), format.mediaType, { cached: request.keeps(groups), varies: ADDRESS_VARIES });
	}

	#html(c: Context, { keeps }: TListRequest, content: TServedContent, groups: readonly string[] | undefined, opensAt: string): Promise<Response> {
		return pageResponse(c, this.routes, this.routes.page(c, opensAt, content), keeps(groups));
	}

	#unreached(c: Context, { baseIri }: TListRequest, format: TServedFormat): Response {
		return unreachedResponse(this.routes, c, { said: NO_LIST_SAID, opensAt: undefined, baseIri }, format);
	}

	/** Returns the types of the records the reader may read, by their labels, or undefined where the reader may not read a list. */
	async #typesRead(): Promise<ReadonlySet<string> | undefined> {
		const read = await this.#called(SAMPLE_READ, { perTypeLimit: 1, scope: "own" }, TypesSampledSchema);
		return read === undefined ? undefined : new Set(read.clusters.flatMap(({ type, totalCount }) => (totalCount > 0 ? [type] : [])));
	}

	#types(c: Context, request: TListRequest): Promise<Response> {
		if (Object.values(LIST_PARAM).some((name) => (c.req.query(name) ?? "") !== ""))
			return inAcceptedFormat(this.routes, c, LIST_FORMATS, (format) => this.#listed(c, request, undefined, format));
		return inAcceptedFormat(this.routes, c, [{ mediaType: MEDIA_TYPE.html }], async (format) => {
			const read = await this.#typesRead();
			if (read === undefined) return this.#unreached(c, request, format);
			const catalog = new ConcernCatalogModel(concernCatalogOf(this.#world));
			const listed = (labels: readonly string[]): string[] => labels.filter((label) => read.has(label)).sort((one, other) => one.localeCompare(other));
			const own = listed(catalog.types.filter(({ group }) => group === undefined).map(({ label }) => label));
			const groups = catalog.groups.map(({ label: heading, types }) => ({ heading, labels: listed(types) }));
			return await this.#html(
				c,
				request,
				{ title: PHRASE.recordLists.said, html: typesHtml([{ labels: own }, ...groups], this.#searched().length > 0) },
				[TYPES_GROUP],
				routeHash({}),
			);
		});
	}

	#records(c: Context, request: TListRequest): Promise<Response> {
		const label = this.#typeAt(routeParameters(RECORD_LIST_ROUTE, new URL(c.req.url).pathname)?.type)?.persistedAs;
		return inAcceptedFormat(this.routes, c, LIST_FORMATS, async (format) =>
			label === undefined ? this.#unreached(c, request, format) : await this.#listed(c, request, label, format),
		);
	}

	/** Returns the sitemap of the type the address names, or the index of the sitemap of each type. */
	// C-DECISION: no cache keeps a sitemap, since it names more records than a response has groups for, and the address of a record made confidential would stay in it.
	#sitemap(c: Context, request: TListRequest): Promise<Response> {
		return inAcceptedFormat(this.routes, c, [{ mediaType: MEDIA_TYPE.xml, as: MEDIA_TYPE.xml }], async (format) => {
			const named = c.req.query(SITEMAP_TYPE);
			const label = this.#typeAt(named)?.persistedAs;
			const text = named === undefined ? await this.#sitemapIndex() : label === undefined ? undefined : await this.#sitemapOf(label);
			if (text === undefined) return this.#unreached(c, request, format);
			return await assetResponse(c, this.routes.bundles.derived(text), MEDIA_TYPE.xml, { cached: request.keeps(undefined), varies: ADDRESS_VARIES });
		});
	}

	async #sitemapIndex(): Promise<string | undefined> {
		const read = await this.#typesRead();
		return read === undefined
			? undefined
			: sitemapIndex([...read].sort().map((label) => `${this.#address(SITEMAP_ROUTE)}?${new URLSearchParams({ [SITEMAP_TYPE]: label.toLowerCase() })}`));
	}

	async #sitemapOf(label: string): Promise<string | undefined> {
		const { records } = this.#world.runtime;
		const read = await this.#read({ label, accessLevel: AccessQuery.all, bound: pageBound(IN_A_SITEMAP), skipCount: true });
		if (read === undefined) return undefined;
		const catalog = new ConcernCatalogModel(concernCatalogOf(this.#world));
		return sitemap([recordListAddress(records, label), ...read.vertices.map((vertex) => recordAddress(records, label, new RecordEntity(() => catalog.type(label), vertex).id))]);
	}
}

/** What a request of a list arrives with: the origin it arrived on, and what states the fields of a response a cache may keep. */
type TListRequest = { readonly baseIri: string | undefined; readonly keeps: TKeeps };

/** Mounts the routes of an instance's lists on its server. */
export const serveListRoutes = (routes: TAddressRoutes): void => new RecordLists(routes).mount();
