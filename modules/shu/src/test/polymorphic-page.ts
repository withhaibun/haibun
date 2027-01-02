import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import type { TClusteredQuadsOpts } from "@haibun/core/lib/quad-types.js";
import { sliceQuadsPerType } from "@haibun/core/lib/steps/derivations/quad-sample.js";
import { SHU_EVENT } from "../domains/elements.js";
import { SHARED_CELLS_KEY } from "../page/adapters/shared-cell.js";
import type { TSubjectState } from "../page/machines/current-subject.js";
import type { TPaneOpen } from "../page/derivations/pane-kinds.js";
import type { TPresenterNodeClick } from "../page/ports.js";
import type { ShuGraphScene } from "../page/graph/components/scene.js";
import type { GraphSceneConfig, GraphSceneModel } from "../page/graph/domains/scene-model.js";
import type { TCameraPose } from "../page/graph/domains/graph-types.js";
import { READ_STATE } from "../page/graph/domains/views.js";
import { DISPATCHED_KEY, POLYMORPHIC_ROUTE } from "./polymorphic-routes.js";
import { LABEL_FONT, LABEL_FONT_FALLBACKS } from "../domains/serving.js";
import { labelFontResponse } from "../pipelines/served-page.js";
import { bundleFile } from "../adapters/bundle-file.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { buildInMemory, HAIBUN_SOURCE } from "@haibun/tooling/bundles.js";
import { openTestPage, type TTestPage } from "./test-page.js";
import { BUNDLE_DIRS } from "../ports.js";
import { SHU_TARGETS } from "../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import type { TColumnOffers } from "./polymorphic-column-host.js";

/**
 * A real page with the polymorphic graph view mounted on it, drawn by a headless browser through a software rasterizer.
 * Every browser test of the scene needs the same page: the bundle served, the view mounted at a known size, a model fed
 * the way the app feeds one, and the scene read as a reader reads it. A test waits for what the view states: the count its
 * reading names, and the reading no longer busy. It reads where a node draws through the library's own camera, and acts
 * with the pointer, so what it asserts is what a reader sees and does.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SHU_ROOT = join(HERE, "..", "..");
const ENTRY_PATH = join("src", "test", "polymorphic-page-entry.ts");
const BUNDLE_ENTRY = join("entries", "polymorphic-bundle.ts");
/** The folder the build's outputs are served under: the route of the page's entry. */
const SERVED_DIR = POLYMORPHIC_ROUTE.entry.slice(0, POLYMORPHIC_ROUTE.entry.lastIndexOf("/") + 1);
const BUILT_DIR = join(BUNDLE_DIRS.page, "/");

/** The page's entry and the view's bundle, built together as the app builds its page and its views, in one split build, so the
 *  entry that starts the page and the bundle it loads share one copy of core, which refuses a second. Built once per test file. */
let build: Promise<Record<string, string>> | undefined;
const pageBuild = (): Promise<Record<string, string>> => {
	build ??= buildInMemory(SHU_ROOT, {
		entryPoints: [
			{ out: "page", in: ENTRY_PATH },
			{ out: "bundle", in: BUNDLE_ENTRY },
		],
		outdir: BUNDLE_DIRS.page,
		splitting: { chunkDir: "chunks" },
		sourcemap: false,
		conditions: [HAIBUN_SOURCE],
	}).then(({ outputs }) => outputs);
	return build;
};

type TBox = { width: number; height: number };

/** The page script that takes the browser's WebGL adapters away: every canvas is handed no context, as it is on a machine whose GPU
 *  the browser can't reach. A test installs it before the page's own code runs, so the graph's renderer is built without an adapter. */
export const WITHOUT_WEBGL = `(() => {
	const getContext = HTMLCanvasElement.prototype.getContext;
	const webgl = ["webgl2", "webgl", "experimental-webgl"];
	HTMLCanvasElement.prototype.getContext = function (type, options) {
		return webgl.includes(String(type)) ? null : getContext.call(this, type, options);
	};
})();`;

/** The view's box on the page: fixed, so a test that resizes it has a known starting size. */
export const BOX: TBox = { width: 1000, height: 700 };

/** The page, its view the page's main graph, or a graph a host embeds to draw its own data (`data-external`). The view's
 *  element is not in the page's own markup: the page's entry attaches it once the bundle has run, so the custom element is
 *  upgraded after the bundle has recorded its own URL, the way the app attaches a view it has loaded. A page that holds a
 *  record's column (`column`) gives the entry a host for one, which each pane the graph requests fills. */
const pageWith = (
	external: boolean,
	box: TBox,
	column: boolean,
	holds: boolean,
): string => `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="${POLYMORPHIC_ROUTE.entry}"></script></head>
<body style="margin:0">
	<div id="box" ${external ? "data-external" : ""} ${holds ? "data-holds" : ""} style="position:fixed;left:0;top:0;width:${box.width}px;height:${box.height}px;"></div>${
		column ? `<aside id="column" style="position:fixed;right:0;top:0;width:420px;height:100vh;overflow:auto"></aside>` : ""
	}
</body></html>`;

