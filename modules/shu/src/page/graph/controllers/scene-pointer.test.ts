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
		updateHoverInfo: (n) => void calls.info.push(n?.id ?? null),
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
		pointer.hovered(placed("a"));
		pointer.hovered(placed("a"));
		expect(hover()).toBe("a");
		expect([calls.focus, calls.shown]).toEqual([1, [{ record: "a", objects: ["b"] }]]);
	});

	it("ignores a hover while the engine settles", () => {
		const { pointer, hover } = pointerOf({ engineSettling: () => true });
		pointer.hovered(placed("a"));
		expect(hover()).toBeNull();
	});

	it("ends the hover after the grace, which another hover cancels", () => {
		const { pointer, timers, hover, calls } = pointerOf();
		pointer.hovered(placed("a"));
		pointer.hovered(undefined, AT);
		expect(timers).toHaveLength(1);
		timers[0]?.();
		expect(hover()).toBeNull();
		expect(calls.info).toEqual(["a", null]);
	});

	it("keeps the hover where the pointer returns to the record before the grace ends", () => {
		const { pointer, timers, hover } = pointerOf();
		pointer.hovered(placed("a"));
		pointer.hovered(undefined, AT);
		pointer.hovered(placed("a"), AT);
		expect([timers.length, hover()]).toEqual([0, "a"]);
	});

	it("focuses and opens the object whose mark is under the pointer, whether the hovered record or a search names it", () => {
		for (const patch of [{ offscreen: { ...unseen, ...markOf("b") } }, { found: markOf("b") }]) {
			const { pointer, hover, calls } = pointerOf(patch);
			pointer.hovered(undefined, AT);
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
		pointer.hovered(placed("a"));
		pointer.left();
		expect(hover()).toBeNull();
		expect(calls.info.at(-1)).toBeNull();
		expect([calls.left, calls.hidden]).toEqual([1, 0]);
		timers[0]?.();
		expect(calls.hidden).toBe(1);
	});

	it("marks what the hovered record names, then what the selected one does where the hover ends", () => {
		const { pointer, timers, calls } = pointerOf({ selectedId: () => "b" });
		pointer.hovered(placed("a"));
		pointer.hovered(undefined, AT);
		timers[0]?.();
		expect(calls.shown.map(({ record }) => record)).toEqual(["a", "b"]);
	});

	it("has the marks shimmer while a hover is about to end, other than those of the selected record, which stay", () => {
		const left = (selected: string | null): number => {
			const { pointer, calls } = pointerOf({ selectedId: () => selected });
			pointer.hovered(placed("a"));
			pointer.hovered(undefined, AT);
			return calls.left;
		};
		expect([left(null), left("b"), left("a")]).toEqual([1, 1, 0]);
	});

	it("leaves the selected record's marks still where a hover on one of them ends", () => {
		const calls = { left: 0 };
		let hits: ReturnType<TScenePointerDeps["found"]["testPointer"]> = { kind: "chip", objectId: "b" };
		const { pointer, timers } = pointerOf({ selectedId: () => "a", offscreen: { ...unseen, leave: () => void calls.left++, testPointer: () => hits } });
		pointer.rest();
		pointer.hovered(undefined, AT);
		hits = { kind: "miss" };
		pointer.hovered(undefined, AT);
		expect([timers.length, calls.left]).toEqual([1, 0]);
	});

	it("marks the selected record itself, alone, where the picture leaves it outside, beside what a hover names", () => {
		const { pointer, calls } = pointerOf({ selectedId: () => "b", shows: (id) => id !== "b", links: () => [] });
		pointer.rest();
		pointer.hovered(placed("a"));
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
		pointer.hovered(undefined, AT);
		pointer.hovered(placed("a"), AT);
		pointer.hovered(undefined, AT);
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
