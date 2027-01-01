// @vitest-environment jsdom
import { beforeEach, describe, expect, it, afterEach } from "vitest";
import { setupShuTest, type TShuTestHandle } from "../../../test/setup.js";
import { ScenePointer, type TScenePointerDeps } from "./scene-pointer.js";
import type { FGNode } from "../domains/graph-types.js";

let page: TShuTestHandle;
beforeEach(() => {
	page = setupShuTest();
});
afterEach(() => page.teardown());

const placed = (id: string) => ({ id, x: 1, y: 2, z: 3 }) as unknown as FGNode;
const AT = { clientX: 0, clientY: 0 } as PointerEvent;
/** Marks that no pointer hits, and marks whose chip of `id` every pointer hits. */
const noMark: TScenePointerDeps["found"] = { pick: () => undefined, testPointer: () => ({ kind: "miss" }) };
const markOf = (id: string): TScenePointerDeps["found"] => ({ pick: () => placed(id), testPointer: () => ({ kind: "chip", objectId: id }) });

/** Marks that draw nothing and that no pointer hits. */
const unseen: TScenePointerDeps["offscreen"] = { show: () => undefined, leave: () => undefined, keep: () => undefined, hide: () => undefined, ...noMark };

/** A pointer over a clock whose timers a test fires by hand, with the calls it made on the scene. */
function pointerOf(patch: Partial<TScenePointerDeps> = {}) {
	const calls = {
		opened: [] as string[],
		edges: [] as string[],
		focus: 0,
		info: [] as Array<string | null>,
		hidden: 0,
		left: 0,
		shown: [] as Array<{ record?: string; objects: string[] }>,
		ground: 0,
		emitted: 0,
		userPins: [] as string[],
		dataPins: [] as string[],
	};
	const timers: Array<() => void> = [];
	let hover: string | null = null;
	const nodes = new Map(["a", "b"].map((id) => [id, placed(id)]));
	const deps: TScenePointerDeps = {
		clock: { now: () => 0, elapsed: () => 0, after: (_ms, fn) => (timers.push(fn), () => void timers.splice(timers.indexOf(fn), 1)), frame: () => () => undefined },
		offscreen: {
			...unseen,
			show: ({ record, objects }) => void calls.shown.push({ ...(record && { record: record.node.id }), objects: objects.map(({ node }) => node.id) }),
			leave: () => void calls.left++,
			hide: () => void calls.hidden++,
		},
		found: noMark,
		nodeMap: () => nodes,
		links: () => [{ source: "a", target: "b", predicate: "knows" }],
		hoverId: () => hover,
		setHoverId: (id) => {
			hover = id;
		},
		selectedId: () => null,
		shows: () => true,
		engineSettling: () => false,
		state: ({ node, edge }) => void calls.info.push(node?.id ?? edge?.predicate ?? null),
		applyFocus: () => void calls.focus++,
		open: (n) => void calls.opened.push(n.id),
		openEdge: ({ predicate }) => void calls.edges.push(predicate),
		groundPressed: () => void calls.ground++,
		releaseDataPin: (id) => void calls.dataPins.push(id),
		pinByUser: (id) => void calls.userPins.push(id),
		markShown: () => undefined,
		emitChanged: () => void calls.emitted++,
		...patch,
	};
	return { pointer: new ScenePointer(deps), calls, timers, hover: () => hover };
}