export type TQuadFed = { subject: string; namedGraph: string; predicate: string; object: string; objectType?: string; timestamp: number; accessLevel: AccessLevel };
/** One property quad per named node, as a snapshot holds them, so every node is built the way the app builds one. */
export const quadsNamed = (ids: readonly string[]): TQuadFed[] =>
	ids.map((id) => ({ subject: id, namedGraph: "Email", predicate: "name", object: id, timestamp: 0, accessLevel: Access.confidential }));

/** Each place by its id, with its latitude and longitude, as the features of the map hold them. */
export const PLACES: Record<string, readonly [number, number]> = {
	toronto: [43.6532, -79.3832],
	paris: [48.8566, 2.3522],
	nairobi: [-1.2921, 36.8219],
	tokyo: [35.6762, 139.6503],
	sydney: [-33.8688, 151.2093],
};
/** A region over the Atlantic, which a press on the map picks where no mark stands. */
export const REGION = "atlantic-box";
const located = (subject: string, namedGraph: string, stated: Record<string, unknown>): TQuadFed[] =>
	Object.entries({ name: subject, ...stated }).map(([predicate, object]) => ({
		subject,
		namedGraph,
		predicate,
		object: object as string,
		timestamp: 0,
		accessLevel: Access.confidential,
	}));
/** The locations a map draws: the places, a region, a venue at the place that contains it, and a venue without one. */
export const LOCATION_QUADS: TQuadFed[] = [
	...Object.entries(PLACES).flatMap(([id, [latitude, longitude]]) => located(id, "Place", { latitude, longitude })),
	...located(REGION, "GeoArea", { wkt: "POLYGON((-100 40, 40 40, 40 50, -100 50, -100 40))" }),
	...located("harbour", "Venue", {}),
	{ subject: "harbour", namedGraph: "Venue", predicate: "containedInPlace", object: "toronto", objectType: "Place", timestamp: 0, accessLevel: Access.confidential },
	...located("uncharted", "Venue", {}),
];

/** The scene as a test drives it: what its host calls on it. */
export type TSceneApi = Pick<ShuGraphScene, "setSelectedSubject" | "pointRecord" | "nodeMap" | "rotateTo" | "fitGraph" | "cameraPose" | "searchNode" | "setSearch"> & {
	setConfig(patch: Partial<GraphSceneConfig>): void;
};
/** A view on the page, as a test reaches its scene, which the view makes after its first update. */
export type TViewElement = HTMLElement & { scene?: ShuGraphScene };
/** In the page: the scene of the view `view` names, or a failure naming the view that hasn't made one. */
const sceneIn = (view: string): ShuGraphScene => {
	const scene = (document.querySelector(view) as TViewElement | null)?.scene;
	if (scene === undefined) throw new Error(`${view} hasn't made its scene`);
	return scene;
};
/** In the page: a model as a host sets it, the quads it draws with the clusters and filters a feed carries. */
export const modelIn = (quads: readonly TQuadFed[]): GraphSceneModel =>
	({
		quads,
		visibleQuads: quads,
		clusters: [],
		knownClusters: new Map(),
		taskStates: new Map(),
		references: [],
		about: undefined,
		edgeNotes: new Map(),
		nodeNotes: new Map(),
		hiddenGraphs: [],
		hiddenPredicates: [],
		perTypeLimit: 1000,
		timeCursor: null,
	}) as unknown as GraphSceneModel;

/** A pixel on the page. */
export type TPixel = { x: number; y: number };
/** The pixels a drawn mark covers. */
export type TPixelBox = { left: number; top: number; right: number; bottom: number };
/** Which size of a chip a test reads: the one it is drawn at, which a focus and the resting picture enlarge, or its natural one. */
export type TChipSize = "drawn" | "natural";
/** Where a node stands in the layout's own units. */
export type TPlace = { x: number; y: number; z: number };
/** An entry of the graph's reading: the node it names, and whether the reading states it active, dimmed, or shown at the view's edge. */
export type TReadEntry = { id: string; active: boolean; dimmed: boolean; atEdge: boolean };

/** Selectors and names the page-side readers take, passed in since a function evaluated in the page sees only its argument. */
const IN_PAGE = {
	view: "shu-polymorphic-graph-view",
	frame: "#polymorphic-canvas",
	reading: targetSelector(SHU_TARGETS["polymorphic-a11y"]),
	dimmed: `[data-state="${READ_STATE.dimmed}"]`,
	atEdge: `[data-state="${READ_STATE.atEdge}"]`,
};
type TInPage = typeof IN_PAGE;

/** In the page: where each named node draws, through the library's camera and the library's own projection, once the
 *  scene is at rest, two frames in a row draw each at the same pixel, and the canvas draws at its shown size, the scene's
 *  own. A resize reaches the scene a frame after the page's layout, and the camera returns to a followed node once the
 *  frame takes its size, so two frames can be equal before either. The scene's rest, which counts the resize and the
 *  camera still pending, and the canvas at the size of its frame mark the settled view: the scene's rest can read as
 *  settled in the frame a resize lands, before the scene counts it, while the library's wrapper still holds the old size.
 *  The renderer takes a new size a frame before the canvas's own box does, and a read between the two maps the node onto
 *  a box that is no longer there. False
 *  until then, so a wait polled each frame returns the pixels. */
