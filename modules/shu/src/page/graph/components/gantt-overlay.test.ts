/** What the timeline draws beside its bars: a ruler with a label for each mark and each row, and the outline and start of the bar a reader drags. */
import { describe, expect, it, vi } from "vitest";

/** Each text the overlay makes, with the place it is set at. */
vi.mock("troika-three-text", () => ({
	configureTextBuilder: () => undefined,
	Text: class {
		text = "";
		material = {};
		position = { x: 0, set: (...at: number[]) => ((this as unknown as { at: number[] }).at = at) };
		at: number[] = [];
		quaternion = { copy: () => undefined };
		sync() {
			return undefined;
		}
		dispose() {
			return undefined;
		}
	},
}));

import { DAY_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import { formatInstant, readerZone } from "../../derivations/time-format.js";
import { GANTT_BAR_H, GANTT_DAY_W, GANTT_GHOST_PAD, GANTT_MIN_BAR_W, GANTT_RULER_LABEL_Y } from "../derivations/gantt-layout.js";
import type { TRuler } from "../derivations/interval-model.js";
import type { FGNode } from "../domains/graph-types.js";
import { GanttOverlay, type GanttThree } from "./gantt-overlay.js";

/** A scene object as the overlay builds one, recording its place, its size and what it holds. */
class Part {
	at: number[] = [];
	sized: number[] = [];
	position = { set: (...at: number[]) => (this.at = at) };
	scale = { set: (...sized: number[]) => (this.sized = sized) };
	renderOrder = 0;
	parent: Part | undefined;
	children: Part[] = [];
	constructor(
		readonly geometry?: { positions?: number[]; dispose?: () => void },
		readonly material?: unknown,
	) {}
	add(child: Part) {
		child.parent = this;
		this.children.push(child);
	}
	remove(child: Part) {
		this.children = this.children.filter((each) => each !== child);
	}
	removeFromParent() {
		this.parent?.remove(this);
	}
	raycast = () => undefined;
}
const three = {
	Group: Part,
	LineSegments: Part,
	LineBasicMaterial: class {},
	BufferGeometry: class {
		positions: number[] = [];
		setAttribute(_name: string, { array }: { array: number[] }) {
			this.positions = array;
		}
	},
	Float32BufferAttribute: class {
		constructor(readonly array: number[]) {}
	},
} as unknown as GanttThree;

const START = Date.UTC(2026, 11, 1);
const RULER: TRuler = {
	baseY: 40,
	zMin: -100,
	zMax: 100,
	ticks: [
		{ ms: START, z: -100, label: "12-01" },
		{ ms: START + DAY_MS, z: 0, label: "12-02" },
	],
	sections: [],
	rows: [{ y: 20, label: "coordinator" }],
};

/** An overlay over `parent`, whose scene holds THREE unless `ready` is false. */
function overlayOn(parent: Part, ready = true) {
	return new GanttOverlay({
		three: () => (ready ? three : undefined),
		parent: () => parent as never,
		unitEdges: () => ({ dispose: () => undefined }),
		colors: () => ({ text: "#222222", accent: "#0055aa" }),
		laidOut: () => undefined,
	});
}
/** Each label's text and the place it is drawn at. */
const placed = (overlay: GanttOverlay) => overlay.labels().map(({ text, object }) => [text, (object as unknown as { at: number[] }).at]);
const bar = (over: Partial<FGNode> = {}): FGNode => ({ id: "a", type: "Task", name: "a", x: 0, y: 12, z: 0, ...over }) as FGNode;

describe("the timeline's ruler", () => {
	it("is a line along the time axis with a tick at each mark, and labels each mark above the lanes and each row before its first day", () => {
		const parent = new Part();
		const overlay = overlayOn(parent);
		overlay.drawAxis(RULER);
		expect(parent.children).toHaveLength(1);
		const [lines] = parent.children[0]?.children ?? [];
		expect(lines?.geometry?.positions?.slice(0, 6), "the axis from its first day to its last").toEqual([0, 40, -100, 0, 40, 100]);
		expect(lines?.geometry?.positions, "the axis and two ticks, each a segment of two points").toHaveLength(3 * 6);
		expect(placed(overlay)).toEqual([
			["12-01", [0, GANTT_RULER_LABEL_Y, -100]],
			["12-02", [0, GANTT_RULER_LABEL_Y, 0]],
			["coordinator", [0, 20, -100 - GANTT_DAY_W / 2]],
		]);
	});

	it("replaces the ruler it drew before, so a changed scale leaves one", () => {
		const parent = new Part();
		const overlay = overlayOn(parent);
		overlay.drawAxis(RULER);
		overlay.drawAxis({ ...RULER, ticks: [], rows: [] });
		expect(parent.children).toHaveLength(1);
		expect(placed(overlay)).toEqual([]);
	});

	it("draws nothing before the scene holds its drawing library", () => {
		const parent = new Part();
		overlayOn(parent, false).drawAxis(RULER);
		expect(parent.children).toEqual([]);
	});
});

describe("the bar a reader drags", () => {
	it("is outlined where it stands, a short one at the least width a bar is drawn at, with the start its drop would set", () => {
		const parent = new Part();
		const overlay = overlayOn(parent);
		overlay.drawGhost(bar(), { zExtent: 0, start: START, movedMs: 0 });
		const [outline] = parent.children[0]?.children ?? [];
		expect(outline?.at).toEqual([0, 12, 0]);
		expect(outline?.sized[2]).toBe(GANTT_MIN_BAR_W + GANTT_GHOST_PAD);
		expect(placed(overlay)).toEqual([[formatInstant(new Date(START).toISOString(), new Date(), readerZone()), [0, 12 + GANTT_BAR_H, 0]]]);
	});

	it("moves the one outline with the bar, and leaves the ruler as the drag ends", () => {
		const parent = new Part();
		const overlay = overlayOn(parent);
		overlay.drawAxis(RULER);
		overlay.drawGhost(bar(), { zExtent: 20, start: START, movedMs: 0 });
		overlay.drawGhost(bar({ z: 30 }), { zExtent: 20, start: START, movedMs: 0 });
		expect(parent.children, "the ruler and one outline").toHaveLength(2);
		expect(parent.children[1]?.children[0]?.at).toEqual([0, 12, 30]);
		overlay.clearGhost();
		expect(parent.children).toHaveLength(1);
		expect(placed(overlay)).toHaveLength(3);
	});

	it("isn't outlined before the layout places it", () => {
		const parent = new Part();
		overlayOn(parent).drawGhost(bar({ x: undefined, y: undefined, z: undefined }), { zExtent: 20, start: START, movedMs: 0 });
		expect(parent.children).toEqual([]);
	});
});
