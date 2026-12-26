import { describe, it, expect } from "vitest";
import { HttpObservations, classifyHttpUrl } from "./http-observations.js";
import { ENDPOINT_CLASS, ENDPOINT_LABEL, HTTP_REQUEST_LABEL, HTTP_CLIENT_LABEL, HTTP_HOST_LABEL } from "../domains/resources.js";
import { activeSitePrincipal } from "../domains/host-id.js";
import { registeredPaths, type IRouteRegistry } from "../actuality/domains/actuality.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TQuad } from "../steps/domains/quad-types.js";
import type { QuadStore } from "../steps/pipelines/quad-store.js";
import { storeDeclaring, TEST_LEVELS } from "../test/declared-types.js";
import { systemClock } from "../actuality/adapters/system-clock.js";

const MOUNTED: IRouteRegistry = {
	mounted: { get: { "/app": "1", "/.well-known/did.json": "1", "/status/:purpose": "1", "/sse": "1" }, post: { "/rpc/:_method": "1", "/reports/check": "1" } },
};
const PATHS = registeredPaths(MOUNTED);
const SITE = "http://localhost:8223";
const OTHER_HOST = "fonts.google.com";

function mockWorld(): { world: TWorld; store: QuadStore } {
	const store = storeDeclaring({ [HTTP_HOST_LABEL]: {} }, TEST_LEVELS);
	const world = {
		runtime: { stepResults: [], keys: {}, servedAt: [SITE] },
		eventLogger: { emit: () => undefined, hasSubscribers: () => false },
		shared: { getStore: () => store },
		clock: systemClock,
	} as unknown as TWorld;
	return { world, store };
}

describe("classifyHttpUrl", () => {
	const classified = (address: string) => classifyHttpUrl(new URL(address, SITE), [SITE], PATHS);

	it("classifies a page's path as route, at the registered route it matches", () => {
		expect(classified("/app")).toEqual({ endpointClass: ENDPOINT_CLASS.route, endpoint: "/app" });
		expect(classified("/status/revocation")).toEqual({ endpointClass: ENDPOINT_CLASS.route, endpoint: "/status/:purpose" });
	});

	it("classifies /rpc and /sse paths as service", () => {
		expect(classified("/rpc/Haibun-showSteps")).toEqual({ endpointClass: ENDPOINT_CLASS.service, endpoint: "/rpc/:_method" });
		expect(classified("/sse")).toEqual({ endpointClass: ENDPOINT_CLASS.service, endpoint: "/sse" });
	});

	it("states no endpoint for a path of this site that no route matches", () => {
		expect(classified("/css2")).toEqual({ endpointClass: ENDPOINT_CLASS.route, endpoint: undefined });
	});

	it.each(["/app", "/rpc/Haibun-showSteps", "/sse", "/css2"])("classifies %s at another origin as external, whether or not this site serves the path", (path) => {
		for (const origin of [`https://${OTHER_HOST}`, "http://localhost:8224", "https://localhost:8223"])
			expect(classified(`${origin}${path}`)).toEqual({ endpointClass: ENDPOINT_CLASS.external });
	});
});

