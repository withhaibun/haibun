/**
 * The web server's domain: the port it serves on where a configuration doesn't state one, the endpoint each mounted route
 * is recorded as, the ports this process listens on, and what holding authority over the server means. It also states the
 * runtime key that holds the server, the route types, a route's path parameter, the most a request's headers and its body hold, the
 * loopback addresses, the origins a server is reached at and the hosts it serves, and the headers of a request that
 * presents authority.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { namedByItself } from "@haibun/core/lib/domains/record-identity.js";
import * as z from "zod";
import type { Context } from "hono";
import { Access, ENDPOINT_CLASS, ENDPOINT_LABEL, HTTP_HOST_LABEL, LinkRelations, PersistedVertexSchema, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { fromJsonText } from "@haibun/core/lib/domains/json-text.js";
import { PAGE_ORIGINS_OPTION } from "@haibun/core/lib/domains/page-reach.js";
import { MODULE_OPTION_PREFIX, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import { PRESENTED_ASSERTION_HEADER, SIGNATURE_HEADER } from "@haibun/core/lib/domains/signature-header.js";
import { isDev, PRODUCTION } from "@haibun/core/lib/domains/dev-mode.js";
import { namedOrigin } from "@haibun/core/lib/request-context.js";
import { withSelfPorts } from "@haibun/core/lib/domains/self-port.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { requiredModuleOption } from "@haibun/core/lib/held-module-options.js";
import { AS_SERVICE } from "@haibun/core/lib/domains/vocabularies.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The refusal for an entry of ORIGINS, or of the option whose value `holds` states, that isn't an http or https origin, naming the entry. */
export const notAnOriginRefusal = (entry: string, holds = ORIGINS_HOLD): string => `"${entry}" isn't an origin. ${holds}.`;

/** The port the web server listens on where its PORT option isn't set. */
export const DEFAULT_PORT = 8123;

/** The name of the web server's stepper, which prefixes its options. */
export const WEB_SERVER_STEPPER = "WebServerStepper";
/** The web server's PORT option, which a stepper that shares the server's port reads. */
export const WEB_SERVER_PORT_OPTION = `${MODULE_OPTION_PREFIX}${WEB_SERVER_STEPPER.toUpperCase()}_PORT`;
/** The web server's ORIGINS option: each address the server is reached at, with its scheme, comma-separated. */
export const WEB_SERVER_ORIGINS_OPTION = `${MODULE_OPTION_PREFIX}${WEB_SERVER_STEPPER.toUpperCase()}_ORIGINS`;
/** The web server's CACHES option: the address at which each shared cache in front of the server takes drops, comma-separated. */
export const WEB_SERVER_CACHES_OPTION = `${MODULE_OPTION_PREFIX}${WEB_SERVER_STEPPER.toUpperCase()}_CACHES`;
/** What a visitor without an identity can read on a site: no record, or its unrestricted records. */
export const VISITORS_READ = { none: "none", unrestricted: Access.unrestricted } as const;
const VisitorsReadSchema = z.enum(VISITORS_READ);
export type TVisitorsRead = z.output<typeof VisitorsReadSchema>;
/** The domain of what a visitor without an identity can read. */
export const DOMAIN_VISITORS_READ = "visitors-read";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_VISITORS_READ]: TVisitorsRead;
	}
}
export const visitorsReadDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [DOMAIN_VISITORS_READ],
	schema: VisitorsReadSchema,
	descriptionMedia: MEDIA_TYPE.markdown,
	description: `What a visitor without an identity can read: \`${VISITORS_READ.none}\`, or the \`${VISITORS_READ.unrestricted}\` records.`,
});
/** The words of the step that states what visitors read, before the value. */
export const VISITORS_CAN_READ = "visitors without an identity can read";
/** The line by which a site's owner states what visitors read. */
export const visitorsCanRead = (reads: TVisitorsRead): string => `${VISITORS_CAN_READ} "${reads}"`;

