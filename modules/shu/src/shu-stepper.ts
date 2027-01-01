/**
 * ShuStepper: serves the @haibun/shu hypermedia SPA.
 * Any application that loads this stepper gets a UI driven entirely by stepper concerns.
 */
import { activeSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { SHU_TARGET_DECLARATIONS } from "./domains/concern-targets.js";
import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { POLICY_HEADER } from "@haibun/core/lib/domains/page-reach.js";
import * as z from "zod";
import { AStepper, type IHasOptions } from "@haibun/core/lib/astepper.js";
import { actionOK, actionNotOK, actionOKWithProducts, errorDetail, getFromRuntime, getStepperOption, intOrError } from "@haibun/core/lib/domains/util.js";
import { ASK_TOOL_LIMIT, RESPONSE_TIMEOUT_MS, type TDeploymentSettings, type TServedHydration } from "./domains/hydration.js";
import { counted, getJsonLdContext } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, CONTEXT_DOCUMENT, haibunNsForHost } from "@haibun/core/lib/domains/resources.js";
import { requestBaseIri } from "@haibun/core/lib/request-context.js";
import { RECONNECT_DELAY_MS } from "@haibun/core/lib/domains/pacing.js";
import { getAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import type { IWebServer, Context } from "@haibun/web-server-hono/defs.js";
import { SHU_TAG, SHU_VIEW_INSPECTS, SHU_VIEW_TITLE } from "./domains/elements.js";
import { DOMAIN_SHU_APPS, ShuAppsSchema } from "./domains/shu-apps.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { DOMAIN_ROUTE } from "@haibun/core/lib/domains/domains.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { assetResponse } from "./pipelines/served-asset.js";
import { labelFontResponse, rootFrom, servedBuild, servedPage } from "./pipelines/served-page.js";
import type { TServedContent } from "./domains/served-content.js";
import { serveListRoutes, startContent } from "./pipelines/list-routes.js";
import { serveRecordRoutes } from "./pipelines/record-routes.js";
import { mountPublic, pageResponse, publicRoute } from "./pipelines/address-reads.js";
import { serveNamespaceRoutes } from "./pipelines/namespace-routes.js";
import { pairingAddress } from "./domains/pairing-address.js";
import { guideDomainDefinition } from "./domains/guide-record.js";
import { writeGuide } from "./pipelines/guide-write.js";
import { serveGuideRoute } from "./pipelines/guide-route.js";
import { serveSourceRoute } from "./pipelines/source-routes.js";
import { LABEL_FONT, LABEL_FONT_FALLBACK_ROUTES, LABEL_FONT_FALLBACKS, PAGE_ASSETS, PAGE_CHUNKS, POLYMORPHIC_VIEW_JS } from "./domains/serving.js";
import { GraphSource } from "./pipelines/graph-source.js";
import { deploymentBundles, servedBundles, servedVersion } from "./root.js";
import type { TBundleFile } from "./ports.js";
import { declareSteps, keepsNothing } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/rpc-wire.js";
import { GRAPH_PARAM, SCENE_PARAM } from "./page/domains/route.js";
import { PageWindowSchema } from "./page/domains/page-window.js";
import { viewHref, type TAddressedView } from "./pipelines/view-address.js";
import { WRITES_VALUE } from "@haibun/core/lib/steps/domains/value-text.js";
import { DOMAIN_VIEW_ADDRESS, DOMAIN_VIEW_LINK, DOMAIN_VIEW_TITLE, ViewAddressSchema, ViewLinkSchema, ViewTitleSchema } from "./domains/view-link.js";

/** The domain of where a graph view placed each node. */
const DOMAIN_GRAPH_LAYOUT = "graph-layout";

// Nodes and edges as pipe-delimited tokens, node `graph|subject|label`, edge `source|predicate|target`:
// so a feature can match a relationship without parsing the rendered graph (e.g. `matches g.edges with "*|discloses|*"`).
const GraphLayoutSchema = z.object({
	nodes: z.array(z.string()),
	edges: z.array(z.string()),
	clusters: z.array(z.object({ type: z.string(), total: z.number(), sampled: z.number() })),
});

/** The parameters of the page's address that the graph view reads: its scene, its layout, the types and records it draws, the record it marks, and the page's window of time. */
const GRAPH_VIEW_READS = [SCENE_PARAM, ...Object.values(GRAPH_PARAM), ...Object.keys(PageWindowSchema.shape)];

/** The field of the step that names a view, and the issue of a title no domain declares. */
const VIEW_FIELD = "view";
export const VIEW_UNDECLARED = "names a view no domain declares";
/** What the step that shows a view states of its own reads, in its description: a caller reads from it that the step returns an address and no record. */
export const VIEW_READS_NO_RECORD = "The step reads no record: the page that follows the link reads what the view shows, as its own reader, within what that reader may read.";
/** States that no domain declares the view `title`, with the views declared. */
export const viewUndeclaredSaid = (title: string, declared: readonly string[]): string => `No domain declares the view ${title}. The views declared are ${declared.join(", ")}.`;

/** Returns the views `domains` declare, by title: each domain that names a component outside a slot and titles it, with the domain's key and the parameters of
 *  the address its declaration names. */
function addressedViews(domains: TWorld["domains"]): Map<string, TAddressedView & { domain: string }> {
	return new Map(
		Object.entries(domains).flatMap(([domain, { ui }]) =>
			typeof ui?.component === "string" && ui.slot === undefined && typeof ui.summary === "string"
				? [[ui.summary, { title: ui.summary, component: ui.component, reads: ui.address ?? [], domain }] as const]
				: [],
		),
	);
}

/** What a deployment sets for the pages a ShuStepper serves, from its options. */
type TOptionSettings = Pick<TDeploymentSettings, "responseTimeoutMs" | "streamReconnectAfterMs" | "embedderOrigin" | "askToolLimit" | "pairingPage">;

/** The media type of a served bundle file, by its name's extension. */
const assetType = (path: string): string => (path.endsWith(".map") ? MEDIA_TYPE.json : MEDIA_TYPE.javascript);

/** An origin as a page states it: a scheme and a host, such as `https://example.com` or `chrome-extension://<id>`. */
const ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/[^/\s;,*]+$/;

/** The reason a mount path is refused for not starting with a slash. */
export const MOUNT_PATH_LEADING_SLASH = 'path must start with "/"';

function validateMountPath(path: string): string | undefined {
	if (!path) return "path is required";
	if (!path.startsWith("/")) return MOUNT_PATH_LEADING_SLASH;
	if (path.length > 1 && path.endsWith("/")) return 'path must not end with "/"';
	return undefined;
}

export default class ShuStepper extends AStepper implements IHasOptions {
	/** The path of each app this feature's web server serves. */
	private readonly appPaths = new Set<string>();
	/** The page's bundles this deployment serves: shu's own build, or the build of the folder its PAGE_BUNDLES option names. */
	private pageBundles: TBundleFile = servedBundles;
	description = "Serves the @haibun/shu hypermedia SPA at a given path";

	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		const count = (option: "STREAM_RECONNECT_AFTER_MS" | "RESPONSE_TIMEOUT_MS"): number => Number(getStepperOption(this, option, world));
		const embedderOrigin = getStepperOption(this, "EMBEDDER_ORIGIN", world);
		const pairingPath = getStepperOption(this, "PAIRING_PAGE", world);
		const pageBundles = getStepperOption(this, "PAGE_BUNDLES", world);
		if (pageBundles !== undefined) this.pageBundles = deploymentBundles(pageBundles);
		// A served page loads the page's bundle, so a stepper without a built bundle refuses to start.
		servedBuild(this.pageBundles, servedVersion);
		this.settings = {
			responseTimeoutMs: count("RESPONSE_TIMEOUT_MS"),
			streamReconnectAfterMs: count("STREAM_RECONNECT_AFTER_MS"),
			askToolLimit: ASK_TOOL_LIMIT,
			...(embedderOrigin === undefined ? {} : { embedderOrigin }),
			...(pairingPath === undefined ? {} : { pairingPage: pairingAddress(pairingPath) }),
		};
	}

	cycles = {
		startFeature: async (): Promise<void> => {
			this.appPaths.clear();
			await writeGuide(this.getWorld(), this.settings?.pairingPage !== undefined);
		},
		getConcerns: () => ({
			phrases: { serveShuApp: "serve shu app", showShuApps: "show shu apps", showView: "show view", getGraphLayout: "get graph layout" },
			targets: SHU_TARGET_DECLARATIONS,
			domains: [
				// shu's views: each domain that declares a component is a view, which its Domain record states and the views
				// picker lists. External steppers register their own view domains the same way.
				declareDomain({
					selectors: [SHU_TAG.POLYMORPHIC_GRAPH_VIEW],
					schema: z.object({}),
					description: "The polymorphic graph view: one graph as a force cloud, a layered flow, a gantt or a sequence",
					ui: {
						component: SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
						js: POLYMORPHIC_VIEW_JS,
						summary: SHU_VIEW_TITLE.graph,
						inspects: SHU_VIEW_INSPECTS.graph,
						address: GRAPH_VIEW_READS,
						// The site's graph presenter: a view embedding "the graph" finds this through ui.presents rather than
						// naming a component.
						presents: "graph",
					},
				}),
				declareDomain({
					selectors: [SHU_TAG.CLASS_BROWSER],
					schema: z.object({}),
					description: "The class browser: the ontology the declarations state, its Class and Property records, drawn over the live graph",
					ui: {
						component: SHU_TAG.CLASS_BROWSER,
						// Defined in the SAME bundle as the graph view: one served asset registers both.
						js: POLYMORPHIC_VIEW_JS,
						summary: SHU_VIEW_TITLE.classBrowser,
						inspects: SHU_VIEW_INSPECTS.classBrowser,
						// The site's schema presenter: the type column embeds this for its schema view.
						presents: "schema",
					},
				}),
				declareDomain({
					selectors: [SHU_TAG.MONITOR_COLUMN],
					schema: z.object({}),
					description: "Actuality's monitor and event log",
					ui: { component: SHU_TAG.MONITOR_COLUMN, summary: SHU_VIEW_TITLE.monitor, inspects: SHU_VIEW_INSPECTS.monitor },
				}),
				declareDomain({
					selectors: [SHU_TAG.DOCUMENT_COLUMN],
					schema: z.object({}),
					description: "Actuality as a document: each event's text and the artifacts it holds",
					ui: { component: SHU_TAG.DOCUMENT_COLUMN, summary: SHU_VIEW_TITLE.document, inspects: SHU_VIEW_INSPECTS.document },
				}),
				declareDomain({
					selectors: [SHU_TAG.PERMISSIONS],
					schema: z.object({}),
					description: "The key this page signs as, the access it reads at, and the actions it holds",
					ui: { component: SHU_TAG.PERMISSIONS, summary: SHU_VIEW_TITLE.permissions, inspects: SHU_VIEW_INSPECTS.permissions },
				}),
				guideDomainDefinition,
				declareDomain({ selectors: [DOMAIN_SHU_APPS], schema: ShuAppsSchema, list: listOf(ShuAppsSchema, "apps"), description: "Where an instance serves shu" }),
				declareDomain({ selectors: [DOMAIN_GRAPH_LAYOUT], schema: GraphLayoutSchema, description: "Where a graph view placed each node" }),
				declareDomain({ selectors: [DOMAIN_VIEW_TITLE], schema: ViewTitleSchema, description: "The title of a view, as its declaration states it" }),
				declareDomain({
					selectors: [DOMAIN_VIEW_ADDRESS],
					schema: ViewAddressSchema,
					writes: WRITES_VALUE.query,
					description: "What an address states of a view: its parameters, as a link's query writes them, with each value a line fills in percent-encoded",
				}),
				declareDomain({ selectors: [DOMAIN_VIEW_LINK], schema: ViewLinkSchema, description: "The address that opens a view at what a step stated of it" }),
				declareDomain({
					selectors: [SHU_TAG.AUTHORING],
					schema: z.object({}),
					description: "Authoring in one view: the forms that declare a type and save a waypoint's rule, a class expression's preview, and the declarations saved",
					ui: { component: SHU_TAG.AUTHORING, summary: SHU_VIEW_TITLE.authoring, inspects: SHU_VIEW_INSPECTS.authoring },
				}),
				declareDomain({
					selectors: [SHU_TAG.VIEWS_PICKER],
					schema: z.object({}),
					description: "The views the domains declare, each a Domain record that names the component drawing it, to open one",
					ui: { component: SHU_TAG.VIEWS_PICKER, summary: SHU_VIEW_TITLE.views, inspects: SHU_VIEW_INSPECTS.views },
				}),
			],
		}),
	};

	/** What a deployment sets for the app this stepper serves.
	 *  X-DECISION: the two timings stay options, declared internal: a group's config states shorter ones for its features, and a config can't construct a stepper. */
	options = {
		RESPONSE_TIMEOUT_MS: {
			base: OPTION_CATEGORY.run,
			internal: true,
			desc: "How long a call to this site may take before the page reads it as not responding and reads what the device holds, in milliseconds",
			default: String(RESPONSE_TIMEOUT_MS),
			parse: (input: string) => intOrError(input),
		},
		STREAM_RECONNECT_AFTER_MS: {
			base: OPTION_CATEGORY.run,
			internal: true,
			desc: "How long after the event stream breaks the page opens it again, in milliseconds",
			default: String(RECONNECT_DELAY_MS),
			parse: (input: string) => intOrError(input),
		},
		PAIRING_PAGE: {
			base: OPTION_CATEGORY.hosts,
			desc: "The path of a page this site serves that pairs a browser's key, such as by a passkey, which a page without access links with the actions it reads by, unless the path states its own as a fragment. Unset, a page without access states only its key, for the reader to give to the instance's owner",
			parse: (input: string) => (input.startsWith("/") ? { result: input } : { parseError: `${input} isn't a path on this site, such as /passkey` }),
		},
		PAGE_BUNDLES: {
			base: OPTION_CATEGORY.run,
			internal: true,
			desc: "The page's bundle in a deployment's own build, as a module path a package exports, resolved from the working directory, such as @scope/app/assets/page/shu-bundle.js. Its folder serves the page, for a deployment that builds shu's page with its own views in one build, so that they load one copy of core. Unset, the page is shu's own build",
			parse: (input: string) => ({ result: input }),
			keeps: keepsNothing,
		},
		EMBEDDER_ORIGIN: {
			base: OPTION_CATEGORY.hosts,
			desc: "The origin of a page that embeds shu in a frame and posts it the page the reader is on, such as a browser extension's panel (`chrome-extension://<id>`). Unset, only this site frames shu",
			parse: (input: string) => (ORIGIN.test(input) ? { result: input } : { parseError: `${input} isn't an origin: a scheme and a host, such as chrome-extension://<id>` }),
		},
	};
	/** The timings and the embedding page's origin this deployment set, written into every page it serves, or undefined
	 *  until the stepper reads its options. */
	private settings: TOptionSettings | undefined = undefined;

	steps = declareSteps({
		serveShuApp: {
			gwta: `serve shu app at {path: ${DOMAIN_ROUTE}}`,
			description:
				"Mounts the shu app on the feature's web server at the path, with the page's bundles, their chunks and source maps, and the JSON-LD context the page reads. Fails when the web server isn't loaded, or the path doesn't start with a slash, or the path ends with one.",
			// A mount is the server's in-memory state; the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.activate, changes: [] },
			action: ({ path }) => {
				const webserver = getFromRuntime<IWebServer | undefined>(this.getWorld().runtime, WEBSERVER);
				if (!webserver) return actionNotOK("webserver not available, load web-server-stepper before shu");
				const pathError = validateMountPath(path);
				if (pathError) return actionNotOK(pathError);
				this.serveApp(webserver, path);
				this.appPaths.add(path);
				return actionOK();
			},
		},
		showShuApps: {
			readsAt: Access.unrestricted,
			gwta: "show shu apps",
			description: "Where this instance serves shu: the path of each app it mounted, which a reader opens under the instance's address.",
			contract: { products: DOMAIN_SHU_APPS },
			action: () => actionOKWithProducts({ apps: [...this.appPaths].map((path) => ({ path })), ...counted(this.appPaths.size) }),
		},
		showView: {
			capability: READS_NOTHING_ITSELF,
			gwta: `show view {view: ${DOMAIN_VIEW_TITLE}}( at {address: ${DOMAIN_VIEW_ADDRESS}})?`,
			descriptionMedia: MEDIA_TYPE.markdown,
			description: `Opens a view of the shu app, by the title its declaration states, at the address where one is given: the parameters of the page's address that the view's declaration names, as a link's query writes them, such as \`g-layout=globe&g-focus=Note:n1\`. Returns the address as a link, which the page follows as it follows a press on a link, so a step, a link and a saved line open the same view. ${VIEW_READS_NO_RECORD} Refuses a view no domain declares, with the views declared, a parameter the view doesn't read, with those it reads, and a value its parameter doesn't take.`,
			// The product names the view its link opens, so actuality records the view as shown, and the page follows the link.
			contract: { actionType: OUTSIDE_ACTION.view, products: DOMAIN_VIEW_LINK },
			action: ({ view, address }) => {
				const views = addressedViews(this.getWorld().domains);
				const shown = views.get(view);
				if (shown === undefined) throw refusalError(fieldRefusal(VIEW_FIELD, VIEW_UNDECLARED), viewUndeclaredSaid(view, [...views.keys()].sort()));
				return actionOKWithProducts({ href: viewHref(shown, address ?? ""), [HYPERMEDIA.VIEW]: shown.domain });
			},
		},
		getGraphLayout: {
			gwta: "get graph layout",
			description:
				"Returns where the graph view placed each node: the nodes and edges as pipe-delimited tokens, and the clusters with the count of each type's records and the count sampled. Fails, stating why the layout wasn't read, where the read throws.",
			readsRecordsAt: Access.unrestricted,
			contract: { products: DOMAIN_GRAPH_LAYOUT },
			action: async () => {
				try {
					return actionOKWithProducts(await new GraphSource(this.getWorld()).layout());
				} catch (err) {
					return actionNotOK(`get graph layout: ${errorDetail(err)}`);
				}
			},
		},
	});

	/** Serve the app on a server at a path, with the view bundle, its source map and the JSON-LD context the page reads.
	 *  `opensAt` is the address a reader who arrives without one is shown, where actuality hasn't shown a view of its own. */
	serveApp(webserver: IWebServer, path: string, opensAt?: string): void {
		// The page boots with the actualityId of the records it reads and what this deployment set: it keeps its own key, and
		// reads what was delegated to it here. Whether a delegation verifies here is read for each page served, since a
		// verifier may be registered after the app is.
		const { settings } = this;
		if (settings === undefined) throw new Error("serveApp is called after ShuStepper reads its options in setWorld");
		const hydration = (): TServedHydration => ({
			actualityId: this.getWorld().runtime.actualityId,
			settings: {
				...settings,
				build: servedBuild(this.pageBundles, servedVersion),
				sitePrincipal: activeSitePrincipal(this.getWorld()),
				allowedWithoutDelegation: [...webserver.allowedWithoutDelegation],
				sharedCaches: webserver.hasSharedCaches,
				verifiesDelegations: getAuthority(this.getWorld().runtime)?.hasVerifier() === true,
			},
			...(opensAt ? { viewHash: opensAt } : {}),
		});
		/** The page at the address of a request, which opens what the hash `names` names where the address is a record's, a list's or a source's, with `content` until its scripts run. It holds nothing of who
		 *  asks, and states its policy on the response. */
		const page = (c: Context, names: string | undefined, content: TServedContent): string => {
			const named = names === undefined ? {} : { named: { hash: names, root: `${rootFrom(c.req.url)}${path.slice(1)}` } };
			const { html, policy } = servedPage(c.req.url, { ...hydration(), ...named }, content);
			c.header(POLICY_HEADER, policy);
			return html;
		};
		const addresses = { getWorld: () => this.getWorld(), webserver, bundles: servedBundles, page, pairingPage: settings.pairingPage };
		webserver.addRoute(
			"get",
			path,
			...publicRoute(webserver, `Shu SPA mounted at ${path}`, (c, cached) => pageResponse(c, addresses, page(c, undefined, startContent(c, webserver)), cached)),
		);
		serveListRoutes(addresses);
		serveRecordRoutes(addresses);
		serveSourceRoute(addresses);
		// The context is built from the domains as they stand, so a type declared after the page was served is in it, and for
		// the origin the request arrived on, so the handler doesn't keep anything per host. Its ETag is its content's hash, so a page
		// revalidates it and fetches it again only once the domains change it.
		const jsonLdHandler = (c: Context, cached: Readonly<Record<string, string>>) => {
			const world = this.getWorld();
			const context = getJsonLdContext(world.domains, haibunNsForHost(requestBaseIri(c.req.header(), webserver.origins)), world.runtime.records);
			return assetResponse(c, servedBundles.derived(JSON.stringify(context)), MEDIA_TYPE.json, { cached });
		};
		// What every app of a server shares is served once per server, however many apps it mounts: the page's bundles with their
		// chunks and source maps, and the JSON-LD context.
		for (const route of [`${PAGE_ASSETS}/:file`, `${PAGE_CHUNKS}/:file`])
			mountPublic(addresses, route, "The page's bundles, the graph view's among them, their chunks and their source maps", (c, cached) => {
				const path = c.req.path.slice(PAGE_ASSETS.length + 1);
				const asset = this.pageBundles.pageFile(path);
				if (asset === undefined) return c.body(`${path} isn't a file of the page's present build. Reload the page, which names the present build's files.`, 404);
				return assetResponse(c, asset, assetType(path), { cached });
			});
		mountPublic(addresses, LABEL_FONT, "The font of the graph's labels", (c) => {
			c.header("Content-Type", "font/woff");
			c.header("Cache-Control", "max-age=86400");
			return c.body(servedBundles.labelFont());
		});
		for (const route of LABEL_FONT_FALLBACK_ROUTES)
			mountPublic(addresses, `${LABEL_FONT_FALLBACKS}/${route}`, "The fallback fonts of the graph's labels", (c) => {
				const response = labelFontResponse(servedBundles, c.req.path.slice(LABEL_FONT_FALLBACKS.length + 1));
				if (response === undefined) return c.body(null, 404);
				if ("json" in response) return c.json(response.json);
				c.header("Content-Type", "font/woff");
				return c.body(response.font);
			});
		mountPublic(addresses, CONTEXT_DOCUMENT.wellKnown, "JSON-LD @context for haibun domain vocabulary", jsonLdHandler);
		mountPublic(addresses, CONTEXT_DOCUMENT.namespace, "JSON-LD @context (namespace alias of haibun-context.jsonld)", jsonLdHandler);
		serveNamespaceRoutes(addresses);
		serveGuideRoute(addresses, path);
	}
}
