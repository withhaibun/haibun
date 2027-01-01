import { currentVersion } from "@haibun/core/lib/adapters/current-version.js";
import { PAGE_ACTUALITY, SERVED_SETTINGS, servedWith } from "./test/setup.js";
import { HYDRATION_ID, SHU_TAG, SHU_VIEW_TITLE } from "./domains/elements.js";
import { CONTEXT_DOCUMENT, contextDocumentAddress, haibunNsForHost } from "@haibun/core/lib/domains/resources.js";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import * as z from "zod";
import { pairingAddress } from "./domains/pairing-address.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { LinkRelations, noteDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_STRING, registerDomains } from "@haibun/core/lib/domains/domains.js";
import { Origin } from "@haibun/core/lib/domains/protocol.js";
import { POLICY_HEADER } from "@haibun/core/lib/domains/page-reach.js";
import { GUIDE_POLICY } from "./derivations/guide-html.js";
import { GUIDE_ROUTE } from "./domains/guide.js";
import ShuStepper, { MOUNT_PATH_LEADING_SLASH, VIEW_READS_NO_RECORD, VIEW_UNDECLARED, viewUndeclaredSaid } from "./shu-stepper.js";
import { COLUMN_PARAM, GRAPH_ABOUT, GRAPH_PARAM, INITIAL_ROUTE, SCENE_PARAM, type TRouteParam, type TRoutePatch } from "./page/domains/route.js";
import { malformedCause, statedBy, statedByQuery } from "./page/derivations/address.js";
import { paneHref } from "./page/derivations/pane-kinds.js";
import { unreadSaid, VIEW_ADDRESS_FIELD, VIEW_ADDRESS_ISSUE } from "./pipelines/view-address.js";
import { DOMAIN_VIEW_ADDRESS, ViewLinkSchema } from "./domains/view-link.js";
import { VIEW } from "./page/graph/domains/views.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { buildSpaHtml } from "./derivations/page-html.js";
import { mayFrame } from "./derivations/content-security-policy.js";
import { EMBEDDER_ORIGIN_OPTION, PAGE_ASSETS, PAGE_BUNDLE_JS, PAGE_BUNDLE_JS_RELATIVE } from "./domains/serving.js";
import { gunzipSync } from "node:zlib";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

/** A value an address states for each parameter a view declares, other than the value an address leaves out. */
const SAMPLES: Partial<Record<TRouteParam, string>> = {
	[SCENE_PARAM]: "a-scene",
	[GRAPH_PARAM.LAYOUT]: VIEW.td,
	[GRAPH_PARAM.TYPES]: "Note",
	[GRAPH_PARAM.QUERIES]: "Note:published",
	[GRAPH_PARAM.FOCUS]: "Note:n1",
	[GRAPH_PARAM.ABOUT]: GRAPH_ABOUT.readers,
	at: "2026-01-01T00:00:00Z",
	span: "1h",
	by: Object.values(WINDOW_BY).find((by) => by !== INITIAL_ROUTE.by),
	basis: Object.values(TIME_BASIS).find((basis) => basis !== INITIAL_ROUTE.basis),
};
/** Returns the sample of the parameter `name`. A parameter a view declares without a sample here fails the test that reads it. */
function sampleOf(name: string): string {
	const sample = SAMPLES[name as TRouteParam];
	if (sample === undefined) throw new Error(`a view declares the parameter ${name}, which this test states no value for`);
	return sample;
}

/** A page's script nonce, as a test states one. */
const NONCE = "a-test-nonce";

/** A route added to a web server: its method, its path, and how it is described and handled. */
type TAddRoute = Mock<(type: string, path: string, ...rest: unknown[]) => void>;

/** A web server as the stepper reaches it: each route added through `addRoute`, and a route already added left as it is. */
const fakeServer = (addRoute: TAddRoute, allowedWithoutDelegation: string[]) => ({
	addRoute,
	addRouteIfAbsent: (type: string, path: string, ...rest: unknown[]) => {
		if (!addRoute.mock.calls.some(([, added]) => added === path)) addRoute(type, path, ...rest);
	},
	mounted: { get: {} },
	allowedWithoutDelegation,
	origins: [],
});

/** What the server refuses a second mount at one path with. */
const ALREADY_MOUNTED = "already mounted";

/** The request for an address of the page. */
const REQUEST = { url: "https://site.test/spa" };