/** The origin of the web server at the port the group's config states, on loopback, so a feature's browser reaches the server the
 *  feature serves and a proxy that fronts a deployment on the same host isn't involved. Read as a feature loads; throws where the config doesn't state one. */
export const configuredServiceHost = (): string => localOrigin(Number(requiredModuleOption(WEB_SERVER_PORT_OPTION)));

/** What the ORIGINS option holds, and an example, which each refusal of its value states. */
export const ORIGINS_HOLD = `Set ${WEB_SERVER_ORIGINS_OPTION} to each address the server is reached at, with its scheme, separated by commas, such as https://example.org or http://localhost:8123`;

/** What the PAGE_ORIGINS option holds, and an example, which each refusal of its value states. */
export const PAGE_ORIGINS_HOLD = `Set ${PAGE_ORIGINS_OPTION} to each other origin a page of this server may read from, separated by commas, such as https://tiles.example.org`;

/** What the CACHES option holds, and an example, which each refusal of its value states. */
export const CACHES_HOLD = `Set ${WEB_SERVER_CACHES_OPTION} to the address at which each shared cache in front of this server takes drops, separated by commas, such as http://cache:8081`;

/** Returns the port the web server listens on, as `moduleOptions` state it, or `DEFAULT_PORT` where its PORT option isn't set. */
export function statedPort(moduleOptions: Record<string, string | undefined>): number {
	const stated = moduleOptions[WEB_SERVER_PORT_OPTION];
	const port = stated === undefined ? DEFAULT_PORT : Number(stated);
	if (!Number.isInteger(port) || port <= 0) throw new Error(`${WEB_SERVER_PORT_OPTION} "${stated}" must be a positive integer`);
	return port;
}

/** Returns the origins the web server's ORIGINS option states in `moduleOptions`, each `self` port resolved against its PORT. Returns an
 *  empty list where the option isn't set. */
export const statedOrigins = (moduleOptions: Record<string, string | undefined>): string[] => {
	const stated = moduleOptions[WEB_SERVER_ORIGINS_OPTION];
	return stated === undefined ? [] : originList(stated, statedPort(moduleOptions));
};

/** Returns the origins the web server's PAGE_ORIGINS option states in `moduleOptions`, each `self` port resolved against its PORT. Returns an
 *  empty list where the option isn't set. */
export const statedPageOrigins = (moduleOptions: Record<string, string | undefined>): string[] =>
	originList(moduleOptions[PAGE_ORIGINS_OPTION] ?? "", statedPort(moduleOptions), PAGE_ORIGINS_HOLD);

/** Returns the addresses the web server's CACHES option states in `moduleOptions`, or an empty list where the option isn't set. */
export const statedCaches = (moduleOptions: Record<string, string | undefined>): string[] =>
	originList(moduleOptions[WEB_SERVER_CACHES_OPTION] ?? "", statedPort(moduleOptions), CACHES_HOLD);

/** Returns the origins the web server is reached at: those its ORIGINS option states in `moduleOptions`, or its own local origin where the
 *  option isn't set. The instance's records have their addresses under the first one. */
export function servedOrigins(moduleOptions: Record<string, string | undefined>): [string, ...string[]] {
	const [first, ...others] = statedOrigins(moduleOptions);
	return first === undefined ? [localOrigin(statedPort(moduleOptions))] : [first, ...others];
}

/** One host and its port. A URL's host may also hold a character a list or a policy reads as its own syntax, such as `;` or `*`. */
const HOST_AND_PORT = /^(?:[\w.-]+|\[[\da-f:.]+\])(?::\d+)?$/;

/** The origins the value of ORIGINS names, or of another option whose value `holds` states, each `:self` or `:self+<offset>` port resolved
 *  against `selfPort`, the web server's own port. Throws, naming the entry, where an entry isn't an http or https origin. */