const steadyIn = ({ ids, at }: { ids: readonly string[]; at: TInPage }): Record<string, TPixel> | false => {
	type TNode = { id: string; x: number; y: number; z: number };
	type TVector = { x: number; y: number; project(camera: unknown): TVector };
	const view = document.querySelector(at.view);
	const scene = view?.querySelector("a-scene") as (Element & { camera?: { updateMatrixWorld(force: boolean): void } }) | null;
	const engine = view?.querySelector("[forcegraph]") as (Element & { components: { forcegraph: { forceGraph: { graphData(): { nodes: TNode[] } } } } }) | null;
	const canvas = view?.querySelector("canvas");
	const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TVector } } }).AFRAME.THREE;
	const probe = window as unknown as { lastDrawn?: string };
	if (!scene?.camera || !engine || !canvas) return false;
	if (document.querySelector(`${at.view} ${at.reading}`)?.getAttribute("aria-busy") !== "false") return false;
	const shown = canvas.getBoundingClientRect();
	const framed = view?.querySelector(at.frame)?.getBoundingClientRect();
	const dpr = window.devicePixelRatio;
	if (Math.abs(canvas.width / dpr - shown.width) >= 1 || Math.abs(canvas.height / dpr - shown.height) >= 1) return false;
	// The canvas has taken the size of the frame that holds it, so a resize of the view has reached the library's wrapper,
	// which the scene sizes once the frame's resize settles, as well as the camera.
	if (!framed || Math.abs(shown.width - framed.width) >= 1 || Math.abs(shown.height - framed.height) >= 1) return false;
	scene.camera.updateMatrixWorld(true);
	const drawn: Record<string, TPixel> = {};
	for (const n of engine.components.forcegraph.forceGraph.graphData().nodes) {
		if (!ids.includes(n.id)) continue;
		const ndc = new THREE.Vector3(n.x, n.y, n.z).project(scene.camera);
		drawn[n.id] = { x: shown.left + ((ndc.x + 1) / 2) * shown.width, y: shown.top + ((1 - ndc.y) / 2) * shown.height };
	}
	const read = Object.keys(drawn).length < ids.length ? undefined : JSON.stringify(Object.values(drawn).map((p) => [Math.round(p.x), Math.round(p.y)]));
	const same = read !== undefined && read === probe.lastDrawn;
	probe.lastDrawn = read;
	return same ? drawn : false;
};

/** In the page: the corners of the quads the scene draws for a mark, but for its glow, in world space, read from the arrays the graphics card draws them from. */
const drawnCorners = (visual: unknown): TPlace[] => {
	type TBatch = { group: { children: Array<{ instanceMatrix: { array: Float32Array } }> } };
	const { parts } = visual as { parts: ReadonlyArray<{ mark: { soft?: boolean }; held?: { batch: TBatch; at: number } }> };
	return parts.flatMap(({ mark, held }) => {
		if (mark.soft || held === undefined) return [];
		const m = held.batch.group.children[0]?.instanceMatrix.array.subarray(held.at * 16, held.at * 16 + 16) ?? new Float32Array(16);
		const on = (row: number, x: number, y: number): number => (m[row] ?? 0) * x + (m[4 + row] ?? 0) * y + (m[12 + row] ?? 0);
		return [-0.5, 0.5].flatMap((x) => [-0.5, 0.5].map((y) => ({ x: on(0, x, y), y: on(1, x, y), z: on(2, x, y) })));
	});
};
/** The name a page holds `drawnCorners` by, for what a test evaluates there. */
export type TDrawnCorners = { drawnCorners: (visual: unknown) => TPlace[] };

/** In the page: the pixels the chip of each named node covers, from the corners of its quads as the library's camera
 *  projects them, as it is drawn, or at the natural size a fit frames it by. It reads the picture as it stands, so a caller waits for the picture to settle first. */
const chipsIn = ({ ids, size, at }: { ids: readonly string[]; size: TChipSize; at: TInPage }): Record<string, TPixelBox> => {
	type TVector = { x: number; y: number; project(camera: unknown): TVector };
	type TNode = { id: string; x: number; y: number; z: number; __k?: number; __visual?: unknown };
	const view = document.querySelector(at.view) as Element;
	const scene = view.querySelector("a-scene") as Element & { camera: unknown };
	const engine = view.querySelector("[forcegraph]") as Element & { components: { forcegraph: { forceGraph: { graphData(): { nodes: TNode[] } } } } };
	const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TVector } } }).AFRAME.THREE;
	const shown = (view.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
	const covered: Record<string, TPixelBox> = {};
	for (const { id, x: nx, y: ny, z: nz, __k = 1, __visual } of engine.components.forcegraph.forceGraph.graphData().nodes) {
		if (!ids.includes(id) || __visual === undefined) continue;
		const corners = (globalThis as unknown as TDrawnCorners).drawnCorners(__visual).map(({ x, y, z }) => new THREE.Vector3(x, y, z).project(scene.camera));
		// A mark is scaled about its node's point, so its natural size is its distance from there over the scale it is drawn at.
		const own = new THREE.Vector3(nx, ny, nz).project(scene.camera);
		const k = size === "natural" ? __k : 1;
		const across = corners.map(({ x }) => shown.left + ((own.x + (x - own.x) / k + 1) / 2) * shown.width);
		const down = corners.map(({ y }) => shown.top + ((1 - (own.y + (y - own.y) / k)) / 2) * shown.height);
		covered[id] = { left: Math.min(...across), top: Math.min(...down), right: Math.max(...across), bottom: Math.max(...down) };
	}
	return covered;
};

