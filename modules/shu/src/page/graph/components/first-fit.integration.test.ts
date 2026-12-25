/**
 * The graph's first fit, in a real browser: once its first load lands, the chip of every node it draws is whole inside the canvas,
 * without a reader pressing fit. A chip starts at its node's point and runs right and down from it, so a fit of the points alone cut
 * the chips of a graph of one or two nodes at the canvas's right edge. A host draws a snapshot and then the records that stream in
 * after it, so the largest load is fed in two parts.
 */
import { beforeAll, expect, test } from "vitest";
import { mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";

const named = (count: number): string[] => Array.from({ length: count }, (_, i) => `n-${i} of a load whose records have names of about sixty letters`);

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	return () => mounted.close();
}, 90_000);

test.each([{ loads: [1] }, { loads: [2] }, { loads: [12, 144] }])(
	"the first load is fitted: every chip of $loads nodes is whole inside the canvas without a press of fit",
	{ timeout: 120_000 },
	async ({ loads }) => {
		for (const count of loads) await mounted.feed(quadsNamed(named(count)));
		const ids = named(Math.max(...loads));
		const chips = await mounted.chips(ids);
		const { x, y, w, h } = await mounted.canvasBox();
		const cut = Object.entries(chips).filter(([, chip]) => chip.left < x || chip.right > x + w || chip.top < y || chip.bottom > y + h);
		expect(Object.keys(chips)).toHaveLength(ids.length);
		expect(cut).toEqual([]);
	},
);