export function originList(input: string, selfPort: number, holds = ORIGINS_HOLD): string[] {
	return input
		.split(",")
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0)
		.map((entry) => {
			const resolved = withSelfPorts(entry, selfPort);
			const url = URL.canParse(resolved) ? new URL(resolved) : undefined;
			if (!url || !["http:", "https:"].includes(url.protocol) || url.origin !== resolved.replace(/\/$/, "") || !HOST_AND_PORT.test(url.host))
				throw new Error(notAnOriginRefusal(entry, holds));
			return url.origin;
		});
}

/** The parse of the option `name`, whose value lists the origins `holds` states. The PORT option isn't read yet, so the default port resolves each
 *  `self` port. */
export const originsParsed = (name: string, holds: string) => (input: string) => {
	try {
		originList(input, DEFAULT_PORT, holds);
		return { result: input };
	} catch (e) {
		return { parseError: `${name}: ${errorDetail(e)}` };
	}
};

/** The refusal to start a server in production that doesn't name its origins. */
export const ORIGINS_REQUIRED = `${WEB_SERVER_ORIGINS_OPTION} isn't set. In production (NODE_ENV=${PRODUCTION}) a server only serves requests addressed to the hosts listed in it. ${ORIGINS_HOLD}.`;

/** The host a request is addressed to, without its port, or undefined where its `Host` header is absent or doesn't parse. */
const addressedHost = (host: string | undefined): string | undefined => (host && URL.canParse(`http://${host}`) ? new URL(`http://${host}`).hostname : undefined);

/**
 * Whether a server reached at `origins` serves a request addressed to `host` that `fromThisMachine` states came from this machine
 * or not: the host of one of its origins, or, in development, a loopback name on a request from this machine. A page another site
 * serves can rebind its own name to this machine's address, and its requests then reach the server as same-origin requests
 * addressed to that name, so the name a request is addressed to shows whether it was sent for this server. Another host names
 * whatever host it likes, so a loopback name that isn't the host of an origin counts only where the connection's own address is loopback. An
 * origin that states a loopback name, such as the address of a published container's port, admits that name from every machine.
 */
export function admitsHost(origins: readonly string[], host: string | undefined, fromThisMachine: boolean): boolean {
	if (namedOrigin(origins, host) !== undefined) return true;
	const addressed = addressedHost(host);
	return isDev() && fromThisMachine && addressed !== undefined && isLoopback(addressed);
}

/** Whether a page at `origin` may call a server reached at `origins` across origins: one of its origins, or, in
 *  development, a page at a loopback address. */
export const admitsOrigin = (origins: readonly string[], origin: string): boolean =>
	origins.includes(origin) || (isDev() && URL.canParse(origin) && isLoopback(new URL(origin).hostname));

/** The refusal of a request addressed to a host the server doesn't serve, naming the hosts it serves and the remedy. */
export function misdirected(origins: readonly string[], host: string | undefined): string {
	const served = [...(isDev() ? ["localhost, 127.0.0.1 or [::1] from this machine"] : []), ...origins.map((origin) => new URL(origin).host)];
	const addressed = host === undefined ? "an unnamed host" : host;
	return `This server only serves requests addressed to ${served.join(", ")}, and this request is addressed to ${addressed}. Open it at one of those addresses, or add this address to ${WEB_SERVER_ORIGINS_OPTION}.`;
}

/** Whose reads a route's handler makes: every reader's (`public`), those of the reader who sent the request, as the request's proof states them and every reader's beside them (`proved`), or what
 *  that reader may call a step for: what the proof states, or else what the deployment allows without a delegation (`called`). */
// C-DECISION: an address names one record, and whoever has the address of an unrestricted record reads it. A list names each record there is, so it is read as a call of its step is, and a deployment that
// allows no read without a delegation lists nothing to a visitor.
export const ROUTE_READS = { public: Access.unrestricted, proved: "proved", called: "called" } as const;
export type TRouteReads = (typeof ROUTE_READS)[keyof typeof ROUTE_READS];