/** In the page: the height in pixels each named node's label is written at: its font size through the library's camera. */
const textHeightsIn = ({ ids, at }: { ids: readonly string[]; at: TInPage }): Record<string, number> => {
	type TVector = { y: number; applyMatrix4(matrix: unknown): TVector; project(camera: unknown): TVector };
	type TPart = { fontSize?: number; matrixWorld: unknown };
	type TNode = { id: string; __visual?: { object: { updateWorldMatrix(parents: boolean, children: boolean): void; traverse(each: (part: TPart) => void): void } } };
	const view = document.querySelector(at.view) as Element;
	const scene = view.querySelector("a-scene") as Element & { camera: unknown };
	const engine = view.querySelector("[forcegraph]") as Element & { components: { forcegraph: { forceGraph: { graphData(): { nodes: TNode[] } } } } };
	const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TVector } } }).AFRAME.THREE;
	const { height } = (view.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
	const heights: Record<string, number> = {};
	for (const { id, __visual } of engine.components.forcegraph.forceGraph.graphData().nodes) {
		if (!ids.includes(id) || __visual === undefined) continue;
		__visual.object.updateWorldMatrix(true, true);
		__visual.object.traverse(({ fontSize, matrixWorld }) => {
			if (fontSize === undefined) return;
			const drawnAt = (y: number): number => new THREE.Vector3(0, y, 0).applyMatrix4(matrixWorld).project(scene.camera).y;
			heights[id] = (Math.abs(drawnAt(fontSize) - drawnAt(0)) / 2) * height;
		});
	}
	return heights;
};

/** In the page: where each named node stands in the layout's units, once the scene has rested and two frames in a row
 *  place every one of them at the same point: the layout has stopped moving, so places read across a change compare. */
const placesIn = ({ ids, at }: { ids: readonly string[]; at: TInPage }): Record<string, TPlace> | false => {
	type TNode = { id: string; x: number; y: number; z: number };
	const engine = document.querySelector(at.view)?.querySelector("[forcegraph]") as
		| (Element & { components: { forcegraph: { forceGraph: { graphData(): { nodes: TNode[] } } } } })
		| null;
	if (!engine) return false;
	if (document.querySelector(`${at.view} ${at.reading}`)?.getAttribute("aria-busy") !== "false") return false;
	const standing: Record<string, TPlace> = {};
	for (const n of engine.components.forcegraph.forceGraph.graphData().nodes) {
		if (ids.includes(n.id)) standing[n.id] = { x: n.x, y: n.y, z: n.z };
	}
	const probe = window as unknown as { lastStanding?: string };
	const read = Object.keys(standing).length < ids.length ? undefined : JSON.stringify(Object.values(standing).map((p) => [p.x, p.y, p.z]));
	const same = read !== undefined && read === probe.lastStanding;
	probe.lastStanding = read;
	return same ? standing : false;
};

/** In the page: where the camera stands, once the scene has rested and two frames in a row place it at the same pose:
 *  a framing that is still easing reads as moving, and a hold keeps one pose throughout. */
const cameraIn = (at: TInPage): TCameraPose | false => {
	const scene = (document.querySelector(at.view) as TViewElement | null)?.scene;
	if (scene === undefined) return false;
	if (document.querySelector(`${at.view} ${at.reading}`)?.getAttribute("aria-busy") !== "false") return false;
	const held = scene.cameraPose();
	if (held === null) return false;
	const probe = window as unknown as { lastPose?: string };
	const read = JSON.stringify([held.p, held.t]);
	const same = read === probe.lastPose;
	probe.lastPose = read;
	return same ? held : false;
};

/** In the page: the entries of the graph's reading, each with the states it reads. */
const readingIn = (at: TInPage): TReadEntry[] =>
	[...document.querySelectorAll<HTMLElement>(`${at.view} ${at.reading} ol > li > [data-node-id]`)].map((entry) => ({
		id: entry.dataset.nodeId ?? "",
		active: entry.getAttribute("aria-current") === "true",
		dimmed: entry.querySelector(at.dimmed) !== null,
		atEdge: entry.querySelector(at.atEdge) !== null,
	}));

