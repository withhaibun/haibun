/** The page while a graph is placed, in a real browser: the layout is computed in a worker, so the page draws its frames and answers its reader until each node has its place. */
import { expect, test } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";
import { LABEL_FONT } from "../../../domains/serving.js";
import { LAY_OUT_AGAIN, LAYING_OUT } from "../domains/layout.js";
import { VIEW, type ViewType } from "../domains/views.js";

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

type TWorkerPage = { failing: boolean; held: Set<string> };
/** In the page: has the layout's worker fail each graph it is sent while the page is `failing`, and holds the addresses made and not released. The worker of the labels' texts takes messages of its own. */
const watchesWorkers = (): void => {
	const page = Object.assign(window as unknown as TWorkerPage, { failing: false, held: new Set<string>() });
	const [make, release, post] = [URL.createObjectURL.bind(URL), URL.revokeObjectURL.bind(URL), Worker.prototype.postMessage];
	URL.createObjectURL = (of) => {
		const at = make(of);
		page.held.add(at);
		return at;
	};
	URL.revokeObjectURL = (at) => {
		page.held.delete(at);
		release(at);
	};
	Worker.prototype.postMessage = function (this: Worker, data: { input?: { at?: unknown } } | null, ...rest: unknown[]) {
		if (page.failing && ArrayBuffer.isView(data?.input?.at)) setTimeout(() => this.dispatchEvent(new ErrorEvent("error", { message: "out of memory" })));
		else Reflect.apply(post, this, [data, ...rest]);
	};
};
const fails = ({ page }: TMountedPage, failing: boolean) => page.evaluate((failing) => void ((window as unknown as TWorkerPage).failing = failing), failing);
/** The refusal that offers to lay the graph out again. The view states others beside it, such as of a read this page's site doesn't serve. */
const refusal = ({ page }: TMountedPage) =>
	page.locator("shu-polymorphic-graph-view .view-refusals shu-refusal").filter({ has: page.getByRole("button", { name: LAY_OUT_AGAIN }) });
const fedLater = (mounted: TMountedPage, ids: string[]): { drawn: Promise<void> } => {
	const drawn = mounted.feed(quadsNamed(ids));
	drawn.catch(() => undefined); // the test that waits for it states why it isn't drawn
	return { drawn };
};
const named = async (mounted: TMountedPage) => (await mounted.reading()).map(({ id }) => id).sort();

for (const [graph, before] of [
	["the first graph", []],
	["a graph that grows", ["a", "b", "c"]],
] as const)
	test(`a failed layout of ${graph} is stated with a control that lays the graph out again`, { timeout: 110_000 }, async () => {
		const mounted = await mountPolymorphicPage();
		try {
			await mounted.page.evaluate(watchesWorkers);
			if (before.length > 0) {
				await mounted.feed(quadsNamed([...before]));
				await mounted.atRest();
			}
			await fails(mounted, true);
			const { drawn } = fedLater(mounted, ["a", "b", "c", "d"]);
			await expect.poll(() => refusal(mounted).count(), { timeout: 20_000 }).toBe(1);
			expect(await refusal(mounted).locator(targetSelector(SHU_TARGETS["refusal-cause"])).innerText()).toContain("out of memory");
			expect(await named(mounted)).toEqual(before);
			await fails(mounted, false);
			await refusal(mounted).getByRole("button", { name: LAY_OUT_AGAIN }).click();
			await drawn;
			await mounted.atRest();
			expect(await named(mounted)).toEqual(["a", "b", "c", "d"]);
			expect(await refusal(mounted).count()).toBe(0);
			expect(mounted.errors()).toEqual([]);
		} finally {
			await mounted.close();
		}
	});

test("the address of the worker's code is released as the worker starts", { timeout: 110_000 }, async () => {
	const mounted = await mountPolymorphicPage();
	try {
		await mounted.page.evaluate(watchesWorkers);
		await fails(mounted, true);
		fedLater(mounted, ["a", "b", "c"]);
		await expect.poll(() => refusal(mounted).count(), { timeout: 20_000 }).toBe(1);
		expect(await mounted.page.evaluate(() => [...(window as unknown as TWorkerPage).held])).toEqual([]);
	} finally {
		await mounted.close();
	}
});

test("a label font that can't be read is stated with a control that reads it and lays the graph out again", { timeout: 110_000 }, async () => {
	const withheld = new Set([LABEL_FONT]);
	const mounted = await mountPolymorphicPage({ withheld });
	try {
		await mounted.feed(quadsNamed(["a", "b", "c"]));
		expect(await refusal(mounted).locator(targetSelector(SHU_TARGETS["refusal-cause"])).innerText(), "the graph is drawn in a font the page has").toContain("font");
		withheld.clear();
		await refusal(mounted).getByRole("button", { name: LAY_OUT_AGAIN }).click();
		await expect.poll(() => refusal(mounted).count(), { timeout: 20_000 }).toBe(0);
		await mounted.atRest();
		expect(await named(mounted)).toEqual(["a", "b", "c"]);
		expect(mounted.errors()).toEqual([]);
	} finally {
		await mounted.close();
	}
});

test("a layout that takes long states the records it lays out, and the reader's next choice of view ends it", { timeout: 110_000 }, async () => {
	const count = 1_200;
	const mounted = await mountPolymorphicPage();
	try {
		const choose = (view: ViewType) => mounted.scene((scene, viewType) => scene.setConfig({ viewType }), view);
		const wait = mounted.page.locator("shu-polymorphic-graph-view .view-status shu-waiting");
		const ids = Array.from({ length: count }, (_, i) => `record-${i}`);
		const replies = ids
			.slice(1)
			.map((subject, i) => ({
				subject,
				namedGraph: "Email",
				predicate: "inReplyTo",
				object: `record-${i >> 1}`,
				objectType: "Email",
				timestamp: 0,
				accessLevel: Access.confidential,
			}));
		await mounted.feed([...quadsNamed(ids), ...replies]);
		await mounted.atRest();
		expect(await wait.count(), "a graph at rest isn't being laid out").toBe(0);
		await choose(VIEW.stress);
		await expect.poll(() => wait.allInnerTexts(), { timeout: 20_000 }).toEqual([expect.stringContaining(LAYING_OUT)]);
		await choose(VIEW.tree);
		await expect.poll(() => wait.count(), { timeout: 30_000 }).toBe(0);
		await mounted.atRest();
		const drawn = await mounted.scene((scene) => [...(scene as unknown as { nodeMap: Map<string, { x?: number }> }).nodeMap.values()].filter(({ x }) => x !== undefined).length);
		expect([drawn, await refusal(mounted).count(), mounted.errors()]).toEqual([count, 0, []]);
	} finally {
		await mounted.close();
	}
});
