import { describe, expect, it } from "vitest";
import type { TClientPoint } from "../derivations/project.js";
import type { FGNode } from "../domains/graph-types.js";
import { FRAME, REFRAME, VIEW, type FrameMove, type ViewType } from "../domains/views.js";
import { ViewChange, type THeldChange } from "./view-change.js";

const PIXEL: TClientPoint = { x: 40, y: 60 };

/** A change over a scene whose parts a test sets by hand, with what the change asked of them. */
function changeOf({ drawnAt = PIXEL, lags = 0 }: { drawnAt?: TClientPoint | null; lags?: number } = {}) {
	const scene = { arranging: false, tween: undefined as number | undefined, awaiting: false, world: 1 };
	const asked = { framed: [] as FrameMove[], holds: [] as TClientPoint[], held: [] as THeldChange[], drawn: 0, arrived: 0 };
	const chosen = { to: VIEW.map as ViewType, projection: "equirectangular", aim: REFRAME.front };
	const node: FGNode = { id: "a", name: "a", type: "Place", x: 1, y: 2, z: 3 };
	const change = new ViewChange({
		world: {
			get awaiting() {
				return scene.awaiting;
			},
			get share() {
				return scene.world;
			},
			draw: () => {
				asked.drawn++;
				scene.world = 0;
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
		view: () => ({ ...chosen }),
		arrived: () => void asked.arrived++,
		held: (measured) => void asked.held.push(measured),
	});
	return { change, scene, asked, chosen };
}

describe("a change of view", () => {
	it("sets the world and the camera out once the records have their places, keeps a selected record at its pixel until the layout rests, and states how far it drew from it", () => {
		const { change, scene, asked, chosen } = changeOf({ lags: 0.1 });
		scene.arranging = true;
		change.choose(FRAME.front);
		change.rests();
		expect([change.arranging, asked.drawn, asked.holds, asked.held], "the view before it stays, and its rest ends nothing").toEqual([true, 0, [], []]);
		Object.assign(scene, { arranging: false, tween: 0.5 });
		change.begin();
		expect(asked.drawn).toBe(1);
		change.step();
		Object.assign(chosen, { to: VIEW.globe, aim: REFRAME.gantt });
		Object.assign(scene, { tween: undefined });
		change.step();
		change.rests();
		expect(asked.held, "the view it went to, though the reader chose another since").toEqual([
			{ node: "a", to: VIEW.map, projection: "equirectangular", distance: 5, apart: expect.closeTo(0.1, 9) },
		]);
		expect([asked.framed, asked.holds.length, asked.arrived]).toEqual([[], 3, 1]);
		change.step();
		expect(asked.holds.length, "let go once it rests").toBe(3);
	});

	it("frames the new view where the canvas draws no selected record, and doesn't where the new view keeps the framing", () => {
		const [framed, kept] = [changeOf({ drawnAt: null }), changeOf({ drawnAt: null })];
		framed.change.choose(FRAME.front);
		kept.change.choose(null);
		expect(framed.asked.framed, "the camera waits for the places").toEqual([]);
		for (const { change } of [framed, kept]) change.begin();
		framed.change.step();
		expect([framed.asked.framed, framed.asked.holds, kept.asked.framed]).toEqual([[FRAME.front], [], []]);
	});

	it("is arranged while the code of a map or a globe is on its way", () => {
		const { change, scene } = changeOf();
		scene.awaiting = true;
		expect(change.arranging).toBe(true);
		scene.awaiting = false;
		expect(change.arranging).toBe(false);
	});
});