describe("the app a deployment serves", () => {
	let stepper: ShuStepper;
	let world: TWorld;
	let addRoute: TAddRoute;

	beforeEach(async () => {
		stepper = new ShuStepper();
		const mounted = new Set<string>();
		addRoute = vi.fn((_type: string, path: string, ..._rest: unknown[]) => {
			if (mounted.has(path)) throw new Error(ALREADY_MOUNTED);
			mounted.add(path);
		});
		world = getDefaultWorld();
		world.runtime[WEBSERVER] = fakeServer(addRoute, [`Read:${Access.unrestricted}`]);
		await stepper.setWorld(world, []);
	});

	it("rejects invalid mount paths", async () => {
		const result = await stepper.steps.serveShuApp.action({ path: "spa" });
		expect(result.ok).toBe(false);
		if (result.ok) throw new Error("expected invalid mount path to fail");
		expect(result.errorMessage).toContain(MOUNT_PATH_LEADING_SLASH);
		expect(addRoute).not.toHaveBeenCalled();
	});

	it("throws on duplicate mount at same path", async () => {
		const first = await stepper.steps.serveShuApp.action({ path: "/spa" });
		expect(first.ok).toBe(true);
		expect(() => stepper.steps.serveShuApp.action({ path: "/spa" })).toThrow(ALREADY_MOUNTED);
	});

	it("serves a page with the address it opens at, where its server states one", () => {
		const OPENS_AT = "#?col=shu-monitor-column";
		const servedAt = (path: string): string => {
			const route = addRoute.mock.calls.find(([, at]) => at === path);
			if (!route) throw new Error(`the stepper didn't add a route at ${path}`);
			return (route[3] as (c: unknown) => string)({ req: REQUEST, header: () => undefined, html: (body: string) => body });
		};
		const server = world.runtime[WEBSERVER] as Parameters<ShuStepper["serveApp"]>[0];
		stepper.serveApp(server, "/monitor", OPENS_AT);
		stepper.serveApp(server, "/spa");
		expect(servedAt("/monitor")).toContain(`"viewHash":"${OPENS_AT}"`);
		expect(servedAt("/spa"), "a page served without one opens as its reader or actuality arranges").not.toContain('"viewHash"');
	});

	it("serves the guide that explains the page's phrases beside every page, under a policy that runs no script", () => {
		stepper.serveApp(world.runtime[WEBSERVER] as Parameters<ShuStepper["serveApp"]>[0], "/spa");
		const serve = addRoute.mock.calls.find(([, at]) => at === GUIDE_ROUTE)?.[3] as (c: unknown) => unknown;
		const headers = new Map<string, string>();
		serve({ req: { ...REQUEST, header: () => undefined }, header: (name: string, value: string) => headers.set(name, value), body: () => undefined });
		expect(headers.get(POLICY_HEADER)).toBe(GUIDE_POLICY);
		expect(GUIDE_POLICY).toContain("default-src 'none'");
		expect(GUIDE_POLICY).not.toContain("script-src");
	});

	it("sends the page what the deployment allows without a delegation, and whether a delegation verifies here, as each page is served", async () => {
		await stepper.steps.serveShuApp.action({ path: "/spa" });
		const serve = addRoute.mock.calls.find(([, path]) => path === "/spa")?.[3] as (c: unknown) => string;
		const served = () => serve({ req: REQUEST, header: () => undefined, html: (body: string) => body });
		expect(served()).toContain(`"allowedWithoutDelegation":["Read:${Access.unrestricted}"],"verifiesDelegations":false`);
		expect(served(), "and the build its code is from, so a deployment serving an old page is recognized").toMatch(
			new RegExp(`"build":\\{"version":"${currentVersion}","builtAt":"\\d{4}-\\d{2}-\\d{2}T`),
		);
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: false as const, error: "the stand-in refuses every proof" }) }));
		world.runtime.keys[AUTHORITY_KEY] = authority;
		expect(served(), "a verifier registered after the app was served").toContain('"verifiesDelegations":true');
	});

	it("serves the JSON-LD context of the domains as they stand, under an ETag of its content, so an unchanged context is 304", async () => {
		await stepper.steps.serveShuApp.action({ path: "/spa" });
		const route = addRoute.mock.calls.find(([, path]) => path === CONTEXT_DOCUMENT.wellKnown);
		if (!route) throw new Error("the stepper didn't serve the JSON-LD context");
		// A record served to that host states this address as its `@context`, so the route below is where its reader reads it.
		expect(
			addRoute.mock.calls.map(([, path]) => path),
			"the address a record states is a route this server serves",
		).toContain(new URL(contextDocumentAddress(haibunNsForHost("https://site.test"))).pathname);
		/** One request of the context, revalidating `etag` where it states one: the response's status, headers and body. */
		const request = async (etag?: string) => {
			const headers: Record<string, string> = {};
			const asked: Record<string, string> = { host: "site.test", ...(etag === undefined ? {} : { "if-none-match": etag }) };
			const req = { header: (name?: string) => (name === undefined ? asked : asked[name]) };
			const body = (content: unknown, status?: number) => ({ status: status === undefined ? 200 : status, content: typeof content === "string" ? content : "" });
			const { status, content } = await (route[3] as (c: unknown) => Promise<{ status: number; content: string }>)({
				req,
				header: (name: string, value: string) => (headers[name] = value),
				body,
			});
			return { status, headers, content };
		};
		const first = await request();
		expect(first.status).toBe(200);
		expect(first.headers["Cache-Control"], "a page revalidates it").toBe("no-cache");
		expect(first.content).not.toContain("exv:Declared");
		const tag = first.headers.ETag;
		expect(tag, "a strong ETag of its content's hash").toMatch(/^"[0-9a-f]{64}"$/);
		expect(await request(tag), "an unchanged context isn't sent again").toMatchObject({ status: 304, content: "" });
		world.domains = {
			...world.domains,
			declared: {
				topology: { persistedAs: "Declared", type: "exv:Declared", id: "id", namespaces: { exv: "https://vocab.example/ns#" }, properties: { id: LinkRelations.IDENTIFIER.rel } },
				schema: z.object({ id: z.string() }),
			},
		} as unknown as TWorld["domains"];
		const changed = await request(tag);
		expect(changed.status, "a type declared after the app was served changes the context, and its tag").toBe(200);
		expect(changed.content).toContain("exv:Declared");
		expect(changed.headers.ETag).not.toBe(tag);
	});

	it("lets only this site frame the page, and the embedding page's origin where the deployment names one", async () => {
		const EMBEDDER = "chrome-extension://abcdefghijklmnop";
		const headersOf = async (options: Record<string, string>) => {
			const served = new ShuStepper();
			const w = getDefaultWorld();
			w.moduleOptions = { ...w.moduleOptions, ...options };
			const routes: TAddRoute = vi.fn();
			w.runtime[WEBSERVER] = fakeServer(routes, []);
			await served.setWorld(w, []);
			await served.steps.serveShuApp.action({ path: "/spa" });
			const serve = routes.mock.calls.find(([, path]) => path === "/spa")?.[3] as (c: unknown) => string;
			const headers: Record<string, string> = {};
			const page = serve({ req: REQUEST, header: (name: string, value: string) => (headers[name] = value), html: (body: string) => body });
			return { headers, page };
		};
		const own = (await headersOf({})).headers["Content-Security-Policy"];
		expect(own).toMatch(/^frame-ancestors 'self'; script-src /);
		expect(mayFrame(own ?? null, EMBEDDER), "a page that embeds shu reads that it may not").toBe(false);
		const embedded = await headersOf({ [getStepperOptionName(ShuStepper, "EMBEDDER_ORIGIN")]: EMBEDDER });
		expect(embedded.headers["Content-Security-Policy"]).toMatch(new RegExp(`^frame-ancestors 'self' ${EMBEDDER}; script-src `));
		expect(mayFrame(embedded.headers["Content-Security-Policy"] ?? null, EMBEDDER), "and reads that it may once the deployment names it").toBe(true);
		expect(embedded.page, "and the page reads the origin to accept messages from").toContain(`"embedderOrigin":"${EMBEDDER}"`);
		expect(new ShuStepper().options.EMBEDDER_ORIGIN.parse("an origin")).toMatchObject({ parseError: expect.stringMatching(/isn't an origin/) });
		expect(getStepperOptionName(ShuStepper, "EMBEDDER_ORIGIN"), "a page that can't frame shu names the option").toBe(EMBEDDER_ORIGIN_OPTION);
	});

	it("writes the page that pairs a browser's key into each page where the deployment names one, which a page without access links", async () => {
		const served = new ShuStepper();
		const w = getDefaultWorld();
		w.moduleOptions = { ...w.moduleOptions, [getStepperOptionName(ShuStepper, "PAIRING_PAGE")]: "/passkey" };
		const routes: TAddRoute = vi.fn();
		w.runtime[WEBSERVER] = fakeServer(routes, []);
		await served.setWorld(w, []);
		await served.steps.serveShuApp.action({ path: "/spa" });
		const serve = routes.mock.calls.find(([, path]) => path === "/spa")?.[3] as (c: unknown) => string;
		expect(serve({ req: REQUEST, header: () => undefined, html: (body: string) => body })).toContain(`"pairingPage":"${pairingAddress("/passkey")}"`);
		expect(served.options.PAIRING_PAGE.parse("passkey"), "a path on this site").toMatchObject({ parseError: expect.stringMatching(/isn't a path/) });
	});

	it("serves the page's bundle with an ETag, gzipped where the request accepts gzip, a 304 for an unchanged one, and a 404 for a file the build didn't write", async () => {
		await stepper.steps.serveShuApp.action({ path: "/spa" });
		const serve = addRoute.mock.calls.find(([, path]) => path === `${PAGE_ASSETS}/:file`)?.[3] as (c: unknown) => Promise<Response>;
		const request = async (file: string, headers: Record<string, string>) => {
			const sent: Record<string, string> = {};
			const c = {
				req: { path: `${PAGE_ASSETS}/${file}`, header: (name: string) => headers[name] },
				header: (name: string, value: string) => (sent[name] = value),
				body: (body: unknown, status = 200) => ({ body, status }),
			};
			return { answer: (await serve(c)) as unknown as { body: unknown; status: number }, sent };
		};
		const bundle = PAGE_BUNDLE_JS.slice(PAGE_ASSETS.length + 1);
		const gzipped = await request(bundle, { "accept-encoding": "gzip, deflate" });
		expect(gzipped.sent["Content-Encoding"]).toBe("gzip");
		expect(gunzipSync(gzipped.answer.body as Uint8Array).toString("utf-8")).toBe((await request(bundle, {})).answer.body);
		expect((await request(bundle, { "if-none-match": gzipped.sent.ETag ?? "" })).answer.status).toBe(304);
		expect((await request("absent.js", {})).answer.status).toBe(404);
	});

	it("runs the script it serves with the response's nonce, which the response's policy names, and a nonce of its own for each response", async () => {
		await stepper.steps.serveShuApp.action({ path: "/spa" });
		const serve = addRoute.mock.calls.find(([, path]) => path === "/spa")?.[3] as (c: unknown) => string;
		const respond = () => {
			const headers: Record<string, string> = {};
			const page = serve({ req: REQUEST, header: (name: string, value: string) => (headers[name] = value), html: (body: string) => body });
			const nonce = /script-src 'nonce-([^']+)'/.exec(headers["Content-Security-Policy"] ?? "")?.[1];
			return { page, nonce };
		};
		const first = respond();
		expect(first.page, "the page's script names its bundle beside the page, so it carries whatever prefix serves the page").toContain(
			`<script type="module" nonce="${first.nonce}" src="${PAGE_BUNDLE_JS_RELATIVE}">`,
		);
		expect(first.page.match(/ nonce=/g), "and only that script").toHaveLength(1);
		expect(respond().nonce, "a second response names another").not.toBe(first.nonce);
	});
});

describe("the page a deployment serves", () => {
	it("carries the timings the deployment set, so the page applies them from its first paint", () => {
		const page = buildSpaHtml({ actualityId: PAGE_ACTUALITY, settings: servedWith({ streamReconnectAfterMs: 500 }) }, NONCE);
		expect(page).toContain(`id="${HYDRATION_ID}"`);
		expect(page).toContain(JSON.stringify({ actualityId: PAGE_ACTUALITY, settings: servedWith({ streamReconnectAfterMs: 500 }) }));
	});

	it("doesn't carry a timing where the deployment didn't set one", () => {
		expect(buildSpaHtml({ actualityId: PAGE_ACTUALITY, settings: SERVED_SETTINGS }, NONCE)).toContain(JSON.stringify({ actualityId: PAGE_ACTUALITY, settings: SERVED_SETTINGS }));
	});
});

describe("what a deployment's shu reads of itself", () => {
	let stepper: ShuStepper;
	let world: TWorld;

	beforeEach(async () => {
		stepper = new ShuStepper();
		world = getDefaultWorld();
		world.runtime[WEBSERVER] = fakeServer(
			vi.fn(() => undefined),
			[`Read:${Access.unrestricted}`],
		);
		await stepper.setWorld(world, []);
		registerDomains(world, [[...stepper.cycles.getConcerns().domains, noteDomainDefinition]]);
	});

	it("lists the path of each app it serves", async () => {
		await stepper.steps.serveShuApp.action({ path: "/spa" });
		expect((await stepper.steps.showShuApps.action()).products).toEqual({ apps: [{ path: "/spa" }], total: 1, saturated: false });
	});

	it("declares the class browser and the views picker as views, which the Domain records list with their components", () => {
		expect(world.domains[SHU_TAG.CLASS_BROWSER]?.ui?.component).toBe(SHU_TAG.CLASS_BROWSER);
		expect(world.domains[SHU_TAG.VIEWS_PICKER]?.ui?.component).toBe(SHU_TAG.VIEWS_PICKER);
	});

	it("opens each view by the address a link to it states, alone and at each parameter of the address its declaration names", async () => {
		const views = Object.values(world.domains).flatMap(({ ui }) =>
			typeof ui?.component === "string" && typeof ui.summary === "string" && ui.slot === undefined
				? [{ component: ui.component, title: ui.summary, address: ui.address ?? [] }]
				: [],
		);
		const read = views.flatMap(({ address }) => address);
		expect(read, "the graph view declares the parameters it reads").toEqual(expect.arrayContaining([SCENE_PARAM, ...Object.values(GRAPH_PARAM)]));
		for (const { component, title, address } of views) {
			const link = (state?: TRoutePatch) => paneHref({ paneType: "component", tag: component, label: title }, state);
			expect((await stepper.steps.showView.action({ view: title })).products?.href, `${title} alone`).toBe(link());
			for (const name of address) {
				const stated = new URLSearchParams({ [name]: sampleOf(name) }).toString();
				const { href } = ViewLinkSchema.parse((await stepper.steps.showView.action({ view: title, address: stated })).products);
				expect(href, `${title} at ${name}`).toBe(link(statedByQuery(stated).patch));
				expect(Object.keys(statedBy(href).patch).sort(), `${title} at ${name} states its pane and that parameter`).toEqual([COLUMN_PARAM, name].sort());
			}
		}
	});

	it("takes a value a line fills into an address as one value of its parameter, where the value holds a separator of the query", async () => {
		const id = "n&1=x y";
		await world.shared.set({ term: "id", value: id, domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test" });
		const { value } = await world.shared.resolveVariable({
			term: `${GRAPH_PARAM.LAYOUT}=${VIEW.globe}&${GRAPH_PARAM.FOCUS}=Note:{id}`,
			origin: Origin.quoted,
			domain: DOMAIN_VIEW_ADDRESS,
		});
		const { href } = ViewLinkSchema.parse((await stepper.steps.showView.action({ view: SHU_VIEW_TITLE.graph, address: String(value) })).products);
		expect(statedBy(href).patch).toMatchObject({ [GRAPH_PARAM.LAYOUT]: VIEW.globe, [GRAPH_PARAM.FOCUS]: `Note:${id}` });
	});

	it("states in its description that it reads no record", () => {
		expect(stepper.steps.showView.description).toContain(VIEW_READS_NO_RECORD);
	});

	it("refuses a parameter the view doesn't read, with those it reads, a value its parameter doesn't take, and a view no domain declares", () => {
		const refusal = (view: string, address?: string): unknown => {
			try {
				stepper.steps.showView.action({ view, address });
			} catch (refused) {
				return refused;
			}
			throw new Error(`show view ${view} at ${address} wasn't refused`);
		};
		const monitor = { title: SHU_VIEW_TITLE.monitor, component: SHU_TAG.MONITOR_COLUMN, reads: [] };
		expect(refusal(SHU_VIEW_TITLE.monitor, `${GRAPH_PARAM.LAYOUT}=${VIEW.td}`)).toMatchObject({
			refused: { field: VIEW_ADDRESS_FIELD, issue: VIEW_ADDRESS_ISSUE.unread },
			message: unreadSaid(monitor, [GRAPH_PARAM.LAYOUT]),
		});
		expect(refusal(SHU_VIEW_TITLE.graph, `${GRAPH_PARAM.LAYOUT}=sideways`)).toMatchObject({
			refused: { field: VIEW_ADDRESS_FIELD, issue: VIEW_ADDRESS_ISSUE.malformed },
			message: malformedCause([GRAPH_PARAM.LAYOUT]),
		});
		expect(refusal("Elsewhere")).toMatchObject({
			refused: { issue: VIEW_UNDECLARED },
			message: viewUndeclaredSaid(
				"Elsewhere",
				Object.values(SHU_VIEW_TITLE)
					.filter((title) => title !== SHU_VIEW_TITLE.clientCache)
					.sort(),
			),
		});
	});

	it("states where its graph view placed each node, for the graph the store holds", async () => {
		const read = await stepper.steps.getGraphLayout.action();
		expect(read.ok, read.ok ? "" : read.errorMessage).toBe(true);
		expect(read.products).toMatchObject({ nodes: expect.any(Array), edges: expect.any(Array), clusters: expect.any(Array) });
	});
});