describe("ScenePointer", () => {
	it("focuses a hovered node, marks what it is linked to, and skips the same node again", () => {
		const { pointer, calls, hover } = pointerOf();
		pointer.hovered({ node: placed("a") });
		pointer.hovered({ node: placed("a") });
		expect(hover()).toBe("a");
		expect([calls.focus, calls.shown]).toEqual([1, [{ record: "a", objects: ["b"] }]]);
	});

	it.each([[null], ["a"], ["b"]])("hovers the node of each link the reader points at, and returns to the hover before, %s, once they point at none", (before) => {
		const { pointer, hover, calls } = pointerOf();
		if (before !== null) pointer.hovered({ node: placed(before) });
		pointer.linked(null);
		expect(hover(), "a link to nothing the graph draws").toBe(before);
		for (const id of ["a", "b", "a"]) {
			pointer.linked(placed(id));
			expect(hover()).toBe(id);
			expect(calls.info.at(-1), "stated as the pointer on the node states it").toBe(id);
			expect(calls.shown.at(-1)?.record, "with its marks at the edge").toBe(id);
		}
		pointer.linked(null);
		expect(hover()).toBe(before);
		expect(calls.info.at(-1)).toBe(before);
	});

	it("ignores a hover while the engine settles", () => {
		const { pointer, hover } = pointerOf({ engineSettling: () => true });
		pointer.hovered({ node: placed("a") });
		expect(hover()).toBeNull();
	});

	it("ends the hover after the grace, which another hover cancels", () => {
		const { pointer, timers, hover, calls } = pointerOf();
		pointer.hovered({ node: placed("a") });
		pointer.hovered({}, AT);
		expect(timers).toHaveLength(1);
		timers[0]?.();
		expect(hover()).toBeNull();
		expect(calls.info).toEqual(["a", null]);
	});

	it("states the edge the pointer comes onto from a node, for as long as it is on it, and the node again where it returns", () => {
		const edge = { source: "a", target: "b", predicate: "knows" };
		const { pointer, timers, calls } = pointerOf();
		const [a, b] = [placed("a"), placed("b")];
		pointer.hovered({ node: a }, AT);
		pointer.hovered({ edge }, AT);
		pointer.hovered({ node: a }, AT);
		pointer.hovered({ edge }, AT);
		timers[0]?.();
		expect(calls.info, "the hover of the node ended, and the pointer is still on the edge").toEqual(["a", "knows", "a", "knows"]);
		pointer.hovered({}, AT);
		pointer.hovered({ node: b, edge }, AT);
		expect(calls.info.slice(4)).toEqual([null, "b"]);
	});

	it("states the object of a mark that is drawn over an edge", () => {
		const { pointer, calls } = pointerOf({ found: markOf("b") });
		pointer.hovered({ edge: { source: "a", target: "b", predicate: "knows" } }, AT);
		expect(calls.info).toEqual(["b"]);
	});

	it("states nothing of a record or an edge that left the graph", () => {
		const [nodes, links] = [new Map([["a", placed("a")]]), [{ source: "a", target: "a", predicate: "knows" }]];
		const { pointer, calls, hover } = pointerOf({ nodeMap: () => nodes, links: () => links });
		pointer.hovered({ edge: links[0] as (typeof links)[number] }, AT);
		expect([pointer.retain(), calls.info]).toEqual([false, ["knows"]]);
		links.length = 0;
		expect([pointer.retain(), calls.info.at(-1)]).toEqual([false, null]);
		pointer.hovered({ node: placed("a") });
		nodes.clear();
		expect([pointer.retain(), hover(), calls.info.at(-1)]).toEqual([true, null, null]);
	});

	it("keeps the hover where the pointer returns to the record before the grace ends", () => {
		const { pointer, timers, hover } = pointerOf();
		pointer.hovered({ node: placed("a") });
		pointer.hovered({}, AT);
		pointer.hovered({ node: placed("a") }, AT);
		expect([timers.length, hover()]).toEqual([0, "a"]);
	});

	it("focuses and opens the object whose mark is under the pointer, whether the hovered record or a search names it", () => {
		for (const patch of [{ offscreen: { ...unseen, ...markOf("b") } }, { found: markOf("b") }]) {
			const { pointer, hover, calls } = pointerOf(patch);
			pointer.hovered({}, AT);
			expect(hover()).toBe("b");
			pointer.clicked({ node: placed("a") }, AT);
			expect(calls.opened, "a mark is drawn over the node under the pointer").toEqual(["b"]);
		}
	});

	it("opens the node a click names", () => {
		const { pointer, calls } = pointerOf();
		pointer.clicked({ node: placed("a") }, AT);
		expect(calls.opened).toEqual(["a"]);
	});

	it("opens what an edge states on a click on its line, rather than the region behind it, and nothing of it where a mark covers the line", () => {
		const edge = { source: "a", target: "b", predicate: "knows" };
		const { pointer, calls } = pointerOf({ pickRegion: () => placed("b") });
		pointer.clicked({ edge }, AT);
		expect([calls.edges, calls.opened]).toEqual([["knows"], []]);
		const covered = pointerOf({ found: markOf("b") });
		covered.pointer.clicked({ edge }, AT);
		expect([covered.calls.edges, covered.calls.opened]).toEqual([[], ["b"]]);
	});

	it("hides the marks on a click that names no node, and reports a press on the ground", () => {
		const { pointer, calls } = pointerOf();
		pointer.clicked({}, {} as MouseEvent);
		expect([calls.hidden, calls.opened, calls.ground]).toEqual([1, [], 1]);
	});

	it("ends the hover when the pointer leaves the canvas, whose marks shimmer before they go", () => {
		const { pointer, hover, calls, timers } = pointerOf();
		pointer.hovered({ node: placed("a") });
		pointer.left();
		expect(hover()).toBeNull();
		expect(calls.info.at(-1)).toBeNull();
		expect([calls.left, calls.hidden]).toEqual([1, 0]);
		timers[0]?.();
		expect(calls.hidden).toBe(1);
	});

	it("marks what the hovered record names, then what the selected one does where the hover ends", () => {
		const { pointer, timers, calls } = pointerOf({ selectedId: () => "b" });
		pointer.hovered({ node: placed("a") });
		pointer.hovered({}, AT);
		timers[0]?.();
		expect(calls.shown.map(({ record }) => record)).toEqual(["a", "b"]);
	});

	it("has the marks shimmer while a hover is about to end, other than those of the selected record, which stay", () => {
		const left = (selected: string | null): number => {
			const { pointer, calls } = pointerOf({ selectedId: () => selected });
			pointer.hovered({ node: placed("a") });
			pointer.hovered({}, AT);
			return calls.left;
		};
		expect([left(null), left("b"), left("a")]).toEqual([1, 1, 0]);
	});

	it("leaves the selected record's marks still where a hover on one of them ends", () => {
		const calls = { left: 0 };
		let hits: ReturnType<TScenePointerDeps["found"]["testPointer"]> = { kind: "chip", objectId: "b" };
		const { pointer, timers } = pointerOf({ selectedId: () => "a", offscreen: { ...unseen, leave: () => void calls.left++, testPointer: () => hits } });
		pointer.rest();
		pointer.hovered({}, AT);
		hits = { kind: "miss" };
		pointer.hovered({}, AT);
		expect([timers.length, calls.left]).toEqual([1, 0]);
	});

	it("marks the selected record itself, alone, where the picture leaves it outside, beside what a hover names", () => {
		const { pointer, calls } = pointerOf({ selectedId: () => "b", shows: (id) => id !== "b", links: () => [] });
		pointer.rest();
		pointer.hovered({ node: placed("a") });
		expect(calls.shown).toEqual([{ objects: ["b"] }, { record: "a", objects: ["b"] }]);
	});

	it("marks nothing without a hovered or a selected record, nor while the layout moves", () => {
		const none = pointerOf();
		none.pointer.rest();
		const moving = pointerOf({ selectedId: () => "b", engineSettling: () => true });
		moving.pointer.rest();
		expect([none.calls, moving.calls].map(({ shown, hidden }) => [shown, hidden])).toEqual([
			[[], 1],
			[[], 1],
		]);
	});

	it("reaches the space around a chip only off a node, and the spokes only during a hover", () => {
		const reaches: string[] = [];
		const { pointer } = pointerOf({ offscreen: { ...unseen, testPointer: (_at, reach) => (reaches.push(reach), { kind: "miss" }) } });
		pointer.hovered({}, AT);
		pointer.hovered({ node: placed("a") }, AT);
		pointer.hovered({}, AT);
		expect(reaches).toEqual(["chips", "exact", "corridor"]);
	});

	it("records where a dropped node rests and announces it", () => {
		const { pointer, calls } = pointerOf();
		pointer.dropped("b");
		expect(calls.dataPins).toEqual(["b"]);
		expect(calls.userPins).toEqual(["b"]);
		expect(calls.emitted).toBe(1);
		pointer.dropped("missing");
		expect(calls.userPins).toEqual(["b"]);
	});
});
