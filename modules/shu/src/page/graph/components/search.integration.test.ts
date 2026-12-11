/**
 * A browser test of the polymorphic graph's search: a word two of a scene's nodes hold finds both, lights and glows them,
 * dims every other node, frames the found nodes' bounds so both fit the canvas, states "2 found", and clearing the field
 * restores the view and the camera's last framing.
 */
import type { Page } from "playwright";
import { mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";
import { afterAll, beforeAll, expect, test } from "vitest";

const IDS = ["trail-a", "trail-b", "dock-c"] as const;
const FEED = quadsNamed(IDS);
const SEARCH = "trail";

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

test("a search finds the nodes holding its words, lights and frames them, and clearing restores the view", async () => {
	const field = mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]');
	await field.fill(SEARCH);
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("2 found"),
		undefined,
		{ timeout: 60_000 },
	);
	const state = await searchState(mounted.page);
	expect(state.words).toBe(SEARCH);
	const glowing = await mounted.scene((scene) => (scene as unknown as { glowIds(): string[] }).glowIds());
	expect(glowing.sort()).toEqual(["trail-a", "trail-b"]);
	const reading = await mounted.reading();
	expect(reading.filter((e) => e.dimmed).map((e) => e.id)).toEqual(["dock-c"]);
	const box = await mounted.box();
	const found = await mounted.projections(["trail-a", "trail-b"]);
	for (const id of ["trail-a", "trail-b"]) {
		expect(found[id]?.x ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.x);
		expect(found[id]?.x ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.x + box.w);
		expect(found[id]?.y ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.y);
		expect(found[id]?.y ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.y + box.h);
	}
	await field.fill("");
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("0 found"),
		undefined,
		{ timeout: 60_000 },
	);
	const after = await mounted.reading();
	expect(
		after.filter((e) => e.dimmed),
		"clearing restores the view",
	).toEqual([]);
}, 180_000);

test("a search frames a found set wider than the viewport: the camera zooms out until every found node fits", async () => {
	await mounted.feed(quadsNamed([...IDS, ...Array.from({ length: 20 }, (_, i) => `pad-${i}`), "distant-a", "distant-b"]));
	await mounted.draws(25);
	await mounted.wheel(-3000); // zoom in, so the viewport no longer holds the whole graph
	const box = await mounted.box();
	const before = await mounted.projections(["distant-a", "distant-b"]);
	const outside = (["distant-a", "distant-b"] as const).filter((id) => {
		const p = before[id];
		return p === undefined || p.x < box.x || p.x > box.x + box.w || p.y < box.y || p.y > box.y + box.h;
	});
	expect(outside.length, "the viewport holds neither or one of the found nodes before the search").toBeGreaterThan(0);
	await mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]').fill("distant");
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("2 found"),
		undefined,
		{ timeout: 60_000 },
	);
	const glowing = await mounted.scene((scene) => (scene as unknown as { glowIds(): string[] }).glowIds());
	expect(glowing.sort()).toEqual(["distant-a", "distant-b"]);
	const reading = await mounted.reading();
	expect(reading.filter((e) => e.dimmed).length, "every other node dims").toBe(23);
	const after = await mounted.projections(["distant-a", "distant-b"]);
	for (const id of ["distant-a", "distant-b"]) {
		expect(after[id]?.x ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.x);
		expect(after[id]?.x ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.x + box.w);
		expect(after[id]?.y ?? -1, `${id} fits the canvas`).toBeGreaterThanOrEqual(box.y);
		expect(after[id]?.y ?? -1, `${id} fits the canvas`).toBeLessThanOrEqual(box.y + box.h);
	}
	await mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]').fill("");
	await mounted.atRest();
}, 180_000);

test("a search also matches the text a node's record states, not only its label", async () => {
	await mounted.feed([
		...quadsNamed([...IDS, "quiet-1"]),
		{ subject: "quiet-1", namedGraph: "Note", predicate: "body", object: "the hiddenword note", timestamp: 0, accessLevel: "private" as const },
	]);
	await mounted.draws(4);
	await mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]').fill("hiddenword");
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("1 found"),
		undefined,
		{ timeout: 60_000 },
	);
	const glowing = await mounted.scene((scene) => (scene as unknown as { glowIds(): string[] }).glowIds());
	expect(glowing).toEqual(["quiet-1"]);
	await mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]').fill("");
	await mounted.atRest();
}, 180_000);

test("clearing the search restores the framing the reader had, not the last keystroke's", async () => {
	await mounted.feed(quadsNamed(IDS));
	await mounted.draws(IDS.length);
	await mounted.atRest();
	const field = mounted.page.locator('shu-graph-filter [data-concern="shu:graph-filter-search"]');
	const pose = () =>
		mounted.scene((scene) =>
			(scene as unknown as { cameraCtl: { capturePose(): { t: { x: number; y: number; z: number }; p: { x: number; y: number; z: number } } | null } }).cameraCtl.capturePose(),
		);
	const before = await pose();
	if (before === null) throw new Error("the camera's orbit isn't live");
	await field.fill("t");
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("2 found"),
		undefined,
		{ timeout: 60_000 },
	);
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search"]') as HTMLInputElement | undefined)?.value === "t",
		undefined,
		{ timeout: 10_000 },
	);
	const afterFirst = await pose();
	expect(afterFirst, "the framing of the first search differs").not.toEqual(before);
	await field.fill("trail");
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("2 found"),
		undefined,
		{ timeout: 60_000 },
	);
	await field.fill("");
	await mounted.page.waitForFunction(
		() => (document.querySelector("shu-graph-filter")?.shadowRoot?.querySelector('[data-concern="shu:graph-filter-search-count"]')?.textContent ?? "").startsWith("0 found"),
		undefined,
		{ timeout: 60_000 },
	);
	await mounted.atRest();
	const restored = await pose();
	if (restored === null) throw new Error("the camera's orbit isn't live");
	for (const axis of ["x", "y", "z"] as const) {
		expect(restored.t[axis], `the target's ${axis} returns`).toBeCloseTo(before.t[axis], 6);
		expect(restored.p[axis], `the position's ${axis} returns`).toBeCloseTo(before.p[axis], 6);
	}
}, 180_000);
