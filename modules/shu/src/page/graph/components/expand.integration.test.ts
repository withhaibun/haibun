/**
 * A graph embedded in a view, expanded in place in a real browser: a press on its empty space, or its control, shows it in the whole window, and each node
 * stays at the pixel of the page it was drawn at, on the way out and on the way back. The scene is the one the reader was on, so its canvas isn't made again.
 */
import { beforeAll, beforeEach, expect, test } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { VIEW } from "../domains/views.js";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TPixel } from "../../../test/polymorphic-page.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

const NODES = Array.from({ length: 9 }, (_, i) => `record ${i} of a goal`);
const EXPAND = targetSelector(SHU_TARGETS["polymorphic-expand"]);
const FIT = targetSelector(SHU_TARGETS["polymorphic-fit"]);
/** How far a node may draw from its pixel: less than one a reader sees. */
const STILL_PX = 1;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage({ external: true, box: { width: 620, height: 380 } });
	await mounted.page.locator("#box").evaluate((box) => Object.assign(box.style, { left: "310px", top: "240px" }));
	await mounted.page.evaluate(() => Object.assign(window, { madeFirst: document.querySelector("a-scene canvas") }));
	await mounted.feed(quadsNamed(NODES));
	return () => mounted.close();
}, 90_000);

beforeEach(async () => {
	if (await expanded()) await mounted.page.keyboard.press("Escape");
	await mounted.page.click(FIT);
});

const expanded = async (): Promise<boolean> => (await mounted.page.getAttribute(EXPAND, "aria-pressed")) === "true";
const inWindow = async (): Promise<boolean> => {
	const { x, w, y, h } = await mounted.canvasBox();
	const { width, height } = mounted.page.viewportSize() ?? { width: 0, height: 0 };
	return x === 0 && w === width && y + h === height;
};
/** The greatest distance a node draws from where it drew before, in pixels. */
const moved = (now: Record<string, TPixel>, before: Record<string, TPixel>): number =>
	Math.max(...Object.entries(now).map(([id, { x, y }]) => Math.hypot(x - (before[id]?.x ?? Number.NaN), y - (before[id]?.y ?? Number.NaN))));

test("a press on the empty space of an embedded graph shows it in the whole window, and Escape returns it, with each node at its pixel", { timeout: 60_000 }, async () => {
	const at = await mounted.projections(NODES);
	const ground = await mounted.emptyPixel("right");
	expect(await mounted.click(ground), "the press opens no node").toBeNull();
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
	expect([await expanded(), await inWindow()]).toEqual([true, true]);
	await mounted.page.keyboard.press("Escape");
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
	expect([await expanded(), await inWindow()]).toEqual([false, false]);
	expect(
		await mounted.page.evaluate(() => (window as unknown as { madeFirst: Element }).madeFirst === document.querySelector("a-scene canvas")),
		"the canvas is the one the scene was made with",
	).toBe(true);
});

test("the control expands the graph and returns it, and the picture is drawn in the frame it takes its size", { timeout: 60_000 }, async () => {
	const at = await mounted.projections(NODES);
	const drawnAt = (): Promise<number> => mounted.framesDrawn();
	const before = await drawnAt();
	await mounted.page.click(EXPAND);
	expect(await drawnAt()).toBeGreaterThan(before);
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
	await mounted.page.click(EXPAND);
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
});

test("the selected record of an expanded graph stays at its pixel as the view changes", { timeout: 60_000 }, async () => {
	const first = itemAt(NODES, 0);
	await mounted.page.click(EXPAND);
	await mounted.select(first);
	const at = await mounted.projections([first]);
	for (const viewType of [VIEW.lr, VIEW.force]) {
		await mounted.scene((scene, view) => scene.setConfig({ viewType: view }), viewType);
		expect(moved(await mounted.projections([first]), at), viewType).toBeLessThan(STILL_PX);
	}
	await mounted.scene((scene) => scene.setSelectedSubject(null));
});

/** The canvas's size and the size of the scene's element around it, read in the task that ran `change`, before a frame or a timer. */
const sizesAsItChanges = (change: "expand" | "resize"): Promise<{ canvas: number[]; host: number[] }> =>
	mounted.page.evaluate(
		({ change, control }) => {
			const found = (selector: string): HTMLElement => {
				const el = document.querySelector<HTMLElement>(selector);
				if (el === null) throw new Error(`the page holds no ${selector}`);
				return el;
			};
			if (change === "expand") found(control).click();
			else found("#box").style.width = "500px";
			const size = (el: Element): number[] => [el.getBoundingClientRect().width, el.getBoundingClientRect().height];
			return { canvas: size(found("a-scene canvas")), host: size(found("#polymorphic-canvas")) };
		},
		{ change, control: EXPAND },
	);

