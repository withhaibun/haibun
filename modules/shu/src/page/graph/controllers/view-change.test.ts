import { describe, expect, it } from "vitest";
import type { TClientPoint } from "../derivations/project.js";
import type { FGNode } from "../domains/graph-types.js";
import { FRAME, REFRAME, type FrameMove } from "../domains/views.js";
import { ViewChange, type THeldChange } from "./view-change.js";

const PIXEL: TClientPoint = { x: 40, y: 60 };

/** A change over a scene whose parts a test sets by hand, with what the change asked of them. */
function changeOf({ drawnAt = PIXEL, lags = 0 }: { drawnAt?: TClientPoint | null; lags?: number } = {}) {
	const scene = { arranging: true, tween: undefined as number | undefined, awaiting: false, world: 1 };
	const asked = { framed: [] as FrameMove[], holds: [] as TClientPoint[], held: [] as THeldChange[], arrived: 0 };
	const node: FGNode = { id: "a", name: "a", type: "Place", x: 1, y: 2, z: 3 };
	const change = new ViewChange({
		world: {
			get awaiting() {
				return scene.awaiting;
			},
			get share() {
				return scene.world;
			},
			move: (share) => {
				scene.world = share === 1 ? 1 : Math.max(0, share - lags);
				return share === 1;
			},
		},
		tween: {
			get share() {
				return scene.tween;
			},
		},
		repainter: () => scene,
		camera: () => ({
			pixelOf: () => drawnAt,
			holdPointAtPixel: (_point, at) => asked.holds.push({ ...at }) > 0,
			camera: { queueFrame: (move) => void (move !== null && asked.framed.push(move)) },
		}),
		selectedId: () => node.id,
		nodeOf: () => node,
		project: () => ({ x: PIXEL.x + 3, y: PIXEL.y + 4 }),
		aim: () => REFRAME.front,
		arrived: () => void asked.arrived++,
		held: (measured) => void asked.held.push(measured),
	});
	return { change, scene, asked };
}

describe("a change of view", () => {
	it("keeps a selected record at its pixel until its layout rests, and states how far it drew from it", () => {
		const { change, scene, asked } = changeOf({ lags: 0.1 });
		change.begin(FRAME.front);
		change.step();
		expect(scene.world, "the world waits for the layout").toBe(0);
		change.rests();
		expect(asked.held, "a rest of the layout before ends nothing").toEqual([]);
		Object.assign(scene, { arranging: false, tween: 0.5 });
		change.glides();
		change.step();
		Object.assign(scene, { tween: undefined });
		change.step();
		change.rests();
		expect(asked.held).toEqual([{ node: "a", distance: 5, apart: expect.closeTo(0.1, 9) }]);
		expect([asked.framed, asked.holds.length, asked.arrived]).toEqual([[], 4, 1]);
		change.step();
		expect(asked.holds.length, "let go once it rests").toBe(4);
	});

	it("frames the new view where the canvas draws no selected record, and doesn't where the new view keeps the framing", () => {
		const [framed, kept] = [changeOf({ drawnAt: null }), changeOf({ drawnAt: null })];
		framed.change.begin(FRAME.front);
		kept.change.begin(null);
		framed.change.step();
		expect([framed.asked.framed, framed.asked.holds, kept.asked.framed]).toEqual([[FRAME.front], [], []]);
	});

	it("waits while the code of a map or a globe is on its way", () => {
		const { change, scene, asked } = changeOf();
		Object.assign(scene, { arranging: false, awaiting: true });
		change.begin(null);
		change.rests();
		expect([change.arranging, asked.held]).toEqual([true, []]);
		scene.awaiting = false;
		change.rests();
		expect([change.arranging, asked.held.length]).toEqual([false, 1]);
	});
});
