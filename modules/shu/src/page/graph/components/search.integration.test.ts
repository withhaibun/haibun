/**
 * A browser test of the polymorphic graph's search: a word two of a scene's nodes hold finds both, and the scene draws ONE
 * virtual node that states the words and is linked to each node it found. No node lights and none dims, so a monochrome or
 * colour-blind reader reads a found node by its link to the search node. The camera frames the found nodes' bounds so they fit
 * the canvas, and a found node the view leaves behind comes into it as a chip at the view's edge, which the reading states.
 * Clearing the field removes the node and its links and restores the view and the camera's last framing.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TDrawnCorners } from "../../../test/polymorphic-page.js";
import { beforeAll, expect, test } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const IDS = ["trail-a", "trail-b", "dock-c"] as const;
const FEED = quadsNamed(IDS);
const SEARCH = "trail";
const WIDE = ["distant-a", "distant-b"] as const;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(FEED);
	await mounted.draws(IDS.length);
	await mounted.page.click('shu-polymorphic-graph-view [data-concern="shu:polymorphic-settings"][data-concern-key="filters"]');
	await mounted.page.waitForSelector('shu-graph-filter [data-concern="shu:graph-filter-search"]', { timeout: 30_000 });
	return () => mounted.close();
}, 120_000);

/** The filter's search field and its count, read through the filter's own shadow root. */
const searchState = (page: Page): Promise<{ words: string; count: string }> =>
	page.evaluate(() => {
		const f = document.querySelector("shu-graph-filter")?.shadowRoot;
		return {
			words: f?.querySelector<HTMLInputElement>('[data-concern="shu:graph-filter-search"]')?.value ?? "no-field",
			count: f?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "no-count",
		};
	});

/** The node the scene draws for the search now: the words it states and the ids it links, undefined where it draws none. */
const searchNode = (mounted: TMountedPage) => mounted.scene((scene) => scene.searchNode());

/** Wait for the filter to state this many nodes found. */
const foundCount = (page: Page, count: number) =>
	page.waitForFunction(
		(want) =>
			(document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith(`${want} found`),
		count,
		{ timeout: 60_000 },
	);

/** Which of these nodes the canvas doesn't show. */
const outside = (box: { x: number; y: number; w: number; h: number }, projections: Record<string, { x: number; y: number }>, ids: readonly string[]) =>
	ids.filter((id) => {
		const p = projections[id];
		return p === undefined || p.x < box.x || p.x > box.x + box.w || p.y < box.y || p.y > box.y + box.h;
	});

const field = (mounted: TMountedPage) => mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]');
/** A box the picture draws, in client pixels. */
type TPixelBox = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: TPixelBox, b: TPixelBox): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** Nine found nodes and three the search leaves out: a chip set among the found marks would lie over one of them. */
const CLEARED = Array.from({ length: 9 }, (_, i) => `cleared-${i}`);
const LEFT_OUT = ["border-1", "border-2", "border-3"];

/** In the page: the box the search's chip draws, the box each named node's mark draws, and the canvas that draws them, all in
 *  client pixels. Both are read off what the picture draws: a node's mark is what its own object holds, the chip is the object
 *  that reads the search's words, and each box is the meshes they hold carried through the camera, so a dashed spoke or chip
 *  outline doesn't widen the box it measures. */