test("the canvas takes its host's size as the host takes it, so no frame shows the picture stretched", { timeout: 60_000 }, async () => {
	const expanding = await sizesAsItChanges("expand");
	expect(expanding.canvas).toEqual(expanding.host);
	await mounted.page.keyboard.press("Escape");
	const resized = await sizesAsItChanges("resize");
	expect(resized.canvas).toEqual(resized.host);
	await mounted.page.locator("#box").evaluate((box) => Object.assign(box.style, { width: "620px" }));
});

test("a drag pans an expanded graph by the pixels the pointer moves, and the pan stands as the graph returns", { timeout: 60_000 }, async () => {
	await mounted.page.click(EXPAND);
	const at = await mounted.projections(NODES);
	const from = await mounted.emptyPixel("left");
	await mounted.drag(from, 60);
	const panned = await mounted.projections(NODES);
	const first = itemAt(NODES, 0);
	expect(itemAt([panned[first]], 0)?.x).toBeCloseTo((at[first]?.x ?? 0) + 60, -1);
	await mounted.page.keyboard.press("Escape");
	expect(moved(await mounted.projections(NODES), panned)).toBeLessThan(STILL_PX);
});

test("Fit fits the graph to the whole window, and the graph is fitted to its view as it returns", { timeout: 60_000 }, async () => {
	const at = await mounted.projections(NODES);
	await mounted.page.click(EXPAND);
	await mounted.page.click(FIT);
	const fitted = await mounted.chips(NODES, "natural");
	const { x, y, w, h } = await mounted.canvasBox();
	const [left, right] = [Math.min(...Object.values(fitted).map((c) => c.left)), Math.max(...Object.values(fitted).map((c) => c.right))];
	const [top, bottom] = [Math.min(...Object.values(fitted).map((c) => c.top)), Math.max(...Object.values(fitted).map((c) => c.bottom))];
	expect(Math.abs((left + right) / 2 - (x + w / 2)), "centred across the window").toBeLessThan(w / 20);
	expect(Math.max((right - left) / w, (bottom - top) / h), "as large as the window allows").toBeGreaterThan(0.5);
	expect(left >= x && right <= x + w && top >= y && bottom <= y + h).toBe(true);
	await mounted.page.keyboard.press("Escape");
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
});

test("a pointer picks a node of an expanded graph at the pixel the node is drawn at", { timeout: 60_000 }, async () => {
	await mounted.page.click(EXPAND);
	const [first] = Object.values(await mounted.chips([itemAt(NODES, 0)]));
	if (first === undefined) throw new Error("the page draws no chip for the node");
	expect(await mounted.click({ x: (first.left + first.right) / 2, y: (first.top + first.bottom) / 2 })).toBe(itemAt(NODES, 0));
});

test("a window that changes its size while a graph is expanded leaves each node at its pixel, and the graph returns to its view as it was", { timeout: 60_000 }, async () => {
	const at = await mounted.projections(NODES);
	await mounted.page.click(EXPAND);
	const before = mounted.page.viewportSize();
	if (before === null) throw new Error("the browser states no size of its window");
	await mounted.page.setViewportSize({ width: 1100, height: 700 });
	expect(await inWindow()).toBe(true);
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
	await mounted.page.setViewportSize(before);
	await mounted.page.keyboard.press("Escape");
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
});

test("a reader who asks for reduced motion sees the same picture, since neither change is animated", { timeout: 60_000 }, async () => {
	await mounted.page.emulateMedia({ reducedMotion: "reduce" });
	const at = await mounted.projections(NODES);
	await mounted.page.click(EXPAND);
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
	await mounted.page.click(EXPAND);
	expect(moved(await mounted.projections(NODES), at)).toBeLessThan(STILL_PX);
	await mounted.page.emulateMedia({ reducedMotion: null });
});

test("a press on a node of an expanded graph returns the graph to its view, where the pane the node opens is seen", { timeout: 60_000 }, async () => {
	await mounted.page.click(EXPAND);
	const first = itemAt(NODES, 0);
	expect(await mounted.activate(first)).toBe(first);
	expect(await expanded()).toBe(false);
});
