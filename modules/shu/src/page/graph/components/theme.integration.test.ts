/**
 * Real-browser re-theming of a drawn scene. A reader changes the theme while a graph is open, and what the scene drew before holds the
 * earlier theme's colours: a label's, a line's, a box's, a ruler's, or those painted on a mark's canvas. The invariant is that a scene
 * whose theme changed draws in the colours of a scene opened in that theme, and in every colour of the first again once it changes back.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { VIEW, type ViewType } from "../domains/views.js";
import { mountPolymorphicPage, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";

const TASK = "Email";
const [BREAD, MILL, DOUGH] = ["bread", "mill", "dough"];
const quad = (subject: string, predicate: string, object: string): TQuadFed => ({ subject, namedGraph: TASK, predicate, object, timestamp: 0, accessLevel: Access.confidential });
/** A task from `start` to `end`, and the task it is part of. */
const task = (id: string, start: string, end: string): TQuadFed[] => [
	quad(id, "name", id),
	quad(id, LinkRelations.STARTED_AT_TIME.rel, `2026-12-07T${start}:00.000Z`),
	quad(id, LinkRelations.ENDED_AT_TIME.rel, `2026-12-07T${end}:00.000Z`),
];
const partOf = (id: string, whole: string): TQuadFed => ({ ...quad(id, LinkRelations.PART_OF.rel, whole), objectType: TASK });
const QUADS = [...task(BREAD, "06:00", "14:00"), ...task(MILL, "06:00", "08:00"), ...task(DOUGH, "09:00", "12:00"), partOf(MILL, BREAD), partOf(DOUGH, BREAD)];

/** In the page: each colour the scene's objects draw in, a text's with the text, a surface's and a line's with what kind of object it is,
 *  each painted mark's picture, and the colour of each mark drawn from instances. */
const coloursIn = (view: string): string[] => {
	type TColour = { getHexString(): string };
	type TPainted = { toDataURL?(): string };
	type TObject = {
		type: string;
		visible: boolean;
		text?: string;
		color?: unknown;
		outlineColor?: unknown;
		count?: number;
		instanceColor?: { array: Float32Array } | null;
		material?: { color?: TColour; map?: { image?: TPainted } | null } | unknown[];
		traverseVisible(visit: (o: TObject) => void): void;
	};
	const scene = document.querySelector(`${view} a-scene`) as (Element & { object3D: TObject }) | null;
	const drawn: string[] = [];
	scene?.object3D.traverseVisible((o) => {
		if (o.text !== undefined) drawn.push(`text ${o.text}: ${String(o.color)} on ${String(o.outlineColor)}`);
		else if (o.instanceColor)
			for (let i = 0; i < (o.count ?? 0); i++) drawn.push(`mark: ${[...o.instanceColor.array.subarray(i * 3, i * 3 + 3)].map((part) => part.toFixed(3)).join(" ")}`);
		else if (o.material !== undefined && !Array.isArray(o.material))
			drawn.push(`${o.type}: ${o.material.color?.getHexString() ?? "none"} ${o.material.map?.image?.toDataURL?.() ?? ""}`);
	});
	return drawn.sort();
};

const VIEW_TAG = "shu-polymorphic-graph-view";
const themed = (page: TMountedPage, theme: "light" | "dark"): Promise<void> => page.page.evaluate((chosen) => void (document.documentElement.dataset.theme = chosen), theme);
const colours = async (page: TMountedPage): Promise<string[]> => {
	await page.cameraHeld();
	return page.page.evaluate(coloursIn, VIEW_TAG);
};

/** A page whose scene shows `viewType`, opened in `theme`, with one record selected, so its glow, its edges and its overlay are drawn. The
 *  reader asks for reduced motion, so the glow holds one colour of the theme's ramp. */
const opened = async (viewType: ViewType, theme: "light" | "dark"): Promise<TMountedPage> => {
	const page = await mountPolymorphicPage();
	await page.page.emulateMedia({ reducedMotion: "reduce" });
	await themed(page, theme);
	await page.scene((scene, viewType) => scene.setConfig({ viewType, grouped: true, groupBy: "type" }), viewType);
	await page.feed(QUADS);
	await page.select(MILL);
	return page;
};

describe.each([VIEW.force, VIEW.gantt])("a %s scene whose theme changes", (viewType) => {
	let changed: TMountedPage;
	let dark: TMountedPage;

	beforeAll(async () => {
		[changed, dark] = await Promise.all([opened(viewType, "light"), opened(viewType, "dark")]);
		return () => Promise.all([changed.close(), dark.close()]);
	}, 120_000);

	test("draws in the colours of a scene opened in that theme, and in its first ones once the theme changes back", { timeout: 90_000 }, async () => {
		const light = await colours(changed);
		const inDark = await colours(dark);
		expect(inDark, "the two themes draw in different colours").not.toEqual(light);
		await themed(changed, "dark");
		await expect.poll(() => colours(changed), { timeout: 30_000 }).toEqual(inDark);
		await themed(changed, "light");
		await expect.poll(() => colours(changed), { timeout: 30_000 }).toEqual(light);
		expect([...changed.errors(), ...dark.errors()], "page errors").toEqual([]);
	});

	test("draws in the new theme's colours where the theme changed while its host didn't show it", { timeout: 90_000 }, async () => {
		const inDark = await colours(dark);
		/** Shows what the page's body holds, or leaves it out, as a view does that drops the slot its graph is in while it reads. */
		const bodyShows = (shown: boolean): Promise<void> =>
			changed.page.evaluate((shown) => {
				const root = document.body.shadowRoot ?? document.body.attachShadow({ mode: "open" });
				root.replaceChildren(...(shown ? [document.createElement("slot")] : []));
			}, shown);
		await bodyShows(false);
		await themed(changed, "dark");
		await bodyShows(true);
		await expect.poll(() => colours(changed), { timeout: 30_000 }).toEqual(inDark);
		expect(changed.errors(), "page errors").toEqual([]);
	});
});
