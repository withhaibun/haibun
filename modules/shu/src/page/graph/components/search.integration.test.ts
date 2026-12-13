/**
 * A browser test of the polymorphic graph's search: a word two of a scene's nodes hold finds both, and the scene draws ONE
 * virtual node that states the words and is linked to each node it found. No node lights and none dims, so a monochrome or
 * colour-blind reader reads a found node by its link to the search node. The camera frames the found nodes' bounds so they fit
 * the canvas, and a found node the view leaves behind comes into it as a chip at the view's edge, which the reading states.
 * Clearing the field removes the node and its links and restores the view and the camera's last framing.
 */
import type { Page } from "playwright";
import { mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";
import { afterAll, beforeAll, expect, test } from "vitest";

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
}, 120_000);

afterAll(() => mounted?.close());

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
	const box = await mounted.box();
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
	await mounted.wheel(-3000); // zoom in, so the viewport no longer holds the whole graph
	const box = await mounted.box();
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
	await mounted.wheel(-2500); // zoom in on the frame: the view leaves a found node behind
	await mounted.atRest();
	const box = await mounted.box();
	const left = outside(box, await mounted.projections(WIDE), WIDE);
	expect(left.length, "the zoomed view leaves at least one found node behind").toBeGreaterThan(0);
	// The camera comes to rest, the search's node re-reads the view, and the reading states each found node it holds at the edge.
	await expect
		.poll(
			async () =>
				(await mounted.reading())
					.filter((e) => e.atEdge)
					.map((e) => e.id)
					.sort(),
			{ timeout: 60_000 },
		)
		.toEqual([...left].sort());
	await field(mounted).fill("");
	await foundCount(mounted.page, 0);
	await mounted.atRest();
}, 180_000);

test("a search also matches the text a node's record states, not only its label", async () => {
	await mounted.feed([
		...quadsNamed([...IDS, "quiet-1"]),
		{ subject: "quiet-1", namedGraph: "Note", predicate: "body", object: "the hiddenword note", timestamp: 0, accessLevel: "private" as const },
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