const drawnBoxes = (mounted: TMountedPage, words: string, ids: readonly string[]): Promise<{ chip: TPixelBox | null; marks: Record<string, TPixelBox>; canvas: TPixelBox }> =>
	mounted.page.evaluate(
		({ view, words, ids }) => {
			type TVec3 = { project(camera: unknown): { x: number; y: number; z: number } };
			type TPoint = { x: number; y: number; z: number };
			type TBox3 = { min: TPoint; max: TPoint; setFromObject(object: unknown): TBox3; setFromPoints(points: TPoint[]): TBox3; union(other: TBox3): TBox3; isEmpty(): boolean };
			type TObject = { isMesh?: boolean; text?: string; parent?: TObject; traverse(fn: (o: TObject) => void): void };
			type TVisual = { object: unknown };
			type TNode = { id: string; __visual?: TVisual };
			const { THREE } = (globalThis as unknown as { AFRAME: { THREE: { Box3: new () => TBox3; Vector3: new (x: number, y: number, z: number) => TVec3 } } }).AFRAME;
			const viewEl = document.querySelector(view) as (HTMLElement & { scene?: { nodeMap: Map<string, TNode>; searchOverlay: { visuals(): readonly TVisual[] } } }) | null;
			const frame = viewEl?.querySelector("a-scene") as (Element & { object3D: TObject; camera: unknown }) | null;
			const surface = viewEl?.querySelector("canvas")?.getBoundingClientRect();
			if (viewEl?.scene === undefined || frame === null || surface === undefined) throw new Error(`${view} draws no scene and canvas to measure`);
			const meshesOf = (visual: TVisual): TBox3 => {
				let held = new THREE.Box3().setFromPoints((globalThis as unknown as TDrawnCorners).drawnCorners(visual));
				(visual.object as TObject).traverse((o) => {
					if (o.isMesh !== true) return;
					const box = new THREE.Box3().setFromObject(o);
					if (!box.isEmpty()) held = held.union(box);
				});
				return held;
			};
			// The box of what an object draws: every corner of it through the camera, so the box is the picture's, not the layout's.
			const drawnBy = (visual: TVisual | undefined): TPixelBox | null => {
				if (visual === undefined) return null;
				const held = meshesOf(visual);
				const [lo, hi] = [
					{ x: Infinity, y: Infinity },
					{ x: -Infinity, y: -Infinity },
				];
				for (const x of [held.min.x, held.max.x])
					for (const y of [held.min.y, held.max.y])
						for (const z of [held.min.z, held.max.z]) {
							const ndc = new THREE.Vector3(x, y, z).project(frame.camera);
							const at = { x: surface.left + ((ndc.x + 1) / 2) * surface.width, y: surface.top + ((1 - ndc.y) / 2) * surface.height };
							lo.x = Math.min(lo.x, at.x);
							lo.y = Math.min(lo.y, at.y);
							hi.x = Math.max(hi.x, at.x);
							hi.y = Math.max(hi.y, at.y);
						}
				return { left: lo.x, top: lo.y, right: hi.x, bottom: hi.y };
			};
			/** The chip that reads `label`: the one whose object holds its text and the chip's frame. */
			const chipReading = (label: string): TVisual | undefined => {
				let found: TObject | undefined;
				frame.object3D.traverse((o) => {
					if (found === undefined && o.text === label) found = o.parent;
				});
				return viewEl.scene?.searchOverlay.visuals().find(({ object }) => object === found);
			};
			const marks: Record<string, TPixelBox> = {};
			for (const id of ids) {
				const box = drawnBy(viewEl.scene.nodeMap.get(id)?.__visual);
				if (box !== null) marks[id] = box;
			}
			return {
				chip: drawnBy(chipReading(words)),
				marks,
				canvas: { left: surface.left, top: surface.top, right: surface.left + surface.width, bottom: surface.top + surface.height },
			};
		},
		{ view: "shu-polymorphic-graph-view", words, ids },
	);

/** What the picture draws for a search: its chip, and the marks of the nodes it found, with the chip neither over a found mark
 *  nor past the canvas. */
const drawnSearch = async (mounted: TMountedPage, words: string, ids: readonly string[]) => {
	const { chip, marks, canvas } = await drawnBoxes(mounted, words, ids);
	if (chip === null) throw new Error(`the picture draws no chip for "${words}" to measure`);
	/** A found node's mark: a search that leaves one of them undrawn leaves the overlap it asserts unmeasured. */
	const markOf = (id: string): TPixelBox => {
		const mark = marks[id];
		if (mark === undefined) throw new Error(`the found node ${id} draws no mark to measure`);
		return mark;
	};
	const wholeOnCanvas = (box: TPixelBox): boolean => box.left >= canvas.left && box.right <= canvas.right && box.top >= canvas.top && box.bottom <= canvas.bottom;
	expect(Object.keys(marks).sort(), "every found node draws a mark to measure").toEqual([...ids].sort());
	for (const id of ids) expect(overlaps(chip, markOf(id)), `the search's chip lies over no found node (${id})`).toBe(false);
	expect(wholeOnCanvas(chip), "the chip reads whole inside the picture").toBe(true);
	return chip;
};