/** The record a mounted route is persisted as, so an observed HTTP request can edge to the endpoint it reached.
 *  `endpointClass` distinguishes a page route from service plumbing (/rpc, /sse). */
const EndpointSchema = PersistedVertexSchema.extend({
	url: z.string(),
	method: z.string(),
	description: z.string(),
	endpointClass: z.enum([ENDPOINT_CLASS.route, ENDPOINT_CLASS.service]).optional(),
	/** Whose reads the route's handler makes, where it reads records: every reader's, or those of the reader who sent the request. */
	reads: z.enum([ROUTE_READS.public, ROUTE_READS.proved]).optional(),
	/** The component whose delegation a route of a component runs under. */
	component: z.string().optional(),
	generatedAtTime: z.coerce.date(),
});
const DOMAIN_ENDPOINT = "haibun-endpoint";

/** What holding authority over this instance's web server means: ending the process that serves it. */
export const WEB_SERVER_CAPABILITIES = { stop: "WebServer:stop" } as const;

/**
 * The refusal of a call that requests a read where its step doesn't declare itself one. Actuality holds a call to the
 * step's own declaration, so a reading isn't recorded as something actuality did. It is checked after the gate, so only
 * a call its caller may make is refused this way, on every transport.
 */
export const notARead = (method: string): TRpcRefusal => ({
	error: `${method} was called as a read, but its step isn't declared as one. A step is a read only when its contract declares no writes and no action type other than ReadAction.`,
	remedy: instructed(`call ${method} as an action`),
	verdict: VERDICT.unknown,
});

/** The runtime key that holds the web server of the feature in progress. */
export const WEBSERVER = "webserver";

/** The actions every caller may take without a delegation now, by the server that `runtime` holds: none where it holds no server, which no caller reaches. */
export const allowedToEveryCaller = (runtime: Readonly<Record<string, unknown>>): readonly string[] =>
	(runtime[WEBSERVER] as { allowedWithoutDelegation: readonly string[] } | undefined)?.allowedWithoutDelegation ?? [];

export const RouteTypeSchema = z.enum(["get", "post", "put", "delete", "head", "options"]);
export type TRouteTypes = z.infer<typeof RouteTypeSchema>;
export const ROUTE_TYPES = RouteTypeSchema.options;
/** Each route type by its name, as a route's mount names it. */
export const ROUTE = RouteTypeSchema.enum;

/** A path parameter the route's pattern names, which every request the route matched holds. */
export function pathParam(c: Context, name: string): string {
	const value = c.req.param(name);
	if (value === undefined) throw new Error(`the route that matched ${c.req.path} has no path parameter named ${name}`);
	return value;
}

/** The type of the record that persists each mounted route, which an observed HTTP request edges toward. */
export const EndpointLabels = { Endpoint: ENDPOINT_LABEL } as const;

/** The most the headers of a request, its address among them, may hold. */
export const REQUEST_HEADERS_LIMIT_BYTES = 16 * 1024;
/** What a request with larger headers is told, and what the log states of it. The server refuses such a request before it reads who sent it. */
export const HEADERS_TOO_LARGE_SAID = `This request's headers hold more than the ${REQUEST_HEADERS_LIMIT_BYTES} bytes this server reads, so it wasn't served. A browser sends every cookie it holds for a host to each of the host's ports. Remove the cookies it holds for this host, then load the page again.`;
/** The status line's code and reason, and the text, of the response to a request the HTTP parser refused for `code`, the error's code. */
export function unreadRequest(code: string | undefined): { status: string; said: string } {
	if (code === "HPE_HEADER_OVERFLOW") return { status: "431 Request Header Fields Too Large", said: HEADERS_TOO_LARGE_SAID };
	if (code === "ERR_HTTP_REQUEST_TIMEOUT") return { status: "408 Request Timeout", said: "This request didn't arrive whole in time, so it wasn't served. Send it again." };
	return { status: "400 Bad Request", said: "This request isn't valid HTTP, so it wasn't served." };
}
/** The most a request's body may hold, which the server refuses before it reads more: a file a person keeps travels as a
 *  data address inside a call, so the limit is set by the files a deployment keeps, not by a step's arguments. */
