/**
 * What the routes that serve a thing at its address share: the read of it by the instance's own step, as the reader the request proves, and
 * the responses of an address that serves its reader nothing. A thing that isn't held and one its reader may not read have one response, in
 * each format, so a request doesn't show which of them it named.
 */
import { readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { noRecordHtml } from "../derivations/record-html.js";
import { assetResponse } from "./served-asset.js";
import { rootFrom } from "./served-page.js";
import type { TServedContent } from "../domains/served-content.js";
import type { TBundleFile } from "../ports.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { requestBaseIri, runWithRequestContext } from "@haibun/core/lib/request-context.js";
import { DECLARED_GROUP } from "@haibun/core/lib/records/derivations/cache-groups.js";
import { StepCalls } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { carriedRefusal, PROVE_KEY, type TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { runSteppers, type TWorld } from "@haibun/core/lib/world.js";
import type { Context, IWebServer, TKeeps, TRoutePurpose } from "@haibun/web-server-hono/defs.js";
import { CACHED, CACHE_FIELD } from "@haibun/web-server-hono/domains/cache-fields.js";
import { negotiated } from "@haibun/web-server-hono/derivations/negotiation.js";
import { PRESENTED_REQUEST_HEADERS, ROUTE, ROUTE_READS, type TRouteReads } from "@haibun/web-server-hono/domains/web-server.js";

/** What a response says of a read the server failed to make, whose reason it logs. */
export const READ_FAILED_SAID = "The server failed to read what this address names. Its log states why.";
/** The refusal of a request that accepts none of the formats its address is served in. */
export const notServedAsRefusal = (accept: string, formats: readonly string[]): TRpcRefusal & { formats: readonly string[] } => ({
	error: `This address isn't served as ${accept}`,
	remedy: instructed(`request it as ${formats.join(", ")}`),
	verdict: VERDICT.refuted,
	formats,
});

/** The headers the response of an address depends on: the format the request accepts, and the proof of who asks. */
export const ADDRESS_VARIES = ["Accept", ...PRESENTED_REQUEST_HEADERS];

/** The type of a page's text, as its response states it. */
export const HTML_TEXT = `${MEDIA_TYPE.html}; charset=utf-8`;

/** A format an address is served in: its media type, and the format its read writes, which HTML has none of. */
export type TServedFormat = { mediaType: string; as?: string };

/** What the routes serve with: the instance's world, its server, the build's tagged texts, the page at a path that opens at a hash with a
 *  body before its scripts run, whose policy it states on the response, and the page that pairs a browser, where the deployment names one. */
export type TAddressRoutes = {
	getWorld: () => TWorld;
	webserver: IWebServer;
	bundles: Pick<TBundleFile, "derived">;
	page: (c: Context, opensAt: string | undefined, content: TServedContent) => string;
	pairingPage: string | undefined;
};

/** Mounts a route that reads as the reader its request proves, who reads what every reader of an address does too unless `reads` states otherwise. `respond` receives the origin the request arrived on, and what states the fields of a response a cache may keep. */
export function mountAddress(
	{ webserver }: Pick<TAddressRoutes, "webserver">,
	route: string,
	description: string,
	respond: (c: Context, baseIri: string | undefined, keeps: TKeeps) => Response | Promise<Response>,
	reads: TRouteReads = ROUTE_READS.proved,
): void {
	webserver.addRouteIfAbsent(ROUTE.get, route, { description, reads }, async (c) => {
		const baseIri = requestBaseIri(c.req.header(), webserver.origins);
		c.header("X-Content-Type-Options", "nosniff");
		return await runWithRequestContext({ baseIri }, async () => await webserver.keeping(c, async (keeps) => await respond(c, baseIri, keeps)));
	});
}

/** Whether a deployment lists its unrestricted records to a visitor. */
export const listsToEveryone = ({ allowedWithoutDelegation }: Pick<IWebServer, "allowedWithoutDelegation">): boolean => readCeilingOf([...allowedWithoutDelegation]) !== undefined;

/** What makes the response of a route that reads no record and responds alike to every reader, such as a file of the page's build. `cached` states what a cache keeps of it. */
type TPublicResponse = (c: Context, cached: Readonly<Record<string, string>>) => Response | Promise<Response>;
/** Returns the purpose and the handler of such a route. */
// C-DECISION: what such a route states changes only as the instance starts again, or as a type is declared, so it is in the group that a declaration drops.
export const publicRoute = (webserver: IWebServer, description: string, respond: TPublicResponse): [TRoutePurpose, (c: Context) => Promise<Response>] => [
	{ description, reads: ROUTE_READS.public },
	(c) => webserver.keeping(c, async (keeps) => await respond(c, keeps([DECLARED_GROUP]))),
];

/** Mounts such a route where no other is mounted at its path, since what every app of a server shares is served once. */
export const mountPublic = ({ webserver }: Pick<TAddressRoutes, "webserver">, route: string, description: string, respond: TPublicResponse): void =>
	webserver.addRouteIfAbsent(ROUTE.get, route, ...publicRoute(webserver, description, respond));

/** Returns the response of the page `html`, whose policy the response states already. */
export const pageResponse = (c: Context, { bundles }: Pick<TAddressRoutes, "bundles">, html: string, cached: Readonly<Record<string, string>>): Promise<Response> =>
	assetResponse(c, bundles.derived(html), HTML_TEXT, { cached, varies: ADDRESS_VARIES });

/** Whether a refused step states that its caller reaches no such thing: it isn't held to the caller, the record isn't in a state that has it, or the
 *  caller may not call the step that reads it. Another refusal is a failure of the read. */
const UNREACHED: readonly string[] = [REFUSAL_CAUSE.unheld, REFUSAL_CAUSE.lifecycle, REFUSAL_CAUSE.lacksAction, REFUSAL_CAUSE.unproven];

/** Calls the step `method` as the request's reader. Returns its products, or undefined where the reader reaches nothing under the parameter
 *  `named`. Throws where the step fails for another reason. */
export async function callAsReader({ getWorld }: TAddressRoutes, method: string, input: Record<string, unknown>, named: string): Promise<unknown> {
	const unreached = (refused: TRefusalCause | undefined): boolean =>
		refused !== undefined && (UNREACHED.includes(refused.cause) || (refused.cause === REFUSAL_CAUSE.invalid && refused.field === named));
	try {
		const calls = StepCalls.of(getWorld(), runSteppers(getWorld()));
		const result = await calls.returned(async () => (await calls.stated(method, input)).result);
		// A read that passed and whose values the reader isn't returned reaches nothing for the reader, as a refused read does.
		if (result.ok) return result.withheld === undefined ? result.products : undefined;
		if (unreached(result.refused)) return undefined;
		throw new Error(`${method}: ${result.errorMessage}`);
	} catch (caught) {
		// The gate throws its refusal of a caller that lacks the step's action, where a step returns its own.
		if (unreached(carriedRefusal(caught).refused)) return undefined;
		throw caught;
	}
}

/** Returns the response `respond` makes in the format of `formats` the request prefers, or the refusal of a request that accepts none of
 *  them. The format is chosen before anything is read, so that refusal states nothing of what the address names. */
export async function inAcceptedFormat(
	routes: TAddressRoutes,
	c: Context,
	formats: readonly TServedFormat[],
	respond: (format: TServedFormat) => Promise<Response>,
): Promise<Response> {
	const accept = c.req.header("accept");
	const format = negotiated(accept, formats);
	c.header("Vary", ADDRESS_VARIES.join(", "));
	if (format !== undefined) return await orFailure(routes, c, () => respond(format));
	return refusalResponse(
		c,
		406,
		notServedAsRefusal(
			String(accept),
			formats.map(({ mediaType }) => mediaType),
		),
	);
}

/** The remedy of a read that failed for a reason its reader isn't sent. */
export const READ_LOG = instructed("request the address again, or ask whoever runs the instance to read the reason in its log");

/** Returns the response `respond` makes, or the statement that the server failed, whose reason is logged rather than sent. */
export async function orFailure({ getWorld }: Pick<TAddressRoutes, "getWorld">, c: Context, respond: () => Promise<Response>): Promise<Response> {
	try {
		return await respond();
	} catch (err) {
		getWorld().eventLogger.error(`${new URL(c.req.url).pathname}: ${errorDetail(err)}`);
		return refusalResponse(c, 500, { error: READ_FAILED_SAID, remedy: READ_LOG, verdict: VERDICT.unknown });
	}
}

/** Returns a refusal in the shape a call's refusal has, which no cache keeps. */
export function refusalResponse(c: Context, status: 400 | 404 | 406 | 416 | 500, refusal: TRpcRefusal): Response {
	c.header(CACHE_FIELD.control, CACHED.unkept);
	return c.json(refusal, status);
}

/** An address that serves its reader nothing: what the response says of it, and the hash that opens what it names, where it names
 *  something a page opens. */
type TUnreached = { said: string; opensAt: string | undefined; baseIri: string | undefined };

/** Returns the response of an address that serves its reader nothing: in HTML the page, which reads what the address names with the key the
 *  reader's browser holds, since a browser doesn't sign the load of a page, and in another format the refusal. */
export function unreachedResponse({ page, pairingPage }: TAddressRoutes, c: Context, { said, opensAt, baseIri }: TUnreached, { mediaType }: TServedFormat): Response {
	if (mediaType === MEDIA_TYPE.html) {
		const pairing = pairingPage === undefined ? undefined : `${rootFrom(c.req.url)}${pairingPage.slice(1)}`;
		c.header(CACHE_FIELD.control, CACHED.unkept);
		return c.html(page(c, opensAt, { title: said, html: noRecordHtml(said, pairing) }), 404);
	}
	const remedy = pairingPage === undefined || baseIri === undefined ? PROVE_KEY : { do: "sign-in" as const, at: `${baseIri}${pairingPage}` };
	return refusalResponse(c, 404, { error: said, remedy, verdict: VERDICT.refuted });
}
