/**
 * The marks of the objects outside the picture, in a real browser. The record the reader selected stays where it is on the screen as the view changes,
 * so some of the records it is linked to may lie outside the picture. Each of those is marked at the picture's edge, as a hover marks them, for as long
 * as the record is selected, and can be selected by its mark.
 */
import { beforeAll, expect, test } from "vitest";
import { SHU_TAG } from "../../../domains/elements.js";
import { NEAR_ENLARGEMENT } from "../derivations/offscreen-layout.js";
import { VIEW } from "../domains/views.js";
import { BOX, mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed, type TDrawnCorners } from "../../../test/polymorphic-page.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const [SELECTED, UNLINKED] = ["selected", "unlinked"];
const LINKED = Array.from({ length: 6 }, (_, i) => `linked-${i}`);
const QUADS: TQuadFed[] = [
	...quadsNamed([SELECTED, UNLINKED, ...LINKED]),
	...LINKED.map(
		(object): TQuadFed => ({ subject: SELECTED, namedGraph: "Email", predicate: "inReplyTo", object, objectType: "Email", timestamp: 0, accessLevel: Access.confidential }),
	),
];
/** A turn of the wheel that brings the camera eight times closer to the middle of the picture. */
const ZOOM_IN_WHEEL = -4000;
/** How far, in pixels, a record may be drawn from where it was for it to have stayed. */
const HELD_PX = 2;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(QUADS);
	return () => mounted.close();
}, 90_000);

/** The records that the reading states are shown at the picture's edge. */
const atEdge = async (): Promise<string[]> => (await mounted.reading()).filter((entry) => entry.atEdge).map(({ id }) => id);
/** The records of `ids` that the canvas doesn't show. */
const outside = async (ids: readonly string[]): Promise<string[]> => {
	const [{ x, y, w, h }, drawn] = [await mounted.canvasBox(), await mounted.projections(ids)];
	return Object.entries(drawn).flatMap(([id, at]) => (at.x < x || at.x > x + w || at.y < y || at.y > y + h ? [id] : []));
};
type TPixelBox = { left: number; right: number; top: number; bottom: number };
/** The pixels that the chip of each mark covers, to a hundredth, by the id of its object, once the scene has rested: the selected record's marks, or a search's. */
async function markBoxes(of: "offscreenObjects" | "searchOverlay" = "offscreenObjects"): Promise<Record<string, TPixelBox>> {
	await mounted.atRest();
	return mounted.page.evaluate(
		({ tag, of }) => {
			type TVector = { x: number; y: number; project(camera: unknown): TVector };
			const view = document.querySelector(tag) as unknown as Element & { scene: Record<string, { shown?: { objects: ReadonlySet<string> }; visuals(): readonly unknown[] }> };
			const { camera } = view.querySelector("a-scene") as Element & { camera: unknown };
			const { THREE } = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TVector } } }).AFRAME;
			const canvas = (view.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
			const marks = view.scene[of];
			if (marks === undefined) throw new Error(`the scene has no ${of}`);
			// The chips stand in the order of their objects, before a count chip.
			const chips = marks.visuals();
			return Object.fromEntries(
				[...(marks.shown?.objects ?? [])].map((id, i) => {
					const chip = chips[i];
					if (chip === undefined) throw new Error(`the mark of ${id} has no chip`);
					const corners = (globalThis as unknown as TDrawnCorners).drawnCorners(chip).map(({ x, y, z }) => new THREE.Vector3(x, y, z).project(camera));
					const xs = corners.map(({ x }) => canvas.left + ((x + 1) / 2) * canvas.width);
					const ys = corners.map(({ y }) => canvas.top + ((1 - y) / 2) * canvas.height);
					const hundredth = (px: number): number => Math.round(px * 100) / 100;
					return [id, { left: hundredth(Math.min(...xs)), right: hundredth(Math.max(...xs)), top: hundredth(Math.min(...ys)), bottom: hundredth(Math.max(...ys)) }];
				}),
			);
		},
		{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, of },
	);
}
/** How far a chip's edge is drawn beyond its body, which is what is placed within the picture. */
const HAIRLINE_PX = 2;
/** The pairs of `boxes` that overlap. */
const overlaps = (boxes: readonly TPixelBox[]): TPixelBox[][] =>
	boxes.flatMap((a, i) => boxes.slice(i + 1).flatMap((b) => (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom ? [[a, b]] : [])));
