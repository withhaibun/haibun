/**
 * Real-browser map and globe over records that have positions: each mark stands on its place, over the borders, its label no higher than a reader needs, and a press takes what is drawn on
 * top there: a mark, or the region behind the marks. Where two marks share a place, as a venue and the city that contains it do, the pick and the picture name the same one.
 */
import { beforeAll, expect, test } from "vitest";
import { LARGEST_LABEL_PX } from "../derivations/readable-labels.js";
import { VIEW, type ViewType } from "../domains/views.js";
import { attributionOf } from "../derivations/world-lines.js";
import { ISO_BORDERS } from "../domains/borders.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { SHU_TAG } from "../../../domains/elements.js";
import { LOCATION_QUADS, mountPolymorphicPage, PLACES, REGION, type TMountedPage, type TPixel } from "../../../test/polymorphic-page.js";

/** A turn of the wheel that brings a map several times nearer. */
const ZOOM_IN_WHEEL = -2400;
/** How far a measured height may pass the greatest, from arithmetic alone. */
const ROUNDING_PX = 0.02;
let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.map);
	await mounted.feed(LOCATION_QUADS);
	await mounted.atRest();
	await mounted.scene((scene) => scene.fitGraph());
	await mounted.atRest();
	return () => mounted.close();
}, 120_000);

const pixels = async (): Promise<Record<string, TPixel>> => {
	const at: Record<string, TPixel> = {};
	for (const id of Object.keys(PLACES)) at[id] = await mounted.projection(id); // one after another, since the page compares one set of nodes between frames
	return at;
};

test("the flat map draws each place at its longitude and latitude", { timeout: 60_000 }, async () => {
	const at = await pixels();
	const [a, b] = ["toronto", "sydney"] as const;
	const [[latA, longA], [latB, longB]] = [PLACES[a], PLACES[b]] as [readonly [number, number], readonly [number, number]];
	const [from, to] = [at[a], at[b]] as [TPixel, TPixel];
	for (const [id, [lat, long]] of Object.entries(PLACES)) {
		const x = from.x + ((long - longA) / (longB - longA)) * (to.x - from.x);
		const y = from.y + ((lat - latA) / (latB - latA)) * (to.y - from.y);
		expect([Math.abs((at[id]?.x ?? 0) - x) < 1, Math.abs((at[id]?.y ?? 0) - y) < 1], id).toEqual([true, true]);
	}
});

test("a press on a shared place opens the mark drawn on top, and one on a region where no mark stands opens the region", { timeout: 60_000 }, async () => {
	const { toronto, paris } = await pixels();
	if (toronto === undefined || paris === undefined) throw new Error("the map draws no Toronto or Paris");
	expect(await mounted.click(toronto), "the venue, which the graph holds after its city, is drawn over it").toBe("harbour");
	await mounted.page.mouse.move(2, 2); // the mark under the pointer is drawn over the selected one
	await mounted.scene((scene) => scene.setSelectedSubject("toronto"));
	expect(await mounted.click(await mounted.projection("toronto")), "the selected city is drawn over its venue").toBe("toronto");
	await mounted.scene((scene) => scene.setSelectedSubject(null));
	expect(await mounted.click({ x: toronto.x + (paris.x - toronto.x) * 0.45, y: (toronto.y + paris.y) / 2 - 2 })).toBe(REGION);
	expect(mounted.errors(), "page errors").toEqual([]);
});

test("a label over the map or the globe is never drawn higher than the most a reader needs, however near the reader comes", { timeout: 90_000 }, async () => {
	const ids = Object.keys(PLACES);
	const highest = async (): Promise<number> => Math.max(...Object.values(await mounted.textHeights(ids)));
	await mounted.wheel(ZOOM_IN_WHEEL);
	await mounted.atRest();
	expect(await highest()).toBeLessThanOrEqual(LARGEST_LABEL_PX + ROUNDING_PX);
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.globe);
	await mounted.atRest();
	expect(await highest()).toBeLessThanOrEqual(LARGEST_LABEL_PX + ROUNDING_PX);
	expect(mounted.errors(), "page errors").toEqual([]);
});

test("the head's info control shows or hides what a layout states of itself, for each layout that states it, and a layout that states nothing has no control", {
	timeout: 60_000,
}, async () => {
	const at = (concern: string) => mounted.page.locator(concernSelector({ concern }));
	const [control, legend] = [at(SHU_CONCERNS["polymorphic-legend"]), at(SHU_CONCERNS["polymorphic-axis-legend"])];
	const choose = async (viewType: ViewType) => {
		await mounted.page.evaluate(({ tag, viewType }) => (document.querySelector(tag) as unknown as { setOption(change: { viewType: string }): void }).setOption({ viewType }), {
			tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
			viewType,
		});
		await mounted.atRest();
	};
	await choose(VIEW.force);
	expect([await control.count(), await legend.count()], VIEW.force).toEqual([0, 0]);
	await choose(VIEW.map);
	expect(await legend.innerText()).toContain(attributionOf(ISO_BORDERS));
	await control.click();
	for (const viewType of [VIEW.map, VIEW.globe]) {
		await choose(viewType);
		expect([await control.getAttribute("aria-pressed"), await legend.count()], `${viewType}, hidden`).toEqual(["false", 0]);
	}
	await control.click();
	expect([await control.getAttribute("aria-pressed"), await legend.isVisible()], "shown again").toEqual(["true", true]);
	expect(mounted.errors(), "page errors").toEqual([]);
});
