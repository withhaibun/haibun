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
const rect = {} as DOMRect;

/** A pointer over a clock whose timers a test fires by hand, with the calls it made on the scene. */
function pointerOf(patch: Partial<TScenePointerDeps> = {}) {
	const calls = {
		opened: [] as string[],
		focus: 0,
		info: [] as Array<string | null>,
		hidden: 0,
		shown: 0,
		ground: 0,
		emitted: 0,
		userPins: [] as string[],
		dataPins: [] as string[],
	};
	const timers: Array<() => void> = [];
	let hover: string | null = null;
	const nodes = new Map([["b", placed("b")]]);
	const deps: TScenePointerDeps = {
		clock: { now: () => 0, elapsed: () => 0, after: (_ms, fn) => (timers.push(fn), () => undefined), frame: () => () => undefined },
		ego: {
			isVisible: false,
			show: () => void calls.shown++,
			hide: () => void calls.hidden++,
			pickNeighbour: () => undefined,
			testPointer: () => ({ kind: "miss" }),
		} as unknown as TScenePointerDeps["ego"],
		canvasRect: () => rect,
		nodeMap: () => nodes,
		links: () => [],
		hoverId: () => hover,
		setHoverId: (id) => {
			hover = id;
		},
		selectedId: () => null,
		engineSettling: () => false,
		updateHoverInfo: (n) => void calls.info.push(n?.id ?? null),
		applyFocus: () => void calls.focus++,
		open: (n) => void calls.opened.push(n.id),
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
	it("focuses a hovered node, shows its ego overlay, and skips the same node again", () => {
		const { pointer, calls, hover } = pointerOf();
		pointer.hovered(placed("a"));
		pointer.hovered(placed("a"));
		expect(hover()).toBe("a");
		expect([calls.focus, calls.shown]).toEqual([1, 1]);
	});

	it("ignores a hover while the engine settles", () => {
		const { pointer, hover } = pointerOf({ engineSettling: () => true });
		pointer.hovered(placed("a"));
		expect(hover()).toBeNull();
	});

	it("ends the hover after the grace, which another hover cancels", () => {
		const { pointer, timers, hover, calls } = pointerOf();
		pointer.hovered(placed("a"));
		pointer.hovered(undefined, { clientX: 0, clientY: 0 } as PointerEvent);
		expect(timers).toHaveLength(1);
		timers[0]?.();
		expect(hover()).toBeNull();
		expect(calls.info).toEqual(["a", null]);
	});

	it("focuses the neighbour an overlay chip names", () => {
		const { pointer, hover } = pointerOf({
			ego: {
				isVisible: true,
				show: () => undefined,
				hide: () => undefined,
				pickNeighbour: () => undefined,
				testPointer: () => ({ kind: "chip", neighbourId: "b" }),
			} as unknown as TScenePointerDeps["ego"],
		});
		pointer.hovered(undefined, { clientX: 0, clientY: 0 } as PointerEvent);
		expect(hover()).toBe("b");
	});

	it("opens the node a click names, and the overlay's neighbour before it", () => {
		const first = pointerOf();
		first.pointer.clicked(placed("a"), {} as MouseEvent);
		expect(first.calls.opened).toEqual(["a"]);
		const neighbour = pointerOf({ ego: { isVisible: true, hide: () => undefined, pickNeighbour: () => placed("b") } as unknown as TScenePointerDeps["ego"] });
		neighbour.pointer.clicked(placed("a"), { clientX: 0, clientY: 0 } as MouseEvent);
		expect(neighbour.calls.opened).toEqual(["b"]);
	});

	it("hides the overlay on a click that names no node, and reports a press on the ground", () => {
		const { pointer, calls } = pointerOf();
		pointer.clicked(undefined, {} as MouseEvent);
		expect([calls.hidden, calls.opened, calls.ground]).toEqual([1, [], 1]);
	});

	it("ends the hover when the pointer leaves the canvas", () => {
		const { pointer, hover, calls } = pointerOf();
		pointer.hovered(placed("a"));
		pointer.left();
		expect(hover()).toBeNull();
		expect(calls.info.at(-1)).toBeNull();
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
