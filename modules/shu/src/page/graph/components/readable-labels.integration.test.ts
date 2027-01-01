/**
 * The labels of a graph fitted to its pane, in a real browser. The fit shows every node, so a label's natural height falls as the graph
 * grows: to a pixel or two at 300 nodes. At rest the scene enlarges labels that stand clear of each other, so in each layout a reader can
 * read what every group the picture shows is made of, at every size, and the enlarged labels take their natural size as the reader
 * comes close enough to read it.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { VIEW } from "../domains/views.js";
import { boxesMeet } from "../derivations/project.js";
import { READABLE_LABEL_PX } from "../derivations/readable-labels.js";
import { mountPolymorphicPage, type TMountedPage, type TPixelBox, type TQuadFed } from "../../../test/polymorphic-page.js";

/** How many nodes each layout is fitted with, in turn. */
const SIZES = [30, 120, 300] as const;
const TYPES = ["Email", "Person", "Task"];
const typeOf = (i: number): string => TYPES[i % TYPES.length] ?? "";
const nameOf = (i: number): string => `${typeOf(i)} ${i}`;
/** `count` records of three types, each after the first linked to an earlier one, so the first records hold the most links. */
const recordsOf = (count: number): TQuadFed[] =>
	Array.from({ length: count }, (_, i) => {
		const stated = { subject: nameOf(i), namedGraph: typeOf(i), timestamp: 0, accessLevel: Access.confidential };
		const to = Math.floor((i - 1) / 4);
		return [{ ...stated, predicate: "name", object: nameOf(i) }, ...(i === 0 ? [] : [{ ...stated, predicate: "relatesTo", object: nameOf(to), objectType: typeOf(to) }])];
	}).flat();
const boxOf = ({ left, right, top, bottom }: TPixelBox) => ({ x: [left, right] as const, y: [top, bottom] as const });
/** How far a measured height may fall short of the one it is aimed at, from arithmetic alone. */
const ROUNDING_PX = 0.02;

describe.each([VIEW.force, VIEW.td, VIEW.lr, VIEW.spine])("the %s layout, fitted", (viewType) => {
	let mounted: TMountedPage;
	beforeAll(async () => {
		mounted = await mountPolymorphicPage();
		await mounted.scene((scene, viewType) => scene.setConfig({ viewType, groupBy: "type" }), viewType);
	}, 90_000);
	afterAll(() => mounted.close());

	/** The ids whose label reads at `px` or more, of `ids`. */
	const readable = async (ids: readonly string[]): Promise<string[]> => {
		const heights = await mounted.textHeights(ids);
		return ids.filter((id) => (heights[id] ?? 0) >= READABLE_LABEL_PX - ROUNDING_PX);
	};

	test.each(SIZES)("reads a label of every type among %i nodes, none over another", { timeout: 180_000 }, async (count) => {
		await mounted.feed(recordsOf(count));
		const ids = Array.from({ length: count }, (_, i) => nameOf(i));
		const read = await readable(ids);
		const chips = await mounted.chips(read);
		const meeting = read.flatMap((a, i) => read.slice(i + 1).flatMap((b) => (chips[a] && chips[b] && boxesMeet(boxOf(chips[a]), boxOf(chips[b])) ? [`${a} meets ${b}`] : [])));
		expect(new Set(read.map((id) => id.split(" ")[0])), "a readable label of every type").toEqual(new Set(TYPES));
		expect(meeting, "readable labels that cover each other").toEqual([]);
		expect(mounted.errors(), "page errors").toEqual([]);
	});

	test("opens the node whose enlarged label is pressed, wherever on the label the press is", { timeout: 60_000 }, async () => {
		const [id] = await readable(Array.from({ length: SIZES[2] }, (_, i) => nameOf(i)));
		if (id === undefined) throw new Error("no label reads");
		const chip = (await mounted.chips([id]))[id];
		if (chip === undefined) throw new Error(`the page draws no chip for ${id}`);
		expect(await mounted.click({ x: chip.right - 3, y: chip.bottom - 3 })).toBe(id);
	});
});
