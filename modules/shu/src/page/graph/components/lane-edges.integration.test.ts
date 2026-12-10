/**
 * Real-browser edges in a lane view. The library applies a feed's graph data a moment after the scene hands it over, and until then
 * its frames place the edges of the previous feed. A lane view draws an edge between the sides of its marks, so it reads each end's
 * mark from the node the library holds the edge to, which a frame in that moment finds though the new feed left that node out.
 */
import { afterAll, beforeAll, expect, test } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { VIEW } from "../domains/views.js";
import { modelIn, mountPolymorphicPage, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";

const TASK = "Email";
const [BREAD, MILL, DOUGH] = ["bread", "mill", "dough"];

/** A task's quads: its name, its times, and where it has one, the task it is part of. */
const taskQuads = (id: string, start: string, end: string, partOf?: string): (TQuadFed & { objectType?: string })[] => {
	const quad = (predicate: string, object: string) => ({ subject: id, namedGraph: TASK, predicate, object, timestamp: 0, accessLevel: Access.private });
	const times = [quad("name", id), quad(LinkRelations.STARTED_AT_TIME.rel, `2026-12-07T${start}:00.000Z`), quad(LinkRelations.ENDED_AT_TIME.rel, `2026-12-07T${end}:00.000Z`)];
	return partOf === undefined ? times : [...times, { ...quad(LinkRelations.PART_OF.rel, partOf), objectType: TASK }];
};
const BREAD_QUADS = taskQuads(BREAD, "06:00", "14:00");
const MILL_QUADS = taskQuads(MILL, "06:00", "08:00", BREAD);
const DOUGH_QUADS = taskQuads(DOUGH, "09:00", "12:00", BREAD);

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.gantt);
	await mounted.feed([...BREAD_QUADS, ...MILL_QUADS, ...DOUGH_QUADS]);
}, 90_000);

afterAll(() => mounted?.close());

/** In the page: sets `model` on the view's scene and lays it out, which hands it to the library and runs the library's engine for the
 *  tween, then runs one of the library's frames before the library applies the feed, and returns what the frame threw, or null. */
const frameBeforeApplied = (model: unknown): string | null => {
	type TLibrary = { tickFrame(): void };
	type TScene = { setModel(model: unknown): void; repainter: { repaintLayout(): void }; forcegraphEl: { components: { forcegraph: { forceGraph: TLibrary } } } };
	const { scene } = document.querySelector("shu-polymorphic-graph-view") as HTMLElement & { scene: TScene };
	scene.setModel(model);
	scene.repainter.repaintLayout();
	try {
		scene.forcegraphEl.components.forcegraph.forceGraph.tickFrame();
		return null;
	} catch (error) {
		return String(error);
	}
};

test("a frame before the library applies a feed places the previous feed's edges, though the feed left out a node they end at", { timeout: 60_000 }, async () => {
	const left = [...BREAD_QUADS, ...MILL_QUADS];
	expect(await mounted.page.evaluate(`(${String(frameBeforeApplied)})((${String(modelIn)})(${JSON.stringify(left)}))`)).toBeNull();
	await mounted.draws(2);
	expect(mounted.errors(), "page errors").toEqual([]);
});
