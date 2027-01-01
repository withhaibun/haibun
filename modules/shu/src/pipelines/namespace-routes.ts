/**
 * The routes that serve the haibun namespace of the origin a request names: each term at its own address as Turtle or as a page, each type's shape,
 * the ontology, an index, and the context that signed delegations name. What they state is what the loaded types declare, which every reader may
 * read, so a request states no proof. The `@context` has its own route, which is mounted first.
 */
import type { TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import type { TAddressRoutes } from "./address-reads.js";
import { HTML_TEXT, inAcceptedFormat, mountPublic, orFailure, refusalResponse, type TServedFormat } from "./address-reads.js";
import { assetResponse } from "./served-asset.js";
import { CAVEAT_CONTEXT, CAVEAT_CONTEXT_URL } from "@haibun/core/lib/domains/caveats.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { POLICY_HEADER } from "@haibun/core/lib/domains/page-reach.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { HAIBUN_NS, HAIBUN_NS_PATH, haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { requestBaseIri } from "@haibun/core/lib/request-context.js";
import { namespaceIndexHtml, namespaceTermHtml, SERVED_PAGES } from "@haibun/core/lib/records/derivations/namespace-html.js";
import { rdfText } from "@haibun/core/lib/records/derivations/rdf-text.js";
import { ONTOLOGY_NAME, type TNamespaceDocuments } from "@haibun/core/lib/records/domains/namespace.js";
import { namespaceDocuments } from "@haibun/core/lib/records/pipelines/namespace-documents.js";
import type { Context } from "@haibun/web-server-hono/defs.js";
import { routeParameters } from "@haibun/web-server-hono/domains/transport.js";

/** The route of a term, a shape, a vocabulary of fragments or the ontology. */
export const NAMESPACE_ROUTE = `${HAIBUN_NS_PATH}:name`;
/** The route of the context that signed delegations name. */
export const CAVEAT_CONTEXT_ROUTE = `${HAIBUN_NS_PATH}${CAVEAT_CONTEXT_URL.slice(HAIBUN_NS.length)}`;

/** The refusal of a name the namespace doesn't have. */
export const NO_TERM: TRpcRefusal = {
	error: "This instance's namespace has no term of this name",
	remedy: instructed(`open ${HAIBUN_NS_PATH}, which lists each term`),
	verdict: VERDICT.refuted,
};

// C-DECISION: a term's address serves Turtle where the request prefers no format, as a processor that dereferences a term reads it, and a page to a
// browser, whose Accept header prefers HTML.
const TERM_FORMATS: readonly TServedFormat[] = [{ mediaType: MEDIA_TYPE.turtle }, { mediaType: MEDIA_TYPE.html }];
/** A page of the namespace runs no script and loads nothing. */
const PAGE_POLICY = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** The header a response depends on. */
const VARIES = ["Accept"];

/** Mounts the routes of the namespace on the instance's server. */
export function serveNamespaceRoutes(routes: TAddressRoutes): void {
	const { webserver, bundles, getWorld } = routes;
	type TRespond = (text: string, mediaType: string) => Promise<Response>;
	/** Mounts a route of the namespace, whose handler receives what responds with a text in a format. */
	const mount = (route: string, description: string, handle: (c: Context, respond: TRespond) => Promise<Response>): void =>
		mountPublic(routes, route, description, (c, cached) =>
			handle(c, (text, mediaType) => {
				c.header("X-Content-Type-Options", "nosniff");
				if (mediaType === MEDIA_TYPE.html) c.header(POLICY_HEADER, PAGE_POLICY);
				return assetResponse(c, bundles.derived(text), mediaType === MEDIA_TYPE.html ? HTML_TEXT : mediaType, { cached, varies: VARIES });
			}),
		);
	const documentsFor = (c: Context): Promise<TNamespaceDocuments> => namespaceDocuments(getWorld(), haibunNsForHost(requestBaseIri(c.req.header(), webserver.origins)));
	mount(CAVEAT_CONTEXT_ROUTE, "The JSON-LD @context of a delegation's caveats", (c, respond) => respond(JSON.stringify(CAVEAT_CONTEXT), MEDIA_TYPE.jsonld));
	mount(HAIBUN_NS_PATH, "The terms of the haibun namespace, as a page or as the ontology in Turtle", (c, respond) =>
		inAcceptedFormat(routes, c, TERM_FORMATS, async ({ mediaType }) => {
			const documents = await documentsFor(c);
			return respond(
				mediaType === MEDIA_TYPE.html
					? namespaceIndexHtml(documents, { ...SERVED_PAGES, turtle: ONTOLOGY_NAME })
					: rdfText(documents.ontology, MEDIA_TYPE.turtle, documents.prefixes),
				mediaType,
			);
		}),
	);
	mount(`${HAIBUN_NS_PATH}${ONTOLOGY_NAME}`, "The ontology of the declared types, as Turtle", (c, respond) =>
		orFailure(routes, c, async () => {
			const { ontology, prefixes } = await documentsFor(c);
			return respond(rdfText(ontology, MEDIA_TYPE.turtle, prefixes), MEDIA_TYPE.turtle);
		}),
	);
	mount(NAMESPACE_ROUTE, "A term of the haibun namespace, or a type's SHACL shape, as Turtle or as a page", (c, respond) =>
		inAcceptedFormat(routes, c, TERM_FORMATS, async ({ mediaType }) => {
			const documents = await documentsFor(c);
			const name = routeParameters(NAMESPACE_ROUTE, new URL(c.req.url).pathname)?.name;
			const stated = name === undefined ? undefined : documents.about(name);
			if (name === undefined || stated === undefined) return refusalResponse(c, 404, NO_TERM);
			return respond(mediaType === MEDIA_TYPE.html ? namespaceTermHtml(documents, name, stated, SERVED_PAGES) : rdfText(stated, MEDIA_TYPE.turtle, documents.prefixes), mediaType);
		}),
	);
}