export type TMountedPage = Pick<TTestPage, "requested"> & {
	page: Page;
	/** The page's errors. */
	errors(): string[];
	/** Feed a model as the view's host does, and wait for the reading to name every node of it and the scene to rest. */
	feed(quads: readonly TQuadFed[]): Promise<void>;
	/** Wait until the reading names `count` nodes. */
	draws(count: number): Promise<void>;
	/** Wait until what the graph shows stops changing: the reading isn't busy. */
	atRest(): Promise<void>;
	/** The entries of the graph's reading. */
	reading(): Promise<TReadEntry[]>;
	/** How many frames the renderer has drawn since the page loaded. */
	framesDrawn(): Promise<number>;
	/** Wait `frames` animation frames, and return how many frames the renderer drew over them. */
	framesOver(frames: number): Promise<number>;
	/** Select a node the way the app relays a selection, and wait for the reading to state it active. */
	select(id: string): Promise<void>;
	/** Run against the scene itself. The function is serialised into the page, so it doesn't see a closure: what it needs
	 *  travels as `arg`. */
	scene<T, A = undefined>(fn: (scene: TSceneApi, arg: A) => T, arg?: A): Promise<T>;
	/** Where a node draws once the scene has rested and two frames draw it at the same pixel. */
	projection(id: string): Promise<TPixel>;
	/** Where each named node draws once the scene has rested and two frames draw each at the same pixel. */
	projections(ids: readonly string[]): Promise<Record<string, TPixel>>;
	/** The pixels the chip of each named node covers, once the scene has rested and two frames draw each node at the same pixel: as it is drawn, unless `size` states the
	 *  natural size a fit frames it by. */
	chips(ids: readonly string[], size?: TChipSize): Promise<Record<string, TPixelBox>>;
	/** The height in pixels each named node's label is written at, once the scene has rested and two frames draw each node at the same pixel. */
	textHeights(ids: readonly string[]): Promise<Record<string, number>>;
	/** Where each named node stands in the layout's units, once the scene has rested and two frames place each at the same point. */
	places(ids: readonly string[]): Promise<Record<string, TPlace>>;
	/** Where the camera stands, once the scene has rested and two frames in a row place it at the same pose. */
	cameraHeld(): Promise<TCameraPose>;
	/** The zoom at a node: how many pixels one world unit at the node spans on screen. A pan doesn't change it; a zoom does. */
	zoomAt(id: string): Promise<number>;
	/** Drag the pointer from `from` by `dx` pixels across, as a reader pans. */
	drag(from: TPixel, dx: number): Promise<void>;
	/** Turn the wheel at the middle of the canvas by `deltaY`, as a reader zooms, and wait until the page has handled it, from when the scene
	 *  isn't at rest until the camera is. A value below zero brings the camera closer. */
	wheel(deltaY: number): Promise<void>;
	/** Give the view's host `px` pixels of width, and wait until the scene has observed it, from when the scene isn't at rest until it has taken the size. */
	takeWidth(px: number): Promise<void>;
	/** Click the real pointer at a pixel, and return the id of the node the scene opened, or null when it didn't open one.
	 *  The scene opens a node in the click's own task, so the id is set when the click dispatch returns. */
	click(at: TPixel): Promise<string | null>;
	/** Open a node the way its reading's entry does for a keyboard reader: focus the entry of `id` and press Enter. Returns
	 *  the id of the entity pane the activation requested, or null where it requested none. */
	activate(id: string): Promise<string | null>;
	/** What the page's record column holds: the record it opened, and the labels its actions drawer offers. */
	recordColumn(): Promise<TColumnOffers>;
	/** How many `<shu-record-steps>` the graph's own view holds, in either of its media, which is where it would offer a node's steps. */
	stepsHeld(): Promise<number>;
	/** The active-record machine's state in the page, as the bundle holds it. */
	subjectState(): Promise<TSubjectState>;
	/** A pixel inside the view, clear of every node the scene draws, for a press on empty space. `side` names where it lies. */
	emptyPixel(side: "left" | "right"): Promise<TPixel>;
	/** The calls the page made of its site, in order. */
	dispatched(): Promise<string[]>;
	/** The part of the page the canvas covers. The view is larger: its head and its status line are above the canvas, and a node that
	 *  projects there isn't shown. */
	canvasBox(): Promise<{ x: number; y: number; w: number; h: number }>;
	close(): Promise<void>;
};

/** The clustered sample of `quads` that a read whose parameters `asked` states as JSON returns, as an instance's store samples its records. */
function sampleOf(quads: readonly TQuadFed[], asked: string): unknown {
	const { types, ...part } = JSON.parse(asked) as TClusteredQuadsOpts;
	const named = types === undefined ? quads : quads.filter(({ namedGraph }) => types.includes(namedGraph));
	return { ...sliceQuadsPerType(named, part, [], () => undefined), taskStates: { tasks: [] } };
}

/** How long the page has to mount its scene: its entry started, the bundle run and the first frame sized. */
const PAGE_OPEN_TIMEOUT_MS = 30_000;
/** How long a feed of a few hundred nodes has to lay out, and a scene to rest after a change, under a software rasterizer. */
const LAYOUT_TIMEOUT_MS = 45_000;
/** How far a pixel for a press on empty space keeps from every node it could pick. */
const CLEAR_OF_NODES_PX = 48;