describe("HttpObservations.record: one connected network-interaction record per request", () => {
	const propOf = (quads: TQuad[], subject: string, predicate: string) => quads.find((q) => q.subject === subject && q.predicate === predicate);

	it("a received route request reads client → the registered Endpoint, which isPartOf the site's host", async () => {
		const { world, store } = mockWorld();
		await new HttpObservations(world, PATHS).record({ url: `${SITE}/.well-known/did.json`, status: 200, durationMs: 5, method: "GET" }, "client");
		const req = await store.query({ namedGraph: HTTP_REQUEST_LABEL });
		const id = "GET /.well-known/did.json";
		expect(propOf(req, id, "method")?.object).toBe("GET");
		expect(propOf(req, id, "performedBy")?.object).toBe("client"); // the browser made the call…
		expect(propOf(req, id, "target")?.object).toBe("/.well-known/did.json"); // …to the registered endpoint
		expect(propOf(req, id, "target")?.objectType).toBe(ENDPOINT_LABEL); // an EDGE to the existing Endpoint vertex
		const client = await store.query({ namedGraph: HTTP_CLIENT_LABEL });
		expect(propOf(client, "client", "name")?.object).toBe("Client"); // the client lifeline is its own node
		// the endpoint links to the site's host, closing the chain client → request → endpoint → site
		const ep = await store.query({ subject: "/.well-known/did.json", predicate: "isPartOf", namedGraph: ENDPOINT_LABEL });
		expect(ep[0]?.object).toBe(activeSitePrincipal(world));
		expect(ep[0]?.objectType).toBe(HTTP_HOST_LABEL);
	});

	it("a browser request to an external host reads client → host, the host its own node", async () => {
		const { world, store } = mockWorld();
		await new HttpObservations(world, PATHS).record({ url: "http://fonts.google.com/css2", status: 200, durationMs: 100, method: "GET" }, "client");
		const req = await store.query({ namedGraph: HTTP_REQUEST_LABEL });
		const id = "GET http://fonts.google.com/css2";
		expect(propOf(req, id, "endpointClass")?.object).toBe(ENDPOINT_CLASS.external);
		expect(propOf(req, id, "performedBy")?.object).toBe("client");
		expect(propOf(req, id, "target")?.object).toBe("fonts.google.com");
		expect(propOf(req, id, "target")?.objectType).toBe(HTTP_HOST_LABEL);
		const hosts = await store.query({ namedGraph: HTTP_HOST_LABEL });
		expect(propOf(hosts, "fonts.google.com", "name")?.object).toBe("fonts.google.com");
	});

	it.each(["/app", "/rpc/Haibun-showSteps"])("a request for %s of another host reads client → that host, apart from this site's own request for the path", async (path) => {
		const { world, store } = mockWorld();
		const observed = new HttpObservations(world, PATHS);
		for (const origin of [`https://${OTHER_HOST}`, SITE]) await observed.record({ url: `${origin}${path}`, status: 200, durationMs: 1, method: "GET" }, "client");
		const hosts = await store.query({ namedGraph: HTTP_HOST_LABEL });
		expect(propOf(hosts, OTHER_HOST, "requestCount")?.object, "the other host counts the request it received").toBe(1);
		expect(propOf(hosts, activeSitePrincipal(world), "requestCount")?.object, "and this site counts its own alone").toBe(1);
		const req = await store.query({ namedGraph: HTTP_REQUEST_LABEL });
		expect(propOf(req, `GET https://${OTHER_HOST}${path}`, "target")).toMatchObject({ object: OTHER_HOST, objectType: HTTP_HOST_LABEL });
		expect(propOf(req, `GET ${path}`, "target")?.objectType).toBe(ENDPOINT_LABEL);
	});

	it("a request for a path of this site that no route matches reads client → the site's own host", async () => {
		const { world, store } = mockWorld();
		await new HttpObservations(world, PATHS).record({ url: `${SITE}/favicon.ico`, status: 404, durationMs: 1, method: "GET" }, "client");
		expect(propOf(await store.query({ namedGraph: HTTP_REQUEST_LABEL }), "GET /favicon.ico", "target")).toMatchObject({
			object: activeSitePrincipal(world),
			objectType: HTTP_HOST_LABEL,
		});
	});

	it("an RPC/service call reads client → its /rpc Endpoint, classed service", async () => {
		const { world, store } = mockWorld();
		await new HttpObservations(world, PATHS).record({ url: `${SITE}/rpc/Haibun-showSteps`, status: 200, durationMs: 30, method: "POST" }, "client");
		const req = await store.query({ namedGraph: HTTP_REQUEST_LABEL });
		const id = "POST /rpc/Haibun-showSteps";
		expect(propOf(req, id, "endpointClass")?.object).toBe(ENDPOINT_CLASS.service);
		expect(propOf(req, id, "target")?.object).toBe("/rpc/:_method"); // the parameterized registered endpoint
		expect(propOf(req, id, "target")?.objectType).toBe(ENDPOINT_LABEL);
	});

	it("an outbound (site-originated) request reads site → host; undici observations omit duration", async () => {
		const { world, store } = mockWorld();
		await new HttpObservations(world, new Set()).record({ url: "http://api.example.com/v1", status: 200, method: "GET" }, "site");
		const req = await store.query({ namedGraph: HTTP_REQUEST_LABEL });
		const id = "GET http://api.example.com/v1";
		expect(propOf(req, id, "performedBy")?.object).toBe(activeSitePrincipal(world)); // the site made this call…
		expect(propOf(req, id, "performedBy")?.objectType).toBe(HTTP_HOST_LABEL); // …as its host node…
		expect(propOf(req, id, "target")?.object).toBe("api.example.com"); // …to an external host
		expect(propOf(req, id, "durationMs")).toBeUndefined(); // the record doesn't have a duration field when unknown
	});

	it("a host's requestCount rolls up from the requests that reached it: it doesn't track hosts separately", async () => {
		const { world, store } = mockWorld();
		await new HttpObservations(world, PATHS).record({ url: "http://fonts.google.com/a", status: 200, durationMs: 1, method: "GET" }, "client");
		await new HttpObservations(world, PATHS).record({ url: "http://fonts.google.com/b", status: 200, durationMs: 1, method: "GET" }, "client");
		await new HttpObservations(world, PATHS).record({ url: `${SITE}/app`, status: 200, durationMs: 1, method: "GET" }, "client");
		const hosts = await store.query({ namedGraph: HTTP_HOST_LABEL });
		expect(propOf(hosts, "fonts.google.com", "requestCount")?.object).toBe(2);
		expect(propOf(hosts, activeSitePrincipal(world), "requestCount")?.object).toBe(1); // the site's own host counts requests it served
	});
});