/** What a reader reads beside these assertions: the picture the search draws, written to the temporary folder under the name of
 *  the state it shows. */
const capture = (mounted: TMountedPage, state: string): Promise<unknown> => mounted.page.screenshot({ path: join(tmpdir(), `graph-search-${state}.png`) });

test("a search draws one node that links the nodes it found, frames them, and clearing removes it", async () => {
	await field(mounted).fill(SEARCH);
	await foundCount(mounted.page, 2);
	expect((await searchState(mounted.page)).words, "the field holds the words").toBe(SEARCH);
	expect((await searchNode(mounted))?.found.sort(), "the scene draws the search's node, linked to each node it found").toEqual(["trail-a", "trail-b"]);
	expect((await searchNode(mounted))?.words, "the node states the search's words").toBe(SEARCH);
	const reading = await mounted.reading();
	expect(
		reading.filter((e) => e.dimmed),
		"no node dims to mark a found one",
	).toEqual([]);
	const box = await mounted.canvasBox();
	const found = await mounted.projections(["trail-a", "trail-b"]);
	for (const id of ["trail-a", "trail-b"]) {
		expect(found[id]?.x ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.x);
		expect(found[id]?.x ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.x + box.w);
		expect(found[id]?.y ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.y);
		expect(found[id]?.y ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.y + box.h);
	}
	await field(mounted).fill("");
	await foundCount(mounted.page, 0);
	expect(await searchNode(mounted), "clearing removes the search's node and its links").toBeUndefined();
	expect(
		(await mounted.reading()).filter((e) => e.dimmed),
		"clearing restores the view",
	).toEqual([]);
}, 180_000);

test("a search frames a found set wider than the viewport: the camera zooms out until every found node fits", async () => {
	await mounted.feed(quadsNamed([...IDS, ...Array.from({ length: 20 }, (_, i) => `pad-${i}`), ...WIDE]));
	await mounted.draws(25);
	// The zoom is taken on a scene at rest: a wheel that lands while the feed still lays out is undone by the fit that follows it.
	await mounted.atRest();
	// The layout places a node anew on each mount, so either found node may lie in the middle. At this zoom the viewport is narrower than the
	// space the layout keeps between two nodes, so it doesn't hold both.
	await mounted.wheel(-6000);
	// The wheel sends its pointer to the middle of the view, where it hovers whatever node draws there and a focus dims that
	// node's surroundings: the pointer leaves the canvas, so what dims afterwards is what a search dims.
	await mounted.page.mouse.move(2, 2);
	const box = await mounted.canvasBox();
	expect(outside(box, await mounted.projections(WIDE), WIDE).length, "the viewport holds neither or one of the found nodes before the search").toBeGreaterThan(0);
	await field(mounted).fill("distant");
	await foundCount(mounted.page, 2);
	expect((await searchNode(mounted))?.found.sort(), "the node links the two found nodes alone").toEqual([...WIDE].sort());
	expect((await mounted.reading()).filter((e) => e.dimmed).length, "no other node dims").toBe(0);
	const after = await mounted.projections(WIDE);
	for (const id of WIDE) {
		expect(after[id]?.x ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.x);
		expect(after[id]?.x ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.x + box.w);
		expect(after[id]?.y ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.y);
		expect(after[id]?.y ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.y + box.h);
	}
}, 180_000);