/** The page as a test opens it: the page's entry started, the view mounted in a box of `box`, at `deviceScaleFactor`. */
export type TOpenedPage = Pick<TTestPage, "requested"> & { page: Page; errors(): string[]; close(): Promise<void> };

/** What the page's site holds, and what it doesn't serve. */
type TSiteOptions = { holds?: readonly TQuadFed[]; withheld?: ReadonlySet<string> };

/** Opens the page with the view mounted, and waits for its scene to hold a camera and a sized canvas. Where `adapter` is false, the
 *  browser gives the page no WebGL adapter, so no scene is built to wait for: the wait is for the view's own status line. The page's site holds the
 *  records `holds` states, whose sample the view reads, where a test gives them, and doesn't serve the addresses that `withheld` holds at the time of a request. */
export async function openPolymorphicPage(
	opts: TSiteOptions & { external: boolean; box: TBox; column?: boolean; deviceScaleFactor: number; adapter?: boolean },
): Promise<TOpenedPage> {
	const hasAdapter = opts.adapter !== false;
	const html = pageWith(opts.external, opts.box, opts.column ?? false, opts.holds !== undefined);
	const built = await pageBuild();
	const opened = await openTestPage(
		(url, res) => {
			const output = url.startsWith(SERVED_DIR) ? built[join(BUILT_DIR, url.slice(SERVED_DIR.length))] : undefined;
			if (opts.withheld?.has(url)) return false;
			if (url === "/") res.writeHead(200, { "Content-Type": MEDIA_TYPE.html }).end(html);
			else if (output !== undefined) res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(output);
			else if (opts.holds !== undefined && url.startsWith(`${POLYMORPHIC_ROUTE.sample}?`))
				res.writeHead(200, { "Content-Type": MEDIA_TYPE.json }).end(JSON.stringify(sampleOf(opts.holds, decodeURIComponent(url.slice(POLYMORPHIC_ROUTE.sample.length + 1)))));
			else if (url === LABEL_FONT) res.writeHead(200, { "Content-Type": "font/woff" }).end(Buffer.from(bundleFile().labelFont()));
			else if (url.startsWith(`${LABEL_FONT_FALLBACKS}/`)) {
				const response = labelFontResponse(bundleFile(), url.slice(LABEL_FONT_FALLBACKS.length + 1));
				if (response === undefined) return false;
				if ("json" in response) res.writeHead(200, { "Content-Type": MEDIA_TYPE.json }).end(JSON.stringify(response.json));
				else res.writeHead(200, { "Content-Type": "font/woff" }).end(Buffer.from(response.font));
			} else return false;
			return true;
		},
		{ viewport: { width: 1400, height: 900 }, deviceScaleFactor: opts.deviceScaleFactor, initScript: hasAdapter ? undefined : WITHOUT_WEBGL },
	);
	const { url, page, requested, pageErrors, failures, close } = opened;
	try {
		await page.goto(url);
		await page.evaluate(`globalThis.drawnCorners = ${String(drawnCorners)}`);
		await page.waitForFunction(() => document.querySelector("shu-polymorphic-graph-view .view-status") !== null, undefined, { timeout: PAGE_OPEN_TIMEOUT_MS });
		// Without an adapter the page builds no scene, so the scene's camera and canvas are never there to wait for.
		if (!hasAdapter) return { page, requested, errors: () => pageErrors, close };
		await page.waitForFunction(
			() => {
				const fe = document.querySelector("shu-polymorphic-graph-view");
				const scene = fe?.querySelector("a-scene") as (HTMLElement & { camera?: unknown }) | null;
				const canvas = fe?.querySelector("canvas") as HTMLCanvasElement | null;
				return Boolean(scene?.camera && canvas && canvas.width > 0);
			},
			undefined,
			{ timeout: PAGE_OPEN_TIMEOUT_MS },
		);
	} catch (cause) {
		await close();
		throw new Error(
			`the polymorphic page at ${url} didn't mount a scene with a camera and a sized canvas within ${PAGE_OPEN_TIMEOUT_MS} ms (${errorDetail(cause)}). ${failures()} ` +
				"Fix the first error listed; where the lists are empty or hold only the stub's expected 404s, the page was short of CPU, so run the file alone to confirm.",
			{ cause },
		);
	}
	return { page, requested, errors: () => pageErrors, close };
}

