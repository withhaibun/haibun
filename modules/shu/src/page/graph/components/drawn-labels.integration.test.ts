/**
 * Which labels a real browser's picture of a dense graph draws. How many texts the scene holds depends on the size of the picture and not on how many records it draws, and
 * the label of the record a person selects, of one they point at and of each their search finds is drawn at any size. A mark has the size its text takes, which the page
 * measures itself, so what it measures is what the drawn text covers.
 */
import { beforeAll, expect, test } from "vitest";
import { BOX, mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";
import { PX_PER_LABEL } from "../derivations/drawn-labels.js";

const COUNT = 1_500;
/** A name whose letters the label font holds, with pairs it kerns. */
const NAME = "Wave of AVA, été";
const IDS = [NAME, ...Array.from({ length: COUNT }, (_, i) => `record-${i}`)];

type TText = { text?: string; visible: boolean; textRenderInfo?: { blockBounds: number[] }; traverseVisible(visit: (o: TText) => void): void };

let mounted: TMountedPage;
beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(quadsNamed(IDS));
	await mounted.atRest();
	return () => mounted.close();
}, 120_000);

/** The texts the scene draws, each with the width troika laid it out at. */
const texts = () =>
	mounted.page.evaluate(() => {
		const drawn: { text: string; width: number }[] = [];
		const { object3D } = document.querySelector("shu-polymorphic-graph-view a-scene") as unknown as { object3D: TText };
		object3D.traverseVisible(({ text, textRenderInfo }) => {
			if (text !== undefined) drawn.push({ text, width: (textRenderInfo?.blockBounds[2] ?? 0) - (textRenderInfo?.blockBounds[0] ?? 0) });
		});
		return drawn;
	});
/** Selects a record at the scene, since the graph's reading lists only the first of so many. */
const selects = (id: string) => mounted.scene((scene, id) => scene.setSelectedSubject(id), id);
const namesDrawn = async () => (await texts()).map(({ text }) => text);

test("a picture draws no more labels than it has room for, however many records it shows", async () => {
	const drawn = await namesDrawn();
	expect(drawn.length).toBeGreaterThan(0);
	// A chip's label is two texts: its badge's initials and its name.
	expect(drawn.length).toBeLessThanOrEqual((2 * BOX.width * BOX.height) / PX_PER_LABEL);
});

test("the label of the record a person selects is drawn, and those a search finds", { timeout: 60_000 }, async () => {
	const undrawn = async () => {
		const drawn = new Set(await namesDrawn());
		return IDS.filter((id) => !drawn.has(id));
	};
	const [selected] = await undrawn();
	if (selected === undefined) throw new Error("the picture draws every label");
	await selects(selected);
	await expect.poll(namesDrawn, { timeout: 30_000 }).toContain(selected);
	const [found] = await undrawn();
	if (found === undefined) throw new Error("the picture draws every label");
	await mounted.scene((scene, id) => scene.setSearch({ words: [id], ids: [id] }), found);
	await expect.poll(namesDrawn, { timeout: 30_000 }).toContain(found);
});

test("a mark is as wide as its text is drawn", { timeout: 60_000 }, async () => {
	await selects(NAME);
	const width = async () => (await texts()).find(({ text }) => text === NAME)?.width ?? 0;
	await expect.poll(width, { timeout: 30_000 }).toBeGreaterThan(0);
	const measured = await mounted.page.evaluate((id) => {
		type TLabel = { text: string; bounds: number[] };
		const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { nodeMap: Map<string, { __visual: { labels: TLabel[] } }> } };
		const bounds = scene.nodeMap.get(id)?.__visual.labels.find(({ text }) => text === id)?.bounds ?? [];
		return (bounds[2] ?? 0) - (bounds[0] ?? 0);
	}, NAME);
	expect(measured).toBeCloseTo(await width(), 1);
});
