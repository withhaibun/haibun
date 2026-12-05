/**
 * The graph's first fit, in a real browser: once its first load lands, every node it draws is inside the canvas, without a
 * reader pressing fit. A host draws a snapshot and then the records that stream in after it, so the load is fed in two parts.
 */
import { afterAll, beforeAll, expect, test } from "vitest";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TPixel } from "../../../test/polymorphic-page.js";

const FIRST = Array.from({ length: 12 }, (_, i) => `n-${i}`);
const LOADED = Array.from({ length: 144 }, (_, i) => `n-${i}`);

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
}, 90_000);

afterAll(() => mounted?.close());

/** The nodes that draw outside the view's box. */
async function outside(ids: readonly string[]): Promise<string[]> {
	const drawn = await mounted.projections(ids);
	const box = await mounted.box();
	const inBox = ({ x, y }: TPixel): boolean => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
	return Object.entries(drawn).flatMap(([id, at]) => (inBox(at) ? [] : [id]));
}

test("the first load is fitted: every node draws inside the canvas without a press of fit", { timeout: 120_000 }, async () => {
	await mounted.feed(quadsNamed(FIRST));
	await mounted.feed(quadsNamed(LOADED));
	expect(await outside(LOADED)).toEqual([]);
});