export const REQUEST_BODY_LIMIT_BYTES = 64 * 1024 * 1024;
/** The most the body of a request may hold before a proof in its headers verifies. Such a request carries a call's envelope alone, since a file
 *  travels in a call that proves its caller, so an unproved caller can't hold the server reading a large body before it is refused. */
export const UNPROVED_BODY_LIMIT_BYTES = 64 * 1024;

/** Whether a host name or address is this machine's loopback. */
export const isLoopback = (host: string): boolean => host === "localhost" || host === "::1" || host === "[::1]" || IPV4_LOOPBACK.test(host);
/** An IPv4 address within 127.0.0.0/8, written as such or mapped into IPv6, as a dual-stack socket states its peer. */
const IPV4_LOOPBACK = /^(::ffff:)?127(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/** Whether `url` addresses the server that listens on `server.port` and is reached at `server.origins`: its origin is one of those
 *  origins, or its host is a loopback address and its port is the server's port. A URL that doesn't parse, or a loopback URL that
 *  omits its port, isn't read as addressing the server. */
// U-DECISION: a loopback address at the server's port addresses the server whatever loopback name it uses, so 127.0.0.1 and localhost are
// one server; a URL that omits its port isn't read as addressing it, so a URL without a port is treated as another host.
export function addressesServer(url: string, server: { origins: readonly string[]; port: number }): boolean {
	if (!URL.canParse(url)) return false;
	const { origin, hostname, port } = new URL(url);
	return server.origins.includes(origin) || (isLoopback(hostname) && port === String(server.port));
}

/** The header a caller presenting proven authority carries, rather than a secret to be looked up. */
export const PRESENTED_AUTHORITY_HEADER = "capability-invocation";

export { PRESENTED_ASSERTION_HEADER };

/** The headers a request presenting authority carries: its signature, the capability it invokes, its body's digest, and a person's assertion
 *  of the request. */
export const PRESENTED_REQUEST_HEADERS = [SIGNATURE_HEADER, PRESENTED_AUTHORITY_HEADER, "digest", PRESENTED_ASSERTION_HEADER] as const;

/** The Endpoint type: a route the web server registers, part of the host that serves it. */
export const endpointDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "endpoint", plural: "endpoints" },
	selectors: [DOMAIN_ENDPOINT],
	schema: fromJsonText(EndpointSchema),
	description: "An HTTP route registered on the web server",
	topology: {
		persistedAs: ENDPOINT_LABEL,
		identity: namedByItself("url"),
		accessLevel: Access.confidential,
		type: AS_SERVICE,
		instrumentation: true,
		// Serving and observing requests register routes while any step is in progress, so an endpoint's fields aren't
		// changes a step's contract lists.
		observesActuality: true,
		id: "url",
		properties: {
			url: LinkRelations.IDENTIFIER.rel,
			method: LinkRelations.TAG.rel,
			description: LinkRelations.NAME.rel,
			endpointClass: LinkRelations.TAG.rel,
			reads: LinkRelations.TAG.rel,
			component: LinkRelations.TAG.rel,
		},
		// An endpoint is part of the host that serves it, which a request observed reaching it names, so the edge records what
		// actuality did.
		edges: { isPartOf: { rel: LinkRelations.PART_OF.rel, range: HTTP_HOST_LABEL, observesActuality: true } },
		// url is the endpoint's identity: the natural lookup filter (strings are queryable only by manual opt-in).
		sortColumns: { url: "TEXT" },
	},
});

/** The address that states whether the instance can serve, for a supervisor and a proxy. It asks for no sign-in. */
export const HEALTH_ROUTE = "/health";