/** Pans the selected record to the middle of the picture, and zooms in there. */
async function closeToSelected(): Promise<void> {
	await mounted.scene((scene) => scene.fitGraph());
	await mounted.select(SELECTED);
	await mounted.page.evaluate(({ view, id }) => (document.querySelector(view) as unknown as { scene: { cameraCtl: { follow(id: string): void } } }).scene.cameraCtl.follow(id), {
		view: SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
		id: SELECTED,
	});
	await mounted.atRest();
	await mounted.wheel(ZOOM_IN_WHEEL);
	await mounted.atRest();
}

test("draws at the edge each linked record that a zoom leaves outside the picture, and none once a fit shows them all", { timeout: 90_000 }, async () => {
	await closeToSelected();
	expect(await outside([...LINKED, UNLINKED]), "the zoom left every other record outside").toHaveLength(LINKED.length + 1);
	expect((await atEdge()).sort()).toEqual(LINKED);
	await mounted.scene((scene) => scene.fitGraph());
	await mounted.atRest();
	expect(await atEdge()).toEqual([]);
	expect(mounted.errors()).toEqual([]);
});

test("draws the linked records at the edge again after a hover elsewhere ends, and none once nothing is selected", { timeout: 90_000 }, async () => {
	await closeToSelected();
	await mounted.page.mouse.move(BOX.width + 40, 5);
	await mounted.atRest();
	expect((await atEdge()).sort()).toEqual(LINKED);
	await mounted.scene((scene) => scene.setSelectedSubject(null));
	await mounted.atRest();
	expect(await atEdge()).toEqual([]);
});

test("holds the selected record on its pixel as the layout changes, and draws at the edge the linked records that the new layout leaves outside", { timeout: 90_000 }, async () => {
	await closeToSelected();
	const held = await mounted.projection(SELECTED);
	for (const viewType of [VIEW.lr, VIEW.td, VIEW.force]) {
		await mounted.scene((scene, view) => scene.setConfig({ viewType: view }), viewType);
		const now = await mounted.projection(SELECTED);
		expect(Math.hypot(now.x - held.x, now.y - held.y), viewType).toBeLessThan(HELD_PX);
		expect((await atEdge()).sort(), viewType).toEqual((await outside(LINKED)).sort());
	}
});

test("draws each mark whole inside the picture, clear of the others and of what the page draws over the picture, and smaller the farther a zoom leaves its object", {
	timeout: 90_000,
}, async () => {
	const { x, y, w, h } = await mounted.canvasBox();
	const heights: Array<Record<string, number>> = [];
	await closeToSelected();
	for (const wheel of [0, ZOOM_IN_WHEEL / 2]) {
		if (wheel !== 0) await mounted.wheel(wheel);
		const byId = await markBoxes();
		const boxes = Object.values(byId);
		expect(boxes).toHaveLength(LINKED.length);
		for (const box of boxes)
			expect([box.left >= x - HAIRLINE_PX, box.right <= x + w + HAIRLINE_PX, box.top >= y, box.bottom <= y + h], JSON.stringify(box)).toEqual([true, true, true, true]);
		const over = await mounted.page.evaluate(
			(tag) =>
				["#polymorphic-info:not([hidden])", "#polymorphic-compass"].map((part) => {
					const el = document.querySelector(`${tag} ${part}`);
					if (el === null) throw new Error(`${part} isn't shown`);
					const { left, right, top, bottom } = el.getBoundingClientRect();
					return { left, right, top, bottom };
				}),
			SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
		);
		// What the page draws may overlap itself, so each part is compared with the marks alone.
		expect([overlaps(boxes), ...over.map((part) => overlaps([part, ...boxes]))].flat()).toEqual([]);
		heights.push(Object.fromEntries(Object.entries(byId).map(([id, { top, bottom }]) => [id, bottom - top])));
	}
	const [before = {}, closer = {}] = heights;
	for (const id of LINKED) expect(closer[id], id).toBeLessThan(before[id] ?? 0);
	const all = heights.flatMap((drawn) => Object.values(drawn));
	expect(Math.max(...all) / Math.min(...all), "the smallest can still be read").toBeLessThanOrEqual(1 + NEAR_ENLARGEMENT);
});