type TMountOptions = TSiteOptions & { external?: boolean; column?: boolean; box?: TBox };
export async function mountPolymorphicPage({ external = false, column = false, box = BOX, ...site }: TMountOptions = {}): Promise<TMountedPage> {
	const { page, requested, errors, close } = await openPolymorphicPage({ external, column, box, deviceScaleFactor: 1, ...site });

	const atRest = async (): Promise<void> => {
		await page.waitForFunction((at) => document.querySelector(`${at.view} ${at.reading}`)?.getAttribute("aria-busy") === "false", IN_PAGE, { timeout: LAYOUT_TIMEOUT_MS });
	};
	const draws = async (count: number): Promise<void> => {
		await page.waitForFunction(
			({ at, n }) => new RegExp(`\\b${n} nodes\\b`).test(document.querySelector(`${at.view} ${at.reading} [role="status"]`)?.textContent ?? ""),
			{ at: IN_PAGE, n: count },
			{ timeout: LAYOUT_TIMEOUT_MS },
		);
	};
	const reading = (): Promise<TReadEntry[]> => page.evaluate(readingIn, IN_PAGE);
	const framesDrawn = async (): Promise<number> => (await page.evaluate(`document.querySelector("a-scene").renderer.info.render.frame`)) as number;
	/** Where the named nodes draw, once two frames in a row draw each at the same pixel. */
	const steady = async (ids: readonly string[]): Promise<Record<string, TPixel>> => {
		await atRest();
		const held = await page.waitForFunction(steadyIn, { ids, at: IN_PAGE }, { polling: "raf", timeout: LAYOUT_TIMEOUT_MS });
		return (await held.jsonValue()) as Record<string, TPixel>;
	};
	const projection = async (id: string): Promise<TPixel> => {
		const drawn = (await steady([id]))[id];
		if (drawn === undefined) throw new Error(`node ${id} isn't among the nodes the library draws`);
		return drawn;
	};
	/** The record of the pane the page is next to open, or the node an embedded graph reports to its host, read after `open` drives the press that requests it; null where
	 *  the press requested neither. */
	const openedPane = async (open: () => Promise<void>): Promise<string | null> => {
		await page.evaluate(
			({ pane, node }) => {
				const w = window as unknown as { opened: string | null };
				w.opened = null;
				const opened = ({ pane }: TPaneOpen): string | null => (pane.paneType === "entity" ? pane.id : null);
				document.addEventListener(pane, (e) => (w.opened = opened((e as CustomEvent<TPaneOpen>).detail)), { once: true });
				document.addEventListener(node, (e) => (w.opened = (e as CustomEvent<TPresenterNodeClick>).detail.nodeId), { once: true });
			},
			{ pane: SHU_EVENT.PANE_OPEN, node: SHU_EVENT.GRAPH_NODE_CLICK },
		);
		await open();
		return page.evaluate(() => (window as unknown as { opened: string | null }).opened);
	};
	const click = (at: TPixel): Promise<string | null> => openedPane(() => page.mouse.click(at.x, at.y));
	const activate = (id: string): Promise<string | null> =>
		openedPane(async () => {
			await page.evaluate(({ nid, at }) => document.querySelector<HTMLElement>(`${at.view} ${at.reading} ol > li > [data-node-id="${nid}"]`)?.focus(), { nid: id, at: IN_PAGE });
			await page.keyboard.press("Enter");
		});
	const canvasBox = () =>
		page.evaluate((view) => {
			const canvas = document.querySelector(`${view} canvas`);
			if (canvas === null) throw new Error(`${view} draws no canvas to measure`);
			const { x, y, width: w, height: h } = canvas.getBoundingClientRect();
			return { x, y, w, h };
		}, IN_PAGE.view);

	return {
		page,
		requested,
		errors,
		atRest,
		draws,
		reading,
		framesDrawn,
		async framesOver(frames) {
			const before = await framesDrawn();
			await page.evaluate(
				(n) =>
					new Promise<void>((done) => {
						let left = n;
						const wait = (): void => {
							if (--left > 0) requestAnimationFrame(wait);
							else done();
						};
						requestAnimationFrame(wait);
					}),
				frames,
			);
			return (await framesDrawn()) - before;
		},
		async feed(quads) {
			await page.evaluate(`(${String(sceneIn)})(${JSON.stringify(IN_PAGE.view)}).setModel((${String(modelIn)})(${JSON.stringify(quads)}))`);
			await draws(new Set(quads.map((q) => q.subject)).size);
			await atRest();
		},
		async select(id) {
			await page.evaluate(`(${String(sceneIn)})(${JSON.stringify(IN_PAGE.view)}).setSelectedSubject(${JSON.stringify(id)})`);
			await page.waitForFunction(
				({ nid, at }) => document.querySelector(`${at.view} ${at.reading} ol > li > [data-node-id="${nid}"]`)?.getAttribute("aria-current") === "true",
				{ nid: id, at: IN_PAGE },
				{ timeout: 10_000 },
			);
		},
		scene<T, A = undefined>(fn: (scene: TSceneApi, arg: A) => T, arg?: A): Promise<T> {
			return page.evaluate(`(${String(fn)})((${String(sceneIn)})(${JSON.stringify(IN_PAGE.view)}), ${JSON.stringify(arg ?? null)})`) as Promise<T>;
		},
		projection,
		projections: steady,
		async chips(ids, size = "drawn") {
			await steady(ids);
			return page.evaluate(chipsIn, { ids, size, at: IN_PAGE });
		},
		async textHeights(ids) {
			await steady(ids);
			return page.evaluate(textHeightsIn, { ids, at: IN_PAGE });
		},
		async places(ids) {
			await atRest();
			const held = await page.waitForFunction(placesIn, { ids, at: IN_PAGE }, { polling: "raf", timeout: LAYOUT_TIMEOUT_MS });
			return (await held.jsonValue()) as Record<string, TPlace>;
		},
		async cameraHeld() {
			await atRest();
			const held = await page.waitForFunction(cameraIn, IN_PAGE, { polling: "raf", timeout: LAYOUT_TIMEOUT_MS });
			return (await held.jsonValue()) as TCameraPose;
		},
		async zoomAt(id) {
			const at = await projection(id);
			const zoom = await page.evaluate(
				({ nid, view }) => {
					type TVector = { x: number; y: number; project(camera: unknown): TVector };
					const host = document.querySelector(view);
					const scene = host?.querySelector("a-scene") as (Element & { camera: unknown }) | null;
					const engine = host?.querySelector("[forcegraph]") as Element & {
						components: { forcegraph: { forceGraph: { graphData(): { nodes: Array<{ id: string; x: number; y: number; z: number }> } } } };
					};
					const canvas = host?.querySelector("canvas");
					const n = engine.components.forcegraph.forceGraph.graphData().nodes.find((node) => node.id === nid);
					if (!scene || !canvas || n === undefined) return null;
					const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TVector } } }).AFRAME.THREE;
					const a = new THREE.Vector3(n.x, n.y, n.z).project(scene.camera);
					const b = new THREE.Vector3(n.x + 1, n.y, n.z).project(scene.camera);
					const shown = canvas.getBoundingClientRect();
					return Math.hypot(((b.x - a.x) / 2) * shown.width, ((b.y - a.y) / 2) * shown.height);
				},
				{ nid: id, view: IN_PAGE.view },
			);
			if (zoom === null) throw new Error(`node ${id} drew at (${at.x}, ${at.y}) but the library holds it without a camera or a canvas`);
			return zoom;
		},
		async drag(from, dx) {
			await page.mouse.move(from.x, from.y);
			await page.mouse.down();
			await page.mouse.move(from.x + dx, from.y, { steps: 12 });
			await page.mouse.up();
		},
		async wheel(deltaY) {
			const { x, y, w, h } = await canvasBox();
			await page.mouse.move(x + w / 2, y + h / 2);
			// The browser hands the page a wheel after the call that turns it returns, so the page states when the wheel has passed every listener.
			type TWheelProbe = { wheelHandled: Promise<unknown> };
			await page.evaluate(() => {
				(globalThis as unknown as TWheelProbe).wheelHandled = new Promise((handled) => addEventListener("wheel", handled, { once: true, passive: true })).then(() => undefined);
			});
			await page.mouse.wheel(0, deltaY);
			await page.evaluate(() => (globalThis as unknown as TWheelProbe).wheelHandled);
		},
		takeWidth: (px) =>
			page.evaluate(
				({ px, view }) =>
					new Promise<void>((observed) => {
						const [box, host] = [document.querySelector("#box") as HTMLElement, document.querySelector(`${view} canvas`)?.parentElement];
						if (!host) throw new Error(`${view} has no canvas to resize`);
						box.style.width = `${px}px`;
						// The page reports a size to its observers in the order they began, so this one's report follows the scene's.
						new ResizeObserver((_, observer) => {
							observer.disconnect();
							observed();
						}).observe(host);
					}),
				{ px, view: IN_PAGE.view },
			),
		click,
		activate,
		recordColumn: () => page.evaluate(() => (globalThis as unknown as { recordColumn: () => TColumnOffers }).recordColumn()),
		stepsHeld: () => page.evaluate((view) => document.querySelectorAll(`${view} shu-record-steps`).length, IN_PAGE.view),
		subjectState: () =>
			page.evaluate<TSubjectState, typeof SHARED_CELLS_KEY>((key) => {
				const subject = globalThis[key]?.currentSubject;
				if (!subject) throw new Error(`the page doesn't hold the current subject's cell at ${key}`);
				return subject.signal.get();
			}, SHARED_CELLS_KEY),
		async emptyPixel(side) {
			const drawn = Object.values(await steady((await reading()).map((entry) => entry.id)));
			const found = await page.evaluate(
				({ nodes, clearPx, side, view }) => {
					const box = (document.querySelector("#box") as HTMLElement).getBoundingClientRect();
					const columns = Array.from({ length: Math.floor(box.width / 24) }, (_, i) => box.left + 12 + i * 24);
					for (const x of side === "right" ? columns.reverse() : columns)
						for (let y = box.bottom - 12; y > box.top + box.height / 2; y -= 24) {
							const under = document.elementFromPoint(x, y);
							if (under?.tagName === "CANVAS" && under.closest(view) && nodes.every((p) => Math.hypot(p.x - x, p.y - y) > clearPx)) return { x, y };
						}
					return null;
				},
				{ nodes: drawn, clearPx: CLEAR_OF_NODES_PX, side, view: IN_PAGE.view },
			);
			if (found === null) throw new Error(`the view lacks a pixel on its ${side} clear of its ${drawn.length} nodes by ${CLEAR_OF_NODES_PX}px`);
			return found;
		},
		dispatched: () => page.evaluate((key) => (globalThis as unknown as Record<string, string[]>)[key] ?? [], DISPATCHED_KEY),
		canvasBox,
		close,
	};
}
