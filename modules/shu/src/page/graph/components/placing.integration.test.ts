/** The page while a graph is placed, in a real browser: the layout is computed in a worker, so the page draws its frames and answers its reader until each node has its place. */
import { expect, test } from "vitest";
import { mountPolymorphicPage, quadsNamed } from "../../../test/polymorphic-page.js";

/** So many that placing them takes several frames. */
const COUNT = 3_000;

test("the page draws frames between the time a graph's nodes are read and the time they are placed", { timeout: 120_000 }, async () => {
	const mounted = await mountPolymorphicPage();
	try {
		await mounted.page.evaluate((view) => {
			type TPlacing = { frames: number; done: boolean };
			const counted: TPlacing = Object.assign(globalThis, { placing: { frames: 0, done: false } }).placing;
			const { scene } = document.querySelector(view) as unknown as { scene: { nodeMap: Map<string, { x?: number }> } };
			const frame = (): void => {
				const [first] = scene.nodeMap.values();
				if (first !== undefined && first.x === undefined) counted.frames++;
				counted.done = first?.x !== undefined;
				if (!counted.done) requestAnimationFrame(frame);
			};
			requestAnimationFrame(frame);
		}, "shu-polymorphic-graph-view");
		await mounted.feed(quadsNamed(Array.from({ length: COUNT }, (_, i) => `record-${i}`)));
		const placing = await mounted.page.evaluate(() => (globalThis as unknown as { placing: { frames: number; done: boolean } }).placing);
		expect(placing.done).toBe(true);
		expect(placing.frames).toBeGreaterThan(1);
	} finally {
		await mounted.close();
	}
});
