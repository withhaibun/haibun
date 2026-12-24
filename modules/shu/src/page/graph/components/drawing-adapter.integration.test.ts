/**
 * A graph view in a browser that hands its renderer no WebGL adapter, and the same view in a browser that hands it one. A browser
 * without an adapter reads and places the graph's records and draws nothing of them, so the view states what the browser lacks in
 * place of the counts of a drawing. The two readings stay apart: a graph whose store holds nothing states `0 nodes · 0 edges`, which
 * is what an undrawn graph must not be mistaken for, by a reader or by a feature that waits on the status line.
 */
import { beforeAll, expect, test } from "vitest";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { BOX, mountPolymorphicPage, openPolymorphicPage, quadsNamed, type TMountedPage, type TOpenedPage } from "../../../test/polymorphic-page.js";
import { SHU_TAG } from "../../../domains/elements.js";

const VIEW = SHU_TAG.POLYMORPHIC_GRAPH_VIEW;
/** What the graph states where the browser gives it nothing to draw with, in place of the counts. */
const NO_ADAPTER = concernSelector({ concern: SHU_CONCERNS["polymorphic-no-adapter"] });
/** What the counts line states once a drawn graph's records all go. */
const EMPTY = "0 nodes · 0 edges (0 types)";

/** The page whose browser hands its canvases no WebGL context, as a machine whose GPU the browser can't reach does. */
let undrawn: TOpenedPage;
/** The same page on the browser's own adapter, which draws. */
let drawn: TMountedPage;

beforeAll(async () => {
	undrawn = await openPolymorphicPage({ external: true, box: BOX, deviceScaleFactor: 1, adapter: false });
	drawn = await mountPolymorphicPage({ external: true });
	return async () => {
		await undrawn.close();
		await drawn.close();
	};
}, 240_000);

test("states what the browser lacks where it hands the graph's renderer no adapter, instead of the counts of a drawing", { timeout: 60_000 }, async () => {
	const stated = (await undrawn.page.locator(`${VIEW} ${NO_ADAPTER}`).textContent()) ?? "";
	expect(stated, `the view states the adapter its browser doesn't hand it (the status line reads ${JSON.stringify(stated)})`).toMatch(/WebGL2/);
	expect(stated, "the view doesn't count the nodes of a drawing it wasn't handed").not.toMatch(/\d+ nodes/);
	expect(await undrawn.page.locator(`${VIEW} ${concernSelector({ concern: SHU_CONCERNS["polymorphic-counts"] })}`).count(), "the counts line isn't shown beside it").toBe(0);
});

test("states the counts of an empty graph, where the browser hands the graph its adapter", { timeout: 180_000 }, async () => {
	await drawn.feed(quadsNamed(["e-1", "e-2"]));
	await drawn.feed([]);
	expect(await drawn.framesDrawn(), "the browser drew frames of the graph, which is what gives it counts").toBeGreaterThan(0);
	expect(await drawn.page.locator(`${VIEW} #polymorphic-counts`).getAttribute("title"), "the line states its counts whole in its title").toContain(EMPTY);
	expect(await drawn.page.locator(`${VIEW} ${NO_ADAPTER}`).count(), "a drawn graph states no missing adapter").toBe(0);
});