test("selects a linked record outside the picture by its mark, which leaves the camera where it is and marks the selected record", { timeout: 90_000 }, async () => {
	await closeToSelected();
	const camera = await mounted.cameraHeld();
	const [id, box] = Object.entries(await markBoxes())[0] ?? [];
	if (id === undefined || box === undefined) throw new Error("no linked record is marked");
	expect(await mounted.click({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }), "the record its mark names is the one opened").toBe(id);
	await mounted.select(id);
	await mounted.atRest();
	expect(await mounted.cameraHeld(), "the camera doesn't follow, so it stays").toEqual(camera);
	expect(await atEdge()).toContain(id);
});

test("draws the marks at the edge of a view that takes another size", { timeout: 90_000 }, async () => {
	await closeToSelected();
	await mounted.takeWidth(BOX.width / 2);
	try {
		await mounted.atRest();
		const [{ x, w }, boxes] = [await mounted.canvasBox(), Object.values(await markBoxes())];
		expect(boxes).toHaveLength(LINKED.length);
		for (const { left, right } of boxes) expect([left >= x - HAIRLINE_PX, right <= x + w + HAIRLINE_PX], `${left} to ${right} in ${x} to ${x + w}`).toEqual([true, true]);
	} finally {
		await mounted.takeWidth(BOX.width);
		await mounted.atRest();
	}
});

test("marks the selected record while something covers its place in the picture", { timeout: 90_000 }, async () => {
	await closeToSelected();
	const { x, y } = await mounted.projection(SELECTED);
	await mounted.page.evaluate(
		({ x, y }) => {
			const panel = document.createElement("div");
			panel.id = "cover";
			panel.style.cssText = `position:fixed;left:${x - 60}px;top:${y - 40}px;width:120px;height:80px`;
			document.body.append(panel);
			panel.setAttribute("data-covers-views", "");
		},
		{ x, y },
	);
	try {
		await expect.poll(atEdge).toEqual([SELECTED]);
	} finally {
		await mounted.page.evaluate(() => {
			const panel = document.querySelector("#cover");
			panel?.removeAttribute("data-covers-views");
			panel?.remove();
		});
	}
	await expect.poll(async () => (await atEdge()).sort()).toEqual(LINKED);
});

test.each(["setModel", "arrangeModel"] as const)(
	"takes away the mark of a record as %s takes the record out of the graph, before the layout rests",
	{ timeout: 90_000 },
	async (takes) => {
		await closeToSelected();
		const [gone, ...kept] = LINKED;
		if (gone === undefined) throw new Error("no record is linked");
		const marked = mounted.page.evaluate(
			({ tag, gone }) =>
				new Promise<string[]>((resolve) => {
					const { scene } = document.querySelector(tag) as unknown as {
						scene: { links: readonly { source: unknown; target: unknown }[]; offscreenObjects: { shown?: { objects: ReadonlySet<string> } } };
					};
					// The graph draws the record and its edges until it is given the ones without it.
					const drawn = (): boolean =>
						scene.links.some(({ source, target }) => [source, target].some((end) => (typeof end === "object" ? (end as { id: string }).id : end) === gone));
					const look = (): void => (drawn() ? void requestAnimationFrame(look) : resolve([...(scene.offscreenObjects.shown?.objects ?? [])]));
					look();
				}),
			{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, gone },
		);
		await mounted.page.evaluate(
			({ tag, gone, takes }) => {
				type TModel = { quads: TQuadFed[]; visibleQuads: TQuadFed[] };
				const { scene } = document.querySelector(tag) as unknown as { scene: { model: TModel } & Record<typeof takes, (model: TModel) => void> };
				const quads = scene.model.quads.filter(({ subject, object }) => subject !== gone && object !== gone);
				scene[takes]({ ...scene.model, quads, visibleQuads: quads });
			},
			{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, gone, takes },
		);
		expect((await marked).sort()).toEqual(kept);
		await mounted.feed(QUADS);
	},
);

test("draws a search's marks and the selected record's clear of each other", { timeout: 90_000 }, async () => {
	await closeToSelected();
	await mounted.scene((scene, ids) => scene.setSearch({ words: ["linked"], ids }), LINKED);
	await mounted.wheel(ZOOM_IN_WHEEL);
	const [own, found] = [Object.values(await markBoxes()), Object.values(await markBoxes("searchOverlay"))];
	expect([own.length > 0, found.length > 0]).toEqual([true, true]);
	expect(overlaps([...own, ...found])).toEqual([]);
	await mounted.scene((scene) => scene.setSearch(null));
	await mounted.atRest();
});