test("a found node the view leaves behind comes into it as a chip at the view's edge", async () => {
	expect(await searchNode(mounted), "the search of the wider set still draws its node").toBeDefined();
	await mounted.atRest();
	await mounted.wheel(-2500); // zoom in on the frame: the view leaves a found node behind
	await mounted.atRest();
	const box = await mounted.canvasBox();
	const left = outside(box, await mounted.projections(WIDE), WIDE);
	const atEdge = (await mounted.reading()).filter((e) => e.atEdge).map((e) => e.id);
	expect(left.length, "the zoomed view leaves at least one found node behind").toBeGreaterThan(0);
	expect(atEdge.sort(), "the reading states each found node the view leaves behind at the edge").toEqual(left.sort());
	await field(mounted).fill("");
	await foundCount(mounted.page, 0);
	await mounted.atRest();
}, 180_000);

test("a search also matches the text a node's record states, not only its label", async () => {
	await mounted.feed([
		...quadsNamed([...IDS, "quiet-1"]),
		{ subject: "quiet-1", namedGraph: "Note", predicate: "body", object: "the hiddenword note", timestamp: 0, accessLevel: Access.confidential },
	]);
	await mounted.draws(4);
	await field(mounted).fill("hiddenword");
	await foundCount(mounted.page, 1);
	expect((await searchNode(mounted))?.found, "the node links the one node whose record states the word").toEqual(["quiet-1"]);
	await field(mounted).fill("");
	await mounted.atRest();
}, 180_000);

test("clearing the search restores the framing the reader had, not the last keystroke's", async () => {
	await mounted.feed(quadsNamed(IDS));
	await mounted.draws(IDS.length);
	await mounted.atRest();
	const fieldOf = field(mounted);
	const pose = () =>
		mounted.scene((scene) =>
			(scene as unknown as { cameraCtl: { capturePose(): { t: { x: number; y: number; z: number }; p: { x: number; y: number; z: number } } | null } }).cameraCtl.capturePose(),
		);
	const before = await pose();
	if (before === null) throw new Error("the camera's orbit isn't live");
	await fieldOf.fill("t");
	await foundCount(mounted.page, 2);
	const afterFirst = await pose();
	expect(afterFirst, "the framing of the first search differs").not.toEqual(before);
	await fieldOf.fill("trail");
	await foundCount(mounted.page, 2);
	await fieldOf.fill("");
	await foundCount(mounted.page, 0);
	await mounted.atRest();
	const restored = await pose();
	if (restored === null) throw new Error("the camera's orbit isn't live");
	for (const axis of ["x", "y", "z"] as const) {
		expect(restored.t[axis], `the target's ${axis} returns`).toBeCloseTo(before.t[axis], 6);
		expect(restored.p[axis], `the position's ${axis} returns`).toBeCloseTo(before.p[axis], 6);
	}
}, 180_000);

test("a search of one node draws its chip clear of the mark the reader searched for", async () => {
	await field(mounted).fill("dock");
	await foundCount(mounted.page, 1);
	await mounted.atRest();
	expect((await searchNode(mounted))?.found, "one node found").toEqual(["dock-c"]);
	// The old rule stood the chip on the node the reader searched for, so these measurements are what the clearance rule changed.
	await drawnSearch(mounted, "dock", ["dock-c"]);
	await capture(mounted, "clear-of-one-found-node");
}, 180_000);

test("a search of many nodes draws its chip clear of every found mark among them", async () => {
	await field(mounted).fill("");
	await foundCount(mounted.page, 0);
	await mounted.feed(quadsNamed([...CLEARED, ...LEFT_OUT]));
	await mounted.draws(CLEARED.length + LEFT_OUT.length);
	await mounted.atRest();
	await field(mounted).fill("cleared");
	await foundCount(mounted.page, CLEARED.length);
	await mounted.atRest();
	expect((await searchNode(mounted))?.found.sort(), "the search found the nine cleared nodes alone").toEqual([...CLEARED].sort());
	// Nine marks spread across the picture: the chip stands beyond the whole extent, over none of them.
	await drawnSearch(mounted, "cleared", CLEARED);
	await capture(mounted, "clear-of-many-found-nodes");
	await field(mounted).fill("");
	await foundCount(mounted.page, 0);
}, 180_000);
